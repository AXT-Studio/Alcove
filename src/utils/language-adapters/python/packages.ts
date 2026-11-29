// ================================================================================================
// Language Adapter Module: Python (Allowlisted Packages Loader)
// ================================================================================================

import type { PyodideInterface } from "pyodide";

export type AllowlistedPackageSpec = { kind: "lock"; name: string } | { kind: "wheel"; fileName: string };

/**
 * Top-level import 名から同梱パッケージ解決先への対応表。
 * 許可された 4 パッケージ（ac-library-python, sortedcontainers, more-itertools, numpy）のみを扱う。
 */
export const PYTHON_PACKAGE_ALLOWLIST: Readonly<Record<string, AllowlistedPackageSpec>> = {
    numpy: { kind: "lock", name: "numpy" },
    sortedcontainers: { kind: "lock", name: "sortedcontainers" },
    more_itertools: { kind: "lock", name: "more-itertools" },
    atcoder: { kind: "wheel", fileName: "ac_library_python-0.1.0-py3-none-any.whl" },
};

const isRemoteUrl = (value: string): boolean => /^(?:https?|chrome-extension|moz-extension):\/\//.test(value);

const defaultReadWheelBytes = async (indexURL: string | undefined, fileName: string): Promise<Uint8Array> => {
    if (!indexURL) {
        throw new Error(`Cannot load bundled wheel "${fileName}" without indexURL.`);
    }
    if (isRemoteUrl(indexURL)) {
        const url = new URL(fileName, indexURL).href;
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`Failed to fetch bundled wheel ${fileName} (HTTP ${response.status})`);
        }
        return new Uint8Array(await response.arrayBuffer());
    }
    const fsPromisesSpecifier = "node:fs/promises";
    const pathSpecifier = "node:path";
    const [{ readFile }, { resolve }] = await Promise.all([
        import(/* @vite-ignore */ fsPromisesSpecifier) as Promise<typeof import("node:fs/promises")>,
        import(/* @vite-ignore */ pathSpecifier) as Promise<typeof import("node:path")>,
    ]);
    const bytes = await readFile(resolve(indexURL, fileName));
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
};

export type LoadAllowlistedPackagesOptions = {
    indexURL?: string;
    loadLocalWheelBytes?: (fileName: string) => Promise<Uint8Array>;
};

/**
 * AST から抽出したトップレベル import 名のうち、allowlist に含まれるパッケージのみをロードする。
 */
export const loadAllowlistedPackages = async (
    pyodide: PyodideInterface,
    importedModules: readonly string[],
    options: LoadAllowlistedPackagesOptions = {},
): Promise<void> => {
    const lockNames: string[] = [];
    const seenLockNames = new Set<string>();
    const wheelFileNames: string[] = [];
    const seenWheelFileNames = new Set<string>();

    for (const moduleName of importedModules) {
        const spec = PYTHON_PACKAGE_ALLOWLIST[moduleName];
        if (!spec) continue;
        if (spec.kind === "lock") {
            if (!seenLockNames.has(spec.name)) {
                seenLockNames.add(spec.name);
                lockNames.push(spec.name);
            }
        } else {
            if (!seenWheelFileNames.has(spec.fileName)) {
                seenWheelFileNames.add(spec.fileName);
                wheelFileNames.push(spec.fileName);
            }
        }
    }

    if (lockNames.length > 0) {
        await pyodide.loadPackage(lockNames, {
            messageCallback: () => {},
            errorCallback: () => {},
        });
    }

    if (wheelFileNames.length > 0) {
        const sitePackagesDir = pyodide.runPython("import site; site.getsitepackages()[0]") as string;
        const readWheelBytes =
            options.loadLocalWheelBytes ?? ((fileName: string) => defaultReadWheelBytes(options.indexURL, fileName));
        for (const fileName of wheelFileNames) {
            const bytes = await readWheelBytes(fileName);
            pyodide.unpackArchive(bytes, "zip", { extractDir: sitePackagesDir });
        }
        pyodide.runPython("import importlib; importlib.invalidate_caches()");
    }
};
