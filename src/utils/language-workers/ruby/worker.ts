// ================================================================================================
// Language Adapter Worker: Ruby (ruby.wasm / CRuby 3.4 WASI)
// ================================================================================================

import {
    ConsoleStdout,
    Directory,
    File,
    OpenFile,
    PreopenDirectory,
    WASI,
    WASIProcExit,
    type Inode,
} from "@bjorn3/browser_wasi_shim";
import { RubyVM } from "@ruby/wasm-wasi/dist/vm";
import { createBirpc } from "birpc";
import type { CallerAPI, WorkerAPI } from "./../protocol";
import { RUBY_GEMS_JSON_RELATIVE_DEST, RUBY_WASM_RELATIVE_DEST, type RubyGemsBundle } from "./gems";

type Ctx = {
    vm: RubyVM;
    root: Directory;
    stdoutChunks: Uint8Array[];
    stderrChunks: Uint8Array[];
    enc: TextEncoder;
    dec: TextDecoder;
};

let ctx: Ctx | null = null;

const isRemoteUrl = (value: string): boolean => /^(?:https?|chrome-extension|moz-extension):\/\//.test(value);

const concatUint8Arrays = (chunks: Uint8Array[]): Uint8Array => {
    if (chunks.length === 0) return new Uint8Array(0);
    if (chunks.length === 1) return chunks[0]!;
    let total = 0;
    for (const chunk of chunks) total += chunk.length;
    const result = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.length;
    }
    return result;
};

const formatErrorMessage = (error: unknown): string => {
    if (error instanceof Error) return error.message;
    return String(error);
};

type DirTree = {
    files: Map<string, Uint8Array>;
    dirs: Map<string, DirTree>;
};

const emptyTree = (): DirTree => ({ files: new Map(), dirs: new Map() });

const addFileToTree = (tree: DirTree, relativePath: string, data: Uint8Array): void => {
    const parts = relativePath.split("/").filter((part) => part !== "" && part !== ".");
    if (parts.length === 0 || parts.includes("..")) return;
    let current = tree;
    for (const part of parts.slice(0, -1)) {
        let child = current.dirs.get(part);
        if (!child) {
            child = emptyTree();
            current.dirs.set(part, child);
        }
        current = child;
    }
    const fileName = parts[parts.length - 1];
    if (fileName) {
        current.files.set(fileName, data);
    }
};

const treeToDirectory = (tree: DirTree): Directory => {
    const contents = new Map<string, Inode>();
    for (const [name, data] of tree.files) {
        contents.set(name, new File(data));
    }
    for (const [name, child] of tree.dirs) {
        contents.set(name, treeToDirectory(child));
    }
    return new Directory(contents);
};

const gemsDirectoryFromBundle = (bundle: RubyGemsBundle, enc: TextEncoder): Directory => {
    const tree = emptyTree();
    for (const [relativePath, source] of Object.entries(bundle.files)) {
        addFileToTree(tree, relativePath, enc.encode(source));
    }
    return treeToDirectory(tree);
};

const loadRubyAssets = async (
    rootFolderPath: string,
): Promise<{ wasmModule: WebAssembly.Module; bundle: RubyGemsBundle }> => {
    const base = rootFolderPath.replace(/\/+$/, "");
    if (isRemoteUrl(rootFolderPath)) {
        const [wasmRes, gemsRes] = await Promise.all([
            fetch(`${base}/${RUBY_WASM_RELATIVE_DEST}`),
            fetch(`${base}/${RUBY_GEMS_JSON_RELATIVE_DEST}`),
        ]);
        if (!wasmRes.ok) {
            throw new Error(`Failed to fetch ${RUBY_WASM_RELATIVE_DEST}: ${wasmRes.status} ${wasmRes.statusText}`);
        }
        if (!gemsRes.ok) {
            throw new Error(`Failed to fetch ${RUBY_GEMS_JSON_RELATIVE_DEST}: ${gemsRes.status} ${gemsRes.statusText}`);
        }
        const [wasmModule, bundle] = await Promise.all([
            WebAssembly.compileStreaming(wasmRes),
            gemsRes.json() as Promise<RubyGemsBundle>,
        ]);
        return { wasmModule, bundle };
    }

    // Rolldown がブラウザ Worker バンドルへ Node 専用依存を取り込まないよう動的指定する
    const fsMod = "node:fs/promises";
    const { readFile } = (await import(/* @vite-ignore */ fsMod)) as typeof import("node:fs/promises");
    const [wasmBytes, gemsText] = await Promise.all([
        readFile(`${base}/${RUBY_WASM_RELATIVE_DEST}`),
        readFile(`${base}/${RUBY_GEMS_JSON_RELATIVE_DEST}`, "utf8"),
    ]);
    const wasmModule = await WebAssembly.compile(wasmBytes);
    const bundle = JSON.parse(gemsText) as RubyGemsBundle;
    return { wasmModule, bundle };
};

const RUBY_RUNTIME_SETUP_SCRIPT = `
module AlcoveRuntime
  RUNNER_FILE = __FILE__

  def self.compile_main
    $0 = "/main.rb"
    @iseq = RubyVM::InstructionSequence.compile_file("/main.rb")
    ""
  rescue SyntaxError => e
    "#{e.class}: #{e.message}".rstrip
  end

  def self.run_main
    $0 = "/main.rb"
    STDIN.reopen("/alcove-stdin", "r")
    $stdin = STDIN
    @iseq.eval
    "0\\n"
  rescue SystemExit => e
    "#{e.success? ? 0 : e.status}\\n"
  rescue Exception => e
    bt = e.backtrace_locations || []
    filtered = []
    bt.each do |loc|
      break if loc.path == RUNNER_FILE
      filtered << loc.to_s
    end
    msg = "#{e.class}: #{e.message}"
    unless filtered.empty?
      msg = "#{msg}\\n#{filtered.map { |line| "\\tfrom #{line}" }.join("\\n")}"
    end
    "1\\n#{msg}"
  ensure
    $stdout.flush
    $stderr.flush
    STDOUT.flush
    STDERR.flush
  end
end
`;

const workerApi: WorkerAPI = {
    prepare: async (code, rootFolderPath) => {
        try {
            const enc = new TextEncoder();
            const dec = new TextDecoder("utf-8", { fatal: false });
            const { wasmModule, bundle } = await loadRubyAssets(rootFolderPath);

            const gemsDir = gemsDirectoryFromBundle(bundle, enc);
            const preopen = new PreopenDirectory(
                "/",
                new Map<string, Inode>([
                    ["gems", gemsDir],
                    ["main.rb", new File(enc.encode(code))],
                    ["alcove-stdin", new File(new Uint8Array(0))],
                ]),
            );

            const stdoutChunks: Uint8Array[] = [];
            const stderrChunks: Uint8Array[] = [];
            const wasi = new WASI(
                [],
                [],
                [
                    new OpenFile(new File([])),
                    new ConsoleStdout((chunk) => {
                        stdoutChunks.push(chunk.slice());
                    }),
                    new ConsoleStdout((chunk) => {
                        stderrChunks.push(chunk.slice());
                    }),
                    preopen,
                ],
                { debug: false },
            );

            const { vm } = await RubyVM.instantiateModule({ module: wasmModule, wasip1: wasi });
            if (!Array.isArray(bundle.loadPaths) || bundle.loadPaths.length === 0) {
                throw new Error("Ruby gems.json missing loadPaths");
            }
            const loadPathArgs = bundle.loadPaths.map((relative) => JSON.stringify(`/gems/${relative}`)).join(", ");
            vm.eval(`$LOAD_PATH.unshift(${loadPathArgs})`);
            vm.eval(RUBY_RUNTIME_SETUP_SCRIPT);

            const compileError = vm.eval("AlcoveRuntime.compile_main").toString();
            stdoutChunks.length = 0;
            stderrChunks.length = 0;

            if (compileError !== "") {
                return {
                    status: "CE",
                    message: compileError,
                };
            }

            ctx = {
                vm,
                root: preopen.dir,
                stdoutChunks,
                stderrChunks,
                enc,
                dec,
            };
            return { status: "ok" };
        } catch (error) {
            return {
                status: "CE",
                message: formatErrorMessage(error),
            };
        }
    },
    exec: async (stdin) => {
        if (ctx == null) return { status: "RE", message: "Run prepare() first." };
        const { vm, root, stdoutChunks, stderrChunks, enc, dec } = ctx;
        stdoutChunks.length = 0;
        stderrChunks.length = 0;
        root.contents.set("alcove-stdin", new File(enc.encode(stdin)));

        try {
            const rawResult = vm.eval("AlcoveRuntime.run_main").toString();
            const newlineIndex = rawResult.indexOf("\n");
            const exitCode = Number(newlineIndex === -1 ? rawResult : rawResult.slice(0, newlineIndex));
            const errorMessage = newlineIndex === -1 ? "" : rawResult.slice(newlineIndex + 1);
            const stdout = dec.decode(concatUint8Arrays(stdoutChunks));
            const stderr = dec.decode(concatUint8Arrays(stderrChunks)).trimEnd();

            if (exitCode === 0) {
                return {
                    status: "ok",
                    stdout,
                };
            }

            const parts = [stderr, errorMessage].filter(Boolean);
            return {
                status: "RE",
                message: parts.length > 0 ? parts.join("\n") : `Exited with code ${exitCode}`,
            };
        } catch (error) {
            const stdout = dec.decode(concatUint8Arrays(stdoutChunks));
            const stderr = dec.decode(concatUint8Arrays(stderrChunks)).trimEnd();

            if (error instanceof WASIProcExit && error.code === 0) {
                return {
                    status: "ok",
                    stdout,
                };
            }

            const thrownMessage =
                error instanceof WASIProcExit ? `Exited with code ${error.code}` : formatErrorMessage(error);
            const parts = [stderr, thrownMessage].filter(Boolean);
            return {
                status: "RE",
                message: parts.length > 0 ? parts.join("\n") : "Runtime Error",
            };
        }
    },
};

const rpc = createBirpc<CallerAPI, WorkerAPI>(workerApi, {
    post: (data) => self.postMessage(data),
    on: (fn) => {
        self.addEventListener("message", (event) => fn(event.data));
    },
});

await rpc.ready.asEvent();
