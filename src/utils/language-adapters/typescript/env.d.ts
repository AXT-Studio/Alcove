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
    file: (path: '"/dev/stdin"') => {
        /** Returns the contents of standard input as a string. */
        text: () => string;
    };
};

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
