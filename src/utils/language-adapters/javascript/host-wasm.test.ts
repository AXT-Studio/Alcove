import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { WASI, File, OpenFile, PreopenDirectory, Directory, wasi, type Inode } from "@bjorn3/browser_wasi_shim";
import { tsc } from "@tsrs/wasm";
import * as esbuild from "esbuild";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { formatTscDiagnostics } from "../typescript/format-diagnostics";
import { formatRuntimeError } from "./format-error";
import { createHostWasmBridge } from "./host-wasm";

const section = (id: number, payload: number[]): number[] => [id, payload.length, ...payload];
const strBytes = (s: string): number[] => {
    const encoded = Array.from(new TextEncoder().encode(s));
    return [encoded.length, ...encoded];
};
const wasmBytes = (sections: number[][]): Uint8Array =>
    new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, ...sections.flat()]);

const toBase64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64");

// Minimal hand-assembled Wasm modules for testing
const ADD_I32_WASM = wasmBytes([
    section(1, [0x01, 0x60, 0x02, 0x7f, 0x7f, 0x01, 0x7f]), // type: (i32, i32) -> i32
    section(3, [0x01, 0x00]), // func 0: type 0
    section(7, [0x01, ...strBytes("add"), 0x00, 0x00]), // export "add" func 0
    section(10, [0x01, 0x07, 0x00, 0x20, 0x00, 0x20, 0x01, 0x6a, 0x0b]), // local.get 0, local.get 1, i32.add
]);

const ADD_I64_WASM = wasmBytes([
    section(1, [0x01, 0x60, 0x02, 0x7e, 0x7e, 0x01, 0x7e]), // type: (i64, i64) -> i64
    section(3, [0x01, 0x00]),
    section(7, [0x01, ...strBytes("add64"), 0x00, 0x00]),
    section(10, [0x01, 0x07, 0x00, 0x20, 0x00, 0x20, 0x01, 0x7c, 0x0b]), // i64.add
]);

const MUL_F64_WASM = wasmBytes([
    section(1, [0x01, 0x60, 0x02, 0x7c, 0x7c, 0x01, 0x7c]), // type: (f64, f64) -> f64
    section(3, [0x01, 0x00]),
    section(7, [0x01, ...strBytes("mulF64"), 0x00, 0x00]),
    section(10, [0x01, 0x07, 0x00, 0x20, 0x00, 0x20, 0x01, 0xa2, 0x0b]), // f64.mul
]);

const VOID_AND_MULTIVALUE_WASM = wasmBytes([
    section(1, [
        0x02,
        0x60,
        0x00,
        0x00, // type 0: () -> ()
        0x60,
        0x02,
        0x7f,
        0x7e,
        0x02,
        0x7e,
        0x7f, // type 1: (i32, i64) -> (i64, i32)
    ]),
    section(3, [0x02, 0x00, 0x01]),
    section(7, [0x02, ...strBytes("noop"), 0x00, 0x00, ...strBytes("swap"), 0x00, 0x01]),
    section(10, [
        0x02,
        0x02,
        0x00,
        0x0b, // noop
        0x06,
        0x00,
        0x20,
        0x01,
        0x20,
        0x00,
        0x0b, // swap
    ]),
]);

const UNUSED_MEMORY_WASM = wasmBytes([
    section(1, [0x01, 0x60, 0x01, 0x7f, 0x01, 0x7f]), // type: (i32) -> i32
    section(3, [0x01, 0x00]),
    section(5, [0x01, 0x00, 0x00]), // memory 0: min 0
    section(7, [0x02, ...strBytes("id"), 0x00, 0x00, ...strBytes("memory"), 0x02, 0x00]),
    section(10, [0x01, 0x04, 0x00, 0x20, 0x00, 0x0b]),
]);

const TRAP_WASM = wasmBytes([
    section(1, [0x01, 0x60, 0x00, 0x00]),
    section(3, [0x01, 0x00]),
    section(7, [0x01, ...strBytes("boom"), 0x00, 0x00]),
    section(10, [0x01, 0x03, 0x00, 0x00, 0x0b]), // unreachable
]);

const IMPORT_WASM = wasmBytes([
    section(1, [0x01, 0x60, 0x00, 0x00]),
    section(2, [0x01, ...strBytes("env"), ...strBytes("cb"), 0x00, 0x00]),
]);

describe("host_wasm bridge with TypeScript + @tsrs/wasm + qjs.wasm", () => {
    const envDts = readFileSync(resolve(process.cwd(), "src/utils/language-adapters/typescript/env.d.ts"), "utf8");
    let qjsMod: WebAssembly.Module;
    let preloadCode: string;

    beforeAll(async () => {
        const qjsWasm = readFileSync(resolve(process.cwd(), ".build_cache/wasm/qjs.wasm"));
        qjsMod = await WebAssembly.compile(qjsWasm);
        preloadCode = (
            await esbuild.build({
                entryPoints: [resolve(process.cwd(), "src/utils/language-adapters/javascript/shims/preload.ts")],
                bundle: true,
                format: "esm",
                platform: "browser",
                external: ["qjs:std", "qjs:os"],
                write: false,
            })
        ).outputFiles[0]!.text;
    });

    async function runTs(tsCode: string): Promise<{ status: "ok" | "RE"; stdout: string; stderr: string }> {
        const tsconfig = {
            compilerOptions: {
                target: "esnext",
                lib: ["esnext"],
                module: "esnext",
                moduleResolution: "bundler",
                strict: true,
                noEmitOnError: true,
                outDir: "/out",
                sourceMap: true,
            },
            include: ["/main.ts", "/env.d.ts"],
        };
        const tscResult = await tsc(["-p", "/tsconfig.json"], {
            cwd: "/",
            files: {
                "/main.ts": tsCode,
                "/tsconfig.json": JSON.stringify(tsconfig),
                "/env.d.ts": envDts,
            },
            diagnostics: "json",
        });
        if (tscResult.exitCode !== 0) {
            throw new Error(
                formatTscDiagnostics(tscResult.diagnostics ?? [], { "/main.ts": tsCode, "/env.d.ts": envDts }),
            );
        }

        const jsCode = tscResult.files!["/out/main.js"]!;
        const sourceMapJson = tscResult.files!["/out/main.js.map"]!;
        const enc = new TextEncoder();
        const dec = new TextDecoder();
        const stdoutFile = new File([]);
        const stderrFile = new File([]);
        const fsRoot = new PreopenDirectory(
            "/",
            new Map<string, Inode>([
                ["main.js", new File(enc.encode(jsCode))],
                ["shims", new Directory([["preload.js", new File(enc.encode(preloadCode))]])],
            ]),
        );
        fsRoot.fd_fdstat_get = () => {
            const fdstat = new wasi.Fdstat(wasi.FILETYPE_DIRECTORY, 0);
            fdstat.fs_rights_inherited = BigInt(wasi.RIGHTS_FD_READ);
            return { ret: wasi.ERRNO_SUCCESS, fdstat };
        };
        const sys = new WASI(
            ["qjs.wasm", "--shim-dir", "/shims", "/main.js"],
            [],
            [new OpenFile(new File([])), new OpenFile(stdoutFile), new OpenFile(stderrFile), fsRoot],
        );
        const hostWasm = createHostWasmBridge();
        const instance = await WebAssembly.instantiate(qjsMod, {
            wasi_snapshot_preview1: sys.wasiImport,
            host_wasm: hostWasm.imports,
        });
        hostWasm.bindMemory(instance.exports.memory as WebAssembly.Memory);

        let exitCode = 0;
        try {
            exitCode = sys.start(instance as any);
        } catch {
            exitCode = 1;
        }
        const rawStderr = dec.decode(stderrFile.data);
        return {
            status: exitCode === 0 ? "ok" : "RE",
            stdout: dec.decode(stdoutFile.data),
            stderr: rawStderr ? formatRuntimeError(rawStderr, { jsCode, tsCode, sourceMapJson }) : "",
        };
    }

    it("executes Base64-embedded i32, i64 (including max uint64), f64, void, and multi-value exports", async () => {
        const tsCode = `
            const decode = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

            const addMod = new WebAssembly.Module(decode("${toBase64(ADD_I32_WASM)}"));
            const { add } = new WebAssembly.Instance(addMod).exports as { add: (a: number, b: number) => number };

            const add64Inst = new WebAssembly.Instance(new WebAssembly.Module(decode("${toBase64(ADD_I64_WASM)}")));
            const add64 = add64Inst.exports.add64 as (a: bigint, b: bigint) => bigint;

            const mulInst = new WebAssembly.Instance(new WebAssembly.Module(decode("${toBase64(MUL_F64_WASM)}")));
            const mulF64 = mulInst.exports.mulF64 as (a: number, b: number) => number;

            const mvInst = new WebAssembly.Instance(new WebAssembly.Module(decode("${toBase64(VOID_AND_MULTIVALUE_WASM)}")));
            const noop = mvInst.exports.noop as () => undefined;
            const swap = mvInst.exports.swap as (a: number, b: bigint) => [bigint, number];

            console.log(add(19, 23));
            console.log(add64(0xffffffffffffffffn, 2n));
            console.log(mulF64(1.5, 4.0));
            console.log(noop());
            console.log(JSON.stringify(swap(7, 1234567890123n).map((v) => String(v))));
        `;
        const res = await runTs(tsCode);
        expect(res.stderr).toBe("");
        expect(res.status).toBe("ok");
        expect(res.stdout).toBe(["42", "1n", "6", "undefined", '["1234567890123","7"]'].join("\n") + "\n");
    });

    it("supports BufferSource variants (ArrayBuffer and subarray with byteOffset > 0), validate, descriptors, and unused memory", async () => {
        const tsCode = `
            const decode = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
            const raw = decode("${toBase64(UNUSED_MEMORY_WASM)}");
            const padded = new Uint8Array(raw.length + 5);
            padded.set(raw, 5);
            const sub = padded.subarray(5);

            console.log(WebAssembly.validate(sub));
            console.log(WebAssembly.validate(new Uint8Array([0, 1, 2, 3])));

            const mod = new WebAssembly.Module(sub);
            console.log(JSON.stringify(WebAssembly.Module.exports(mod)));
            console.log(JSON.stringify(WebAssembly.Module.imports(mod)));

            const instFromAb = new WebAssembly.Instance(new WebAssembly.Module(raw.buffer));
            console.log((instFromAb.exports as { id: (x: number) => number }).id(99));

            const impMod = new WebAssembly.Module(decode("${toBase64(IMPORT_WASM)}"));
            console.log(JSON.stringify(WebAssembly.Module.imports(impMod)));
        `;
        const res = await runTs(tsCode);
        expect(res.stderr).toBe("");
        expect(res.status).toBe("ok");
        expect(res.stdout).toBe(
            [
                "true",
                "false",
                '[{"name":"id","kind":"function"},{"name":"memory","kind":"memory"}]',
                "[]",
                "99",
                '[{"module":"env","name":"cb","kind":"function"}]',
            ].join("\n") + "\n",
        );
    });

    it("supports async WebAssembly.compile and WebAssembly.instantiate", async () => {
        const tsCode = `
            export {};
            const bytes = Uint8Array.from(atob("${toBase64(ADD_I32_WASM)}"), (c) => c.charCodeAt(0));
            const compiled = await WebAssembly.compile(bytes);
            const inst1 = await WebAssembly.instantiate(compiled);
            const { instance: inst2, module: mod2 } = await WebAssembly.instantiate(bytes);
            console.log((inst1.exports as { add: (a: number, b: number) => number }).add(10, 20));
            console.log((inst2.exports as { add: (a: number, b: number) => number }).add(3, 4));
            console.log(mod2 instanceof WebAssembly.Module);
        `;
        const res = await runTs(tsCode);
        expect(res.stderr).toBe("");
        expect(res.status).toBe("ok");
        expect(res.stdout).toBe(["30", "7", "true"].join("\n") + "\n");
    });

    it("keeps Instance alive when exports are destructured and throws proper WebAssembly error classes", async () => {
        const tsCode = `
            const decode = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

            const { add } = new WebAssembly.Instance(new WebAssembly.Module(decode("${toBase64(ADD_I32_WASM)}"))).exports as {
                add: (a: number, b: number) => number;
            };
            // Allocate temporary arrays to encourage GC pressure before calling destructured export
            for (let i = 0; i < 1000; i++) new Array(100).fill(i);
            console.log(add(5, 8));

            const catchName = (fn: () => void): string => {
                try {
                    fn();
                    return "no-error";
                } catch (e) {
                    return e instanceof Error ? e.constructor.name : String(e);
                }
            };

            console.log(catchName(() => new WebAssembly.Module(new Uint8Array([0, 1, 2, 3]))));
            const trapInst = new WebAssembly.Instance(new WebAssembly.Module(decode("${toBase64(TRAP_WASM)}")));
            console.log(catchName(() => (trapInst.exports as { boom: () => void }).boom()));
            const add64Inst = new WebAssembly.Instance(new WebAssembly.Module(decode("${toBase64(ADD_I64_WASM)}")));
            console.log(catchName(() => (add64Inst.exports as { add64: (a: any, b: any) => any }).add64(1, 2)));
            console.log(catchName(() => new WebAssembly.Instance(new WebAssembly.Module(decode("${toBase64(ADD_I32_WASM)}")), { env: {} })));
            console.log(catchName(() => new WebAssembly.Instance(new WebAssembly.Module(decode("${toBase64(IMPORT_WASM)}")), {})));
        `;
        const res = await runTs(tsCode);
        expect(res.stderr).toBe("");
        expect(res.status).toBe("ok");
        expect(res.stdout).toBe(
            ["13", "CompileError", "RuntimeError", "TypeError", "TypeError", "TypeError"].join("\n") + "\n",
        );
    });

    it("maps WebAssembly.LinkError to -2 and surfaces LinkError in QuickJS", async () => {
        const enc = new TextEncoder();
        const dec = new TextDecoder();
        const stdoutFile = new File([]);
        const stderrFile = new File([]);
        const tsCode = `
            const mod = new WebAssembly.Module(Uint8Array.from(atob("${toBase64(ADD_I32_WASM)}"), (c) => c.charCodeAt(0)));
            try {
                new WebAssembly.Instance(mod);
                console.log("no-error");
            } catch (e) {
                console.log(e instanceof WebAssembly.LinkError, e instanceof Error ? e.message : String(e));
            }
        `;
        const fsRoot = new PreopenDirectory(
            "/",
            new Map<string, Inode>([
                ["main.js", new File(enc.encode(tsCode))],
                ["shims", new Directory([["preload.js", new File(enc.encode(preloadCode))]])],
            ]),
        );
        fsRoot.fd_fdstat_get = () => {
            const fdstat = new wasi.Fdstat(wasi.FILETYPE_DIRECTORY, 0);
            fdstat.fs_rights_inherited = BigInt(wasi.RIGHTS_FD_READ);
            return { ret: wasi.ERRNO_SUCCESS, fdstat };
        };
        const sys = new WASI(
            ["qjs.wasm", "--shim-dir", "/shims", "/main.js"],
            [],
            [new OpenFile(new File([])), new OpenFile(stdoutFile), new OpenFile(stderrFile), fsRoot],
        );
        const hostWasm = createHostWasmBridge();
        const linkErrMsg = enc.encode("mock link error");
        const wrappedImports = {
            ...hostWasm.imports,
            instance_new: () => -2,
            last_error_len: () => linkErrMsg.byteLength,
            last_error_read: (outPtr: number, outCap: number) => {
                const mem = new Uint8Array((instance.exports.memory as WebAssembly.Memory).buffer);
                const n = Math.min(linkErrMsg.byteLength, outCap >>> 0);
                mem.set(linkErrMsg.subarray(0, n), outPtr >>> 0);
                return n;
            },
        };
        const instance = await WebAssembly.instantiate(qjsMod, {
            wasi_snapshot_preview1: sys.wasiImport,
            host_wasm: wrappedImports,
        });
        hostWasm.bindMemory(instance.exports.memory as WebAssembly.Memory);

        const exitCode = sys.start(instance as any);
        expect(exitCode).toBe(0);
        expect(dec.decode(stderrFile.data)).toBe("");
        expect(dec.decode(stdoutFile.data)).toBe("true mock link error\n");
    });
});
