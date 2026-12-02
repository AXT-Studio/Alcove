// ================================================================================================
// Landuage Adapter Module: TypeScript --- Declare (for Monaco, tsc)
// src/utils/language-adapters/javascript/shims/ によって入るshimの型定義を提供
// テスト実行時のトランスパイルのほか、Monaco EditorでTypeScript開いているときもこのd.tsを読み込みます
// ================================================================================================

// ----------------------------------------------------------------
// src/utils/language-adapters/javascript/shims/preload.ts
// ----------------------------------------------------------------

declare const console: {
    /** Outputs a message to standard output, followed by a newline. */
    log: (...values: unknown[]) => void;
    /** Outputs a message to standard error, followed by a newline. */
    error: (...values: unknown[]) => void;
};

declare const process: {
    /** Terminates the process with an optional exit code. */
    exit: (code?: number) => void;
    stdout: {
        /** Writes a string to standard output without a trailing newline. */
        write: (str: string) => void;
    };
    stderr: {
        /** Writes a string to standard error without a trailing newline. */
        write: (str: string) => void;
    };
};

declare class TextEncoder {
    /** Encodes a string into UTF-8 bytes. */
    encode(input?: string): Uint8Array;
}

declare class TextDecoder {
    /** Decodes UTF-8 bytes into a string. */
    decode(input?: ArrayLike<number>): string;
}

declare const Bun: {
    file: (path: "/dev/stdin") => {
        /** Returns the contents of standard input as a string. */
        text: () => string;
    };
};

// ----------------------------------------------------------------
// QuickJS-NG built-in globals (not included in lib: ["esnext"])
// ----------------------------------------------------------------

/** Decodes a Base64-encoded ASCII string into a binary string. */
declare function atob(data: string): string;

/** Encodes a binary string into a Base64-encoded ASCII string. */
declare function btoa(data: string): string;

/** Queues a microtask to be executed before control returns to the event loop. */
declare function queueMicrotask(callback: () => void): void;

declare const performance: {
    /** Returns a high-resolution timestamp in milliseconds. */
    now(): number;
    /** Returns the time origin timestamp in milliseconds. */
    readonly timeOrigin: number;
};

/** Represents an abnormal event that occurs as a result of calling a Web API method or property. */
declare class DOMException extends Error {
    constructor(message?: string, name?: string);
    readonly code: number;
    readonly message: string;
    readonly name: string;
    readonly INDEX_SIZE_ERR: 1;
    readonly DOMSTRING_SIZE_ERR: 2;
    readonly HIERARCHY_REQUEST_ERR: 3;
    readonly WRONG_DOCUMENT_ERR: 4;
    readonly INVALID_CHARACTER_ERR: 5;
    readonly NO_DATA_ALLOWED_ERR: 6;
    readonly NO_MODIFICATION_ALLOWED_ERR: 7;
    readonly NOT_FOUND_ERR: 8;
    readonly NOT_SUPPORTED_ERR: 9;
    readonly INUSE_ATTRIBUTE_ERR: 10;
    readonly INVALID_STATE_ERR: 11;
    readonly SYNTAX_ERR: 12;
    readonly INVALID_MODIFICATION_ERR: 13;
    readonly NAMESPACE_ERR: 14;
    readonly INVALID_ACCESS_ERR: 15;
    readonly VALIDATION_ERR: 16;
    readonly TYPE_MISMATCH_ERR: 17;
    readonly SECURITY_ERR: 18;
    readonly NETWORK_ERR: 19;
    readonly ABORT_ERR: 20;
    readonly URL_MISMATCH_ERR: 21;
    readonly QUOTA_EXCEEDED_ERR: 22;
    readonly TIMEOUT_ERR: 23;
    readonly INVALID_NODE_TYPE_ERR: 24;
    readonly DATA_CLONE_ERR: 25;
    static readonly INDEX_SIZE_ERR: 1;
    static readonly DOMSTRING_SIZE_ERR: 2;
    static readonly HIERARCHY_REQUEST_ERR: 3;
    static readonly WRONG_DOCUMENT_ERR: 4;
    static readonly INVALID_CHARACTER_ERR: 5;
    static readonly NO_DATA_ALLOWED_ERR: 6;
    static readonly NO_MODIFICATION_ALLOWED_ERR: 7;
    static readonly NOT_FOUND_ERR: 8;
    static readonly NOT_SUPPORTED_ERR: 9;
    static readonly INUSE_ATTRIBUTE_ERR: 10;
    static readonly INVALID_STATE_ERR: 11;
    static readonly SYNTAX_ERR: 12;
    static readonly INVALID_MODIFICATION_ERR: 13;
    static readonly NAMESPACE_ERR: 14;
    static readonly INVALID_ACCESS_ERR: 15;
    static readonly VALIDATION_ERR: 16;
    static readonly TYPE_MISMATCH_ERR: 17;
    static readonly SECURITY_ERR: 18;
    static readonly NETWORK_ERR: 19;
    static readonly ABORT_ERR: 20;
    static readonly URL_MISMATCH_ERR: 21;
    static readonly QUOTA_EXCEEDED_ERR: 22;
    static readonly TIMEOUT_ERR: 23;
    static readonly INVALID_NODE_TYPE_ERR: 24;
    static readonly DATA_CLONE_ERR: 25;
}

declare namespace WebAssembly {
    type BufferSource = ArrayBufferView | ArrayBuffer;
    type ImportExportKind = "function" | "table" | "memory" | "global";
    type ExportValue = Function;
    type Exports = Record<string, ExportValue>;
    type Imports = Record<string, Record<string, unknown>>;

    interface ModuleExportDescriptor {
        kind: ImportExportKind;
        name: string;
    }

    interface ModuleImportDescriptor {
        kind: ImportExportKind;
        module: string;
        name: string;
    }

    interface WebAssemblyInstantiatedSource {
        instance: Instance;
        module: Module;
    }

    /** Indicates an error during WebAssembly decoding or validation. */
    class CompileError extends Error {
        constructor(message?: string);
    }

    /** Indicates an error during WebAssembly module instantiation. */
    class LinkError extends Error {
        constructor(message?: string);
    }

    /** Indicates an error thrown whenever WebAssembly specifies a trap. */
    class RuntimeError extends Error {
        constructor(message?: string);
    }

    /** Represents a compiled WebAssembly module. */
    class Module {
        constructor(bytes: BufferSource);
        static exports(moduleObject: Module): ModuleExportDescriptor[];
        static imports(moduleObject: Module): ModuleImportDescriptor[];
    }

    /** Represents a stateful, executable instance of a WebAssembly module. */
    class Instance {
        constructor(module: Module, importObject?: Imports);
        readonly exports: Exports;
    }

    /** Validates a typed array of WebAssembly binary code. */
    function validate(bytes: BufferSource): boolean;

    /** Compiles a WebAssembly.Module from a BufferSource asynchronously. */
    function compile(bytes: BufferSource): Promise<Module>;

    /** Compiles and instantiates WebAssembly code from a BufferSource asynchronously. */
    function instantiate(bytes: BufferSource, importObject?: Imports): Promise<WebAssemblyInstantiatedSource>;

    /** Instantiates a compiled WebAssembly.Module asynchronously. */
    function instantiate(moduleObject: Module, importObject?: Imports): Promise<Instance>;
}

// ----------------------------------------------------------------
// src/utils/language-adapters/javascript/shims/node/fs.ts
// ----------------------------------------------------------------

declare module "node:fs" {
    /** Returns the contents of standard input as a string. */
    export const readFileSync: (path: "/dev/stdin" | 0, options?: "utf8") => string;
}

// ----------------------------------------------------------------
// src/utils/language-adapters/javascript/shims/bare/fs.ts
// ----------------------------------------------------------------

declare module "fs" {
    /** Returns the contents of standard input as a string. */
    export const readFileSync: (path: "/dev/stdin" | 0, options?: "utf8") => string;
}
