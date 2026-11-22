import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

type ViteBuild = (options: {
    configFile: false;
    root: string;
    base: string;
    mode: "production";
    publicDir: false;
    logLevel: "warn";
    worker: { format: "es" };
    build: {
        outDir: string;
        emptyOutDir: false;
        sourcemap: false;
        modulePreload: false;
        chunkSizeWarningLimit: number;
        rollupOptions: { input: { editor: string } };
    };
}) => Promise<unknown>;

// Firefox は moz-extension の iframe から http://localhost の module を混ぜて読めない。
// 開発ビルドの HTML は Vite の dev server を指すので、ここで拡張機能内に閉じたページへ置き換える。
const stripCrossOrigin = (html: string): string => html.replaceAll(/\s+crossorigin(?:=(?:"[^"]*"|'[^']*'|\S+))?/g, "");

// Vite は動的 CSS の link に crossorigin を付ける。Firefox の moz-extension は CORS ヘッダを返さない。
const stripWorkerCrossOrigin = (directory: string): void => {
    const assetsDir = resolve(directory, "assets");
    if (!existsSync(assetsDir)) return;
    for (const name of readdirSync(assetsDir)) {
        if (!name.startsWith("editor-") || !name.endsWith(".js")) continue;
        const path = resolve(assetsDir, name);
        const source = readFileSync(path, "utf8");
        const next = source.replaceAll("t.crossOrigin=``,", "");
        if (next !== source) writeFileSync(path, next);
    }
};

const finalizeEditorPage = (directory: string): void => {
    const target = resolve(directory, "editor.html");
    if (!existsSync(target)) return;
    writeFileSync(target, stripCrossOrigin(readFileSync(target, "utf8")));
    stripWorkerCrossOrigin(directory);
};

// WXT は closeBundle のあとで HTML を editor.html へ移動する。移動が終わるまで待つ。
const finalizeAfterMove = async (directory: string): Promise<void> => {
    const target = resolve(directory, "editor.html");
    for (let attempt = 0; attempt < 40; attempt += 1) {
        if (existsSync(target)) {
            finalizeEditorPage(directory);
            return;
        }
        await new Promise((resolveWait) => {
            setTimeout(resolveWait, 25);
        });
    }
    throw new Error(`editor.html が生成されませんでした (${directory})`);
};

const loadViteBuild = async (): Promise<ViteBuild> => {
    const require = createRequire(realpathSync(resolve("node_modules/wxt/bin/wxt.mjs")));
    const vite = (await import(require.resolve("vite"))) as { build: ViteBuild };
    return vite.build;
};

const writeBundledEditorPage = async (outDir: string): Promise<void> => {
    const build = await loadViteBuild();
    const root = resolve(".");
    await build({
        configFile: false,
        root,
        base: "/",
        mode: "production",
        publicDir: false,
        logLevel: "warn",
        worker: { format: "es" },
        build: {
            outDir,
            emptyOutDir: false,
            sourcemap: false,
            modulePreload: false,
            chunkSizeWarningLimit: 10_000,
            rollupOptions: {
                input: { editor: resolve(root, "src/entrypoints/editor/index.html") },
            },
        },
    });
};

const inputValues = (input: unknown): string[] => {
    if (typeof input === "string") return [input];
    if (Array.isArray(input)) return input.map((value) => String(value));
    if (typeof input === "object" && input !== null) return Object.values(input).map((value) => String(value));
    return [];
};

export const bundleEditorPage = () => {
    let outDir = "";
    let mode = "";
    let shouldBundle = false;
    let tail: Promise<void> = Promise.resolve();

    return {
        name: "alcove-bundle-editor-page",
        apply: "build" as const,
        enforce: "post" as const,
        configResolved(config: { mode: string; build: { outDir: string; rollupOptions: { input?: unknown } } }) {
            outDir = config.build.outDir;
            mode = config.mode;
            shouldBundle = inputValues(config.build.rollupOptions.input).some((value) =>
                value.replaceAll("\\", "/").includes("/entrypoints/editor/"),
            );
        },
        closeBundle() {
            if (!shouldBundle) return;
            const directory = outDir;
            const devServerStub = mode === "development";
            tail = tail.then(async () => {
                if (devServerStub) await writeBundledEditorPage(directory);
            });
            void tail.then(() => {
                setTimeout(() => {
                    void finalizeAfterMove(directory).catch((error: unknown) => {
                        console.error(error);
                    });
                }, 0);
            });
            return tail;
        },
    };
};
