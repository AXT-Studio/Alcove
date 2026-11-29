// ================================================================================================
// QuickJS-NG host_wasm bridge
//
// Connects `quickjs-ng-wasi` (`ENABLE_HOST_WASM`) imports to the Web Worker's native WebAssembly.
// ================================================================================================

const VAL_STRIDE = 16;
const TAG_UNDEFINED = 0;
const TAG_F64 = 1;
const TAG_I64 = 2;

const ERR_COMPILE = -1;
const ERR_LINK = -2;
const ERR_RUNTIME = -3;
const ERR_TYPE = -4;
const ERR_RANGE = -5;
const ERR_GENERIC = -6;

type HandleEntry =
    | {
          kind: "module";
          module: WebAssembly.Module;
          exportsJson: Uint8Array;
          importsJson: Uint8Array;
          exportNames: string[];
      }
    | {
          kind: "instance";
          exports: Array<WebAssembly.ExportValue | undefined>;
      };

export type HostWasmImports = {
    validate: (bytesPtr: number, bytesLen: number) => number;
    module_new: (bytesPtr: number, bytesLen: number) => number;
    module_exports_json: (modHandle: number, outPtr: number, outCap: number) => number;
    module_imports_json: (modHandle: number, outPtr: number, outCap: number) => number;
    instance_new: (modHandle: number) => number;
    instance_call: (
        instHandle: number,
        exportIdx: number,
        argsPtr: number,
        argc: number,
        retPtr: number,
        retCap: number,
    ) => number;
    handle_drop: (handle: number) => void;
    last_error_len: () => number;
    last_error_read: (outPtr: number, outCap: number) => number;
};

export type HostWasmBridge = {
    imports: HostWasmImports;
    bindMemory: (memory: WebAssembly.Memory) => void;
};

const toErrorCode = (error: unknown): number => {
    if (error instanceof WebAssembly.CompileError) return ERR_COMPILE;
    if (error instanceof WebAssembly.LinkError) return ERR_LINK;
    if (error instanceof WebAssembly.RuntimeError) return ERR_RUNTIME;
    if (error instanceof TypeError) return ERR_TYPE;
    if (error instanceof RangeError) return ERR_RANGE;
    return ERR_GENERIC;
};

/**
 * Creates the `host_wasm` import table and memory binder for `qjs-host-wasm.wasm`.
 */
export const createHostWasmBridge = (): HostWasmBridge => {
    const enc = new TextEncoder();
    const handles = new Map<number, HandleEntry>();
    let nextHandle = 1;
    let boundMemory: WebAssembly.Memory | null = null;
    let lastErrorBytes = new Uint8Array(0);

    const getMemory = (): WebAssembly.Memory => {
        if (!boundMemory) throw new Error("host_wasm memory is not bound");
        return boundMemory;
    };

    // Always create fresh views from `memory.buffer` because `memory.grow()` detaches older buffers.
    const getBytesView = (ptr: number, len: number): Uint8Array<ArrayBuffer> => {
        const buffer = getMemory().buffer;
        const uPtr = ptr >>> 0;
        const uLen = len >>> 0;
        if (uPtr + uLen > buffer.byteLength) {
            throw new RangeError("host_wasm memory access out of bounds");
        }
        return new Uint8Array(buffer, uPtr, uLen);
    };

    const getDataView = (): DataView => new DataView(getMemory().buffer);

    const recordError = (error: unknown): number => {
        const message = error instanceof Error ? error.message : String(error);
        lastErrorBytes = enc.encode(message);
        return toErrorCode(error);
    };

    const writeJsonBytes = (bytes: Uint8Array, outPtr: number, outCap: number): number => {
        const cap = outCap >>> 0;
        if (bytes.byteLength <= cap && bytes.byteLength > 0) {
            getBytesView(outPtr, bytes.byteLength).set(bytes);
        }
        return bytes.byteLength;
    };

    const getModuleEntry = (handle: number) => {
        const entry = handles.get(handle);
        if (!entry || entry.kind !== "module") {
            throw new TypeError("Invalid WebAssembly.Module handle");
        }
        return entry;
    };

    const getInstanceEntry = (handle: number) => {
        const entry = handles.get(handle);
        if (!entry || entry.kind !== "instance") {
            throw new TypeError("Invalid WebAssembly.Instance handle");
        }
        return entry;
    };

    const readVal = (view: DataView, byteOffset: number): number | bigint | undefined => {
        const tag = view.getUint32(byteOffset, true);
        if (tag === TAG_UNDEFINED) return undefined;
        if (tag === TAG_F64) return view.getFloat64(byteOffset + 8, true);
        if (tag === TAG_I64) return view.getBigInt64(byteOffset + 8, true);
        throw new TypeError(`Unsupported HostWasmVal tag: ${tag}`);
    };

    const writeVal = (view: DataView, byteOffset: number, value: unknown): void => {
        if (typeof value === "bigint") {
            view.setUint32(byteOffset, TAG_I64, true);
            view.setUint32(byteOffset + 4, 0, true);
            view.setBigInt64(byteOffset + 8, BigInt.asIntN(64, value), true);
            return;
        }
        if (value === undefined) {
            view.setUint32(byteOffset, TAG_UNDEFINED, true);
            view.setUint32(byteOffset + 4, 0, true);
            view.setBigInt64(byteOffset + 8, 0n, true);
            return;
        }
        if (typeof value === "number") {
            view.setUint32(byteOffset, TAG_F64, true);
            view.setUint32(byteOffset + 4, 0, true);
            view.setFloat64(byteOffset + 8, value, true);
            return;
        }
        throw new TypeError(`Unsupported WebAssembly return value type: ${typeof value}`);
    };

    const imports: HostWasmImports = {
        validate(bytesPtr, bytesLen) {
            try {
                return WebAssembly.validate(getBytesView(bytesPtr, bytesLen)) ? 1 : 0;
            } catch {
                return 0;
            }
        },

        module_new(bytesPtr, bytesLen) {
            try {
                const module = new WebAssembly.Module(getBytesView(bytesPtr, bytesLen));
                const exportDescs = WebAssembly.Module.exports(module);
                const importDescs = WebAssembly.Module.imports(module);
                const handle = nextHandle++;
                handles.set(handle, {
                    kind: "module",
                    module,
                    exportsJson: enc.encode(JSON.stringify(exportDescs)),
                    importsJson: enc.encode(JSON.stringify(importDescs)),
                    exportNames: exportDescs.map((desc) => desc.name),
                });
                return handle;
            } catch (error) {
                return recordError(error);
            }
        },

        module_exports_json(modHandle, outPtr, outCap) {
            try {
                return writeJsonBytes(getModuleEntry(modHandle).exportsJson, outPtr, outCap);
            } catch (error) {
                return recordError(error);
            }
        },

        module_imports_json(modHandle, outPtr, outCap) {
            try {
                return writeJsonBytes(getModuleEntry(modHandle).importsJson, outPtr, outCap);
            } catch (error) {
                return recordError(error);
            }
        },

        instance_new(modHandle) {
            try {
                const modEntry = getModuleEntry(modHandle);
                const instance = new WebAssembly.Instance(modEntry.module, {});
                const handle = nextHandle++;
                handles.set(handle, {
                    kind: "instance",
                    exports: modEntry.exportNames.map((name) => instance.exports[name]),
                });
                return handle;
            } catch (error) {
                return recordError(error);
            }
        },

        instance_call(instHandle, exportIdx, argsPtr, argc, retPtr, retCap) {
            try {
                const instEntry = getInstanceEntry(instHandle);
                const fn = instEntry.exports[exportIdx >>> 0];
                if (typeof fn !== "function") {
                    throw new TypeError("Export is not a function");
                }
                const count = argc >>> 0;
                const args: Array<number | bigint | undefined> = [];
                if (count > 0) {
                    const view = getDataView();
                    const base = argsPtr >>> 0;
                    if (base + count * VAL_STRIDE > view.byteLength) {
                        throw new RangeError("host_wasm args buffer out of bounds");
                    }
                    for (let i = 0; i < count; i++) {
                        args.push(readVal(view, base + i * VAL_STRIDE));
                    }
                }

                const result = fn(...args);
                if (result === undefined) return 0;

                const values = Array.isArray(result) ? result : [result];
                const cap = retCap >>> 0;
                if (values.length > cap) {
                    throw new RangeError(
                        `WebAssembly multi-value return count (${values.length}) exceeds capacity (${cap})`,
                    );
                }
                const view = getDataView();
                const retBase = retPtr >>> 0;
                if (retBase + values.length * VAL_STRIDE > view.byteLength) {
                    throw new RangeError("host_wasm return buffer out of bounds");
                }
                for (let i = 0; i < values.length; i++) {
                    writeVal(view, retBase + i * VAL_STRIDE, values[i]);
                }
                return values.length;
            } catch (error) {
                return recordError(error);
            }
        },

        handle_drop(handle) {
            handles.delete(handle);
        },

        last_error_len() {
            return lastErrorBytes.byteLength;
        },

        last_error_read(outPtr, outCap) {
            const count = Math.min(lastErrorBytes.byteLength, outCap >>> 0);
            if (count > 0) {
                getBytesView(outPtr, count).set(lastErrorBytes.subarray(0, count));
            }
            return count;
        },
    };

    return {
        imports,
        bindMemory(memory) {
            boundMemory = memory;
        },
    };
};
