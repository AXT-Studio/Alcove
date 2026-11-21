import { TraceMap, originalPositionFor } from "@jridgewell/trace-mapping";
import quickjsWasmUrl from "@jitl/quickjs-ng-wasmfile-release-sync/wasm?url";
import variant from "@jitl/quickjs-ng-wasmfile-release-sync";
import { tsc, type Diagnostic } from "@tsrs/wasm";
import tsrsWasmUrl from "@tsrs/wasm/tsrs.wasm?url";
import {
    newQuickJSWASMModuleFromVariant,
    newVariant,
    type QuickJSContext,
    type QuickJSHandle,
    type QuickJSRuntime,
    type QuickJSWASMModule,
} from "quickjs-emscripten-core";

const USER_FILE = "user.ts";
const OUTPUT_JS = "user.js";
const PROJECT_ROOT = "/src";

export type Ctx = {
    fn: QuickJSHandle;
    runtime: QuickJSRuntime;
    context: QuickJSContext;
    sourceMap: TraceMap | undefined;
};

type PreparedJs = {
    js: string;
    sourceMap: TraceMap | undefined;
};

const quickjsVariant =
    "DedicatedWorkerGlobalScope" in globalThis ? newVariant(variant, { wasmLocation: quickjsWasmUrl }) : variant;

let quickjsModule: Promise<QuickJSWASMModule> | undefined;

const getQuickJS = (): Promise<QuickJSWASMModule> => {
    quickjsModule ??= newQuickJSWASMModuleFromVariant(quickjsVariant).catch((error: unknown) => {
        quickjsModule = undefined;
        throw error;
    });
    return quickjsModule;
};

const basename = (path: string): string => path.split("/").pop() ?? path;

const formatDiagnostic = (diagnostic: Diagnostic): string => {
    const fileName = diagnostic.fileName ? basename(diagnostic.fileName) : USER_FILE;
    const line = (diagnostic.startPosition?.line ?? 0) + 1;
    const column = (diagnostic.startPosition?.character ?? 0) + 1;
    return `${fileName}(${line},${column}): error TS${diagnostic.code}: ${diagnostic.text}`;
};

const parseSourceMap = (mapText: string | undefined): TraceMap | undefined => {
    if (!mapText) return undefined;
    try {
        return new TraceMap(mapText);
    } catch {
        return undefined;
    }
};

const findEmitted = (files: Record<string, string>, suffix: string): string | undefined => {
    const path = Object.keys(files).find((candidate) => candidate === suffix || candidate.endsWith(`/${suffix}`));
    return path ? files[path] : undefined;
};

const transpile = async (
    code: string,
    isStrict: boolean,
): Promise<{ ok: true; prepared: PreparedJs } | { ok: false; errorMessage: string }> => {
    const tsconfig = {
        compilerOptions: {
            strict: isStrict,
            target: "ES2022",
            module: "ESNext",
            moduleDetection: "force",
            sourceMap: true,
            inlineSources: true,
            skipLibCheck: true,
        },
        files: [USER_FILE],
    };
    let result;
    try {
        result = await tsc(["-p", PROJECT_ROOT, "--pretty", "false"], {
            cwd: PROJECT_ROOT,
            diagnostics: "json",
            files: {
                [`${PROJECT_ROOT}/tsconfig.json`]: JSON.stringify(tsconfig),
                [`${PROJECT_ROOT}/${USER_FILE}`]: code,
            },
            ...("DedicatedWorkerGlobalScope" in globalThis ? { url: tsrsWasmUrl } : {}),
        });
    } catch (error) {
        return { ok: false, errorMessage: error instanceof Error ? error.message : String(error) };
    }

    const errors = (result.diagnostics ?? []).filter((diagnostic) => diagnostic.category === 1);
    if (errors.length > 0) {
        return { ok: false, errorMessage: errors.map(formatDiagnostic).join("\n") };
    }

    const js = findEmitted(result.files ?? {}, OUTPUT_JS);
    if (!js) {
        const fallback = result.stderr.trim() || result.stdout.trim() || "TypeScript did not emit JavaScript.";
        return { ok: false, errorMessage: fallback };
    }

    return {
        ok: true,
        prepared: {
            js,
            sourceMap: parseSourceMap(findEmitted(result.files ?? {}, `${OUTPUT_JS}.map`)),
        },
    };
};

const remapStack = (stack: string, sourceMap: TraceMap | undefined): string => {
    if (!sourceMap) return stack;
    return stack.replace(/\(([^()]+?):(\d+):(\d+)\)/g, (frame, _file: string, lineText: string, columnText: string) => {
        const generatedLine = Number(lineText);
        const generatedColumn = Number(columnText);
        if (!Number.isInteger(generatedLine) || !Number.isInteger(generatedColumn)) return frame;
        const position = originalPositionFor(sourceMap, {
            line: generatedLine,
            column: Math.max(0, generatedColumn - 1),
        });
        if (position.line == null || position.column == null) return frame;
        const source = position.source ? basename(position.source) : USER_FILE;
        return `(${source}:${position.line}:${position.column + 1})`;
    });
};

const formatGuestError = (value: unknown, sourceMap: TraceMap | undefined): string => {
    if (typeof value === "string") return remapStack(value, sourceMap);
    if (typeof value === "object" && value !== null) {
        const record = value as Record<string, unknown>;
        const name = typeof record.name === "string" ? record.name : "Error";
        const message = typeof record.message === "string" ? record.message : "";
        const stack = typeof record.stack === "string" ? remapStack(record.stack, sourceMap) : "";
        const headline = message ? `${name}: ${message}` : name;
        return stack ? `${headline}\n${stack}` : headline;
    }
    return String(value);
};

const disposeHandle = (handle: QuickJSHandle | undefined): void => {
    handle?.dispose();
};

export const disposeCtx = (ctx: Ctx): void => {
    ctx.fn.dispose();
    ctx.context.dispose();
    ctx.runtime.dispose();
};

export const prepare = async (
    code: string,
    fnName: string,
    isStrict: boolean,
): Promise<{ succeed: true; ctx: Ctx } | { succeed: false; errorMessage: string }> => {
    const transpiled = await transpile(code, isStrict);
    if (!transpiled.ok) return { succeed: false, errorMessage: transpiled.errorMessage };

    let runtime: QuickJSRuntime | undefined;
    let context: QuickJSContext | undefined;
    let exportsHandle: QuickJSHandle | undefined;
    let fn: QuickJSHandle | undefined;
    try {
        const quickjs = await getQuickJS();
        runtime = quickjs.newRuntime();
        context = runtime.newContext();
        const source = `${transpiled.prepared.js}\nexport { ${fnName} };\n`;
        const evaluated = context.evalCode(source, OUTPUT_JS, { type: "module" });
        if (evaluated.error) {
            const errorMessage = formatGuestError(context.dump(evaluated.error), transpiled.prepared.sourceMap);
            evaluated.error.dispose();
            return { succeed: false, errorMessage };
        }
        exportsHandle = evaluated.value;
        fn = context.getProp(exportsHandle, fnName);
        if (context.typeof(fn) !== "function") {
            return { succeed: false, errorMessage: `'${fnName}' is not a function.` };
        }

        const ctx: Ctx = {
            fn,
            runtime,
            context,
            sourceMap: transpiled.prepared.sourceMap,
        };
        fn = undefined;
        runtime = undefined;
        context = undefined;
        return { succeed: true, ctx };
    } catch (error) {
        return { succeed: false, errorMessage: error instanceof Error ? error.message : String(error) };
    } finally {
        disposeHandle(exportsHandle);
        disposeHandle(fn);
        context?.dispose();
        runtime?.dispose();
    }
};

export const run = async (
    ctx: Ctx,
    fnParam: string[],
): Promise<{ succeed: true; returnValue: unknown } | { succeed: false; errorMessage: string }> => {
    const args: QuickJSHandle[] = [];
    try {
        for (const param of fnParam) args.push(ctx.context.newString(param));
        const called = ctx.context.callFunction(ctx.fn, ctx.context.undefined, args);
        if (called.error) {
            const errorMessage = formatGuestError(ctx.context.dump(called.error), ctx.sourceMap);
            called.error.dispose();
            return { succeed: false, errorMessage };
        }
        const returnValue: unknown = ctx.context.dump(called.value);
        called.value.dispose();
        return { succeed: true, returnValue };
    } catch (error) {
        return { succeed: false, errorMessage: error instanceof Error ? error.message : String(error) };
    } finally {
        for (const arg of args) arg.dispose();
    }
};
