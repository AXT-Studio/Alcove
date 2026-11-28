// なんで配布されてないんですか！！
// qjs standard libの型定義を自前で書きます
// 足りなくなったら https://quickjs-ng.github.io/quickjs/stdlib/ みて足してください

declare module "qjs:std" {
    export interface StdFile {
        close(): number;
        puts(str: string): void;
        printf(fmt: string, ...args: unknown[]): number;
        flush(): void;
        read(buffer: ArrayBuffer, position: number, length: number): number;
        write(buffer: ArrayBuffer, position: number, length: number): number;
        readAsString(maxSize?: number): string;
        getline(): string | null;
        eof(): boolean;
        error(): boolean;
        clearerr(): void;
    }

    const stdin: StdFile;
    export { stdin as in };
    export const out: StdFile;
    export const err: StdFile;

    export function exit(n: number): never;
    export function open(filename: string, flags: string, errorObj?: { errno: number }): StdFile | null;
    export function fdopen(fd: number, flags: string, errorObj?: { errno: number }): StdFile | null;
    export function loadFile(filename: string, errorObj?: { errno: number }): string | null;
    export function puts(str: string): void;
    export function printf(fmt: string, ...args: unknown[]): number;
    export function getenv(name: string): string | undefined;
}

declare module "qjs:os" {
    export function setTimeout(func: () => void, delay: number): number;
    export function clearTimeout(handle: number): void;
    export function now(): number;
    export function sleep(delayMs: number): void;
    export function read(fd: number, buffer: ArrayBuffer, offset: number, length: number): number;
    export function write(fd: number, buffer: ArrayBuffer, offset: number, length: number): number;
    export function open(filename: string, flags: number, mode?: number): number;
    export function close(fd: number): number;
}
