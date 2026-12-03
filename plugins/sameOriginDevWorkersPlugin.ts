import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite-plus";

const remotePattern = /https?:\/\/[^"'`]+\?worker_file&type=module/g;
const workerCall =
    /new Worker\(\s*(?:new URL\(\s*(?:\/\*[\s\S]*?\*\/\s*)?["']https?:\/\/[^"']+\?worker_file&type=module["']\s*,\s*[^)]*\)|["']https?:\/\/[^"']+\?worker_file&type=module["'])/g;

/**
 * 開発サーバーは Worker を localhost から配信する。
 * Chrome は拡張ページが別オリジンの Worker を開くと DWH_INVALID_SCRIPT_URL_ORIGIN でレンダラーを終了する。
 * 拡張オリジン上の薄いモジュールが Vite の Worker を import する形に差し替える。
 * 本番バンドルの Worker URL はこのパターンに一致しない。
 */
export function sameOriginDevWorkersPlugin(outDir: string): Plugin {
    return {
        name: "alcove-same-origin-dev-workers",
        enforce: "post",
        transform(code) {
            if (!code.includes("new Worker") || !code.includes("?worker_file&type=module")) return;
            const remotes = [...code.matchAll(remotePattern)].map((match) => match[0]);
            if (remotes.length === 0) return;
            mkdirSync(outDir, { recursive: true });
            const names = new Map<string, string>();
            for (const remote of remotes) {
                const fileName = bootstrapName(remote);
                names.set(remote, fileName);
                writeFileSync(join(outDir, fileName), `import ${JSON.stringify(remote)};\n`);
            }
            return code.replace(workerCall, (call) => {
                const remote = remotes.find((item) => call.includes(item));
                const fileName = remote ? names.get(remote) : undefined;
                if (!fileName) return call;
                return `new Worker(new URL(${JSON.stringify(`/${fileName}`)}, location.href)`;
            });
        },
    };
}

function bootstrapName(remote: string): string {
    const path = new URL(remote).pathname;
    if (path.endsWith("/ts.worker.js")) return "alcove-ts.worker.js";
    if (path.endsWith("/editor.worker.js")) return "alcove-editor.worker.js";
    const langWorkerMatch = path.match(/\/language-workers\/([^/]+)\/worker\.ts$/);
    if (langWorkerMatch) return `alcove-lang-${langWorkerMatch[1]}.worker.js`;
    const intelliSenseWorkerMatch = path.match(/\/intellisense-workers\/([^/]+)\/worker\.ts$/);
    if (intelliSenseWorkerMatch) return `alcove-intellisense-${intelliSenseWorkerMatch[1]}.worker.js`;
    return `alcove-${path.split("/").at(-1) ?? "worker"}`;
}
