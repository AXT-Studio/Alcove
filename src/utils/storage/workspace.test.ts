import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { fakeBrowser } from "wxt/testing/fake-browser";
import type { ProblemWorkspace } from "./types";

// storage は初回 import 時に browser を掴むので、その前に fakeBrowser を置く。
Reflect.set(globalThis, "browser", fakeBrowser);
Reflect.set(globalThis, "chrome", fakeBrowser);

const { storage } = await import("wxt/utils/storage");
const {
    DEFAULT_SOLUTION_CODE,
    createDebouncedWorkspaceSaver,
    createDefaultWorkspace,
    loadWorkspace,
    saveWorkspace,
    workspaceStorageKey,
} = await import("./workspace");

const KEY = "local:workspace:atcoder:abc001";

const sampleWorkspace = (): ProblemWorkspace => ({
    schemaVersion: 1,
    files: [
        { id: "sol-1", name: "main", kind: "sol", code: "sol", updatedAt: 10 },
        { id: "sol-2", name: "ref", kind: "sol", code: "ref", updatedAt: 11 },
        { id: "gen-1", name: "gen", kind: "gen", code: "gen", updatedAt: 12 },
        { id: "jdg-1", name: "judge", kind: "jdg", code: "jdg", updatedAt: 13 },
    ],
    activeFileId: "gen-1",
    submitFileId: "sol-1",
    customInput: "1\n",
    customExpected: "2\n",
    randomConfig: { solId: "sol-1", genId: "gen-1", refId: "sol-2", jdgId: "jdg-1", count: 8 },
});

const expectDefaultWorkspace = (workspace: ProblemWorkspace): void => {
    expect(workspace.schemaVersion).toBe(1);
    expect(workspace.files).toHaveLength(1);
    expect(workspace.files[0]).toMatchObject({
        name: "main",
        kind: "sol",
        code: DEFAULT_SOLUTION_CODE,
    });
    expect(workspace.activeFileId).toBe(workspace.files[0]?.id);
    expect(workspace.submitFileId).toBe(workspace.files[0]?.id);
    expect(workspace.customInput).toBe("");
    expect(workspace.customExpected).toBe("");
    expect(workspace.randomConfig).toBeUndefined();
};

describe("workspace storage", () => {
    beforeEach(() => {
        fakeBrowser.reset();
    });

    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("creates a workspace with one main solution", () => {
        const before = Date.now();
        const workspace = createDefaultWorkspace();
        const after = Date.now();

        expectDefaultWorkspace(workspace);
        expect(workspace.files[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
        expect(workspace.files[0]?.updatedAt).toBeGreaterThanOrEqual(before);
        expect(workspace.files[0]?.updatedAt).toBeLessThanOrEqual(after);
        expect(createDefaultWorkspace().files[0]?.id).not.toBe(workspace.files[0]?.id);
        expect(DEFAULT_SOLUTION_CODE).toBe('function solve(input: string): string {\n    return "";\n}\n');
    });

    it("returns a fresh default without writing when nothing is stored", async () => {
        const first = await loadWorkspace("atcoder", "abc001");
        const second = await loadWorkspace("atcoder", "abc001");

        expectDefaultWorkspace(first);
        expectDefaultWorkspace(second);
        expect(first.files[0]?.id).not.toBe(second.files[0]?.id);
        expect(await storage.getItem(KEY)).toBeNull();
    });

    it("round-trips a workspace as an object under the problem key", async () => {
        const workspace = sampleWorkspace();
        await saveWorkspace("atcoder", "abc001", workspace);

        expect(workspaceStorageKey("atcoder", "abc001")).toBe(KEY);
        expect(await storage.getItem(KEY)).toEqual(workspace);
        expect(typeof (await storage.getItem(KEY))).toBe("object");
        await expect(loadWorkspace("atcoder", "abc001")).resolves.toEqual(workspace);
    });

    it("keeps workspaces for different problems separate", async () => {
        const atcoder = sampleWorkspace();
        const other = createDefaultWorkspace();
        await saveWorkspace("atcoder", "abc001", atcoder);
        await saveWorkspace("atcoder", "abc002", other);
        await saveWorkspace("shareoj", "abc001", other);

        await expect(loadWorkspace("atcoder", "abc001")).resolves.toEqual(atcoder);
        await expect(loadWorkspace("atcoder", "abc002")).resolves.toEqual(other);
        await expect(loadWorkspace("shareoj", "abc001")).resolves.toEqual(other);
    });

    it("accepts a workspace without randomConfig and one whose random ids are stale", async () => {
        const withoutRandom = sampleWorkspace();
        delete withoutRandom.randomConfig;
        await saveWorkspace("atcoder", "plain", withoutRandom);
        await expect(loadWorkspace("atcoder", "plain")).resolves.toEqual(withoutRandom);

        const dangling = sampleWorkspace();
        dangling.randomConfig = { count: 1, solId: "missing" };
        await storage.setItem(KEY, dangling);
        await expect(loadWorkspace("atcoder", "abc001")).resolves.toEqual(dangling);
    });

    it("returns a default for corrupt data and leaves the stored value in place", async () => {
        const valid = sampleWorkspace();
        const cases: Array<[string, unknown]> = [
            ["string", "broken"],
            ["number", 1],
            ["array", []],
            ["wrong schema", { ...valid, schemaVersion: 2 }],
            ["empty files", { ...valid, files: [] }],
            [
                "bad kind",
                {
                    ...valid,
                    files: [{ ...valid.files[0], kind: "txt" }],
                    activeFileId: "sol-1",
                    submitFileId: "sol-1",
                },
            ],
            [
                "duplicate ids",
                {
                    ...valid,
                    files: [valid.files[0], { ...valid.files[0], name: "copy" }],
                    activeFileId: "sol-1",
                    submitFileId: "sol-1",
                },
            ],
            ["missing active file", { ...valid, activeFileId: "missing" }],
            ["submit file is not a solution", { ...valid, submitFileId: "gen-1" }],
            ["custom input is not a string", { ...valid, customInput: 1 }],
            ["random count is zero", { ...valid, randomConfig: { count: 0 } }],
            ["random count is fractional", { ...valid, randomConfig: { count: 1.5 } }],
            ["random id is not a string", { ...valid, randomConfig: { count: 2, genId: 1 } }],
        ];

        for (const [label, value] of cases) {
            await storage.setItem(KEY, value);
            const loaded = await loadWorkspace("atcoder", "abc001");
            expect(loaded.files[0]?.code, label).toBe(DEFAULT_SOLUTION_CODE);
            expect(loaded.files[0]?.id, label).not.toBe("sol-1");
            expect(await storage.getItem(KEY), label).toEqual(value);
        }
    });

    it("debounces saves and writes only the latest workspace", async () => {
        vi.useFakeTimers();
        const setItem = vi.spyOn(storage, "setItem");
        const saver = createDebouncedWorkspaceSaver("atcoder", "abc001");
        const first = sampleWorkspace();
        const second = { ...sampleWorkspace(), customInput: "next" };

        saver.save(first);
        saver.save(second);
        await vi.advanceTimersByTimeAsync(499);
        expect(setItem).not.toHaveBeenCalled();
        expect(await storage.getItem(KEY)).toBeNull();

        await vi.advanceTimersByTimeAsync(1);
        expect(setItem).toHaveBeenCalledTimes(1);
        expect(setItem).toHaveBeenCalledWith(KEY, second);
        await expect(loadWorkspace("atcoder", "abc001")).resolves.toEqual(second);
    });

    it("flush writes immediately and cancel drops the pending save", async () => {
        vi.useFakeTimers();
        const saver = createDebouncedWorkspaceSaver("atcoder", "abc001", 500);
        const workspace = sampleWorkspace();

        saver.save(workspace);
        await saver.flush();
        await expect(loadWorkspace("atcoder", "abc001")).resolves.toEqual(workspace);

        const cancelled = { ...workspace, customExpected: "later" };
        saver.save(cancelled);
        saver.cancel();
        await vi.advanceTimersByTimeAsync(1_000);
        await expect(loadWorkspace("atcoder", "abc001")).resolves.toEqual(workspace);

        saver.save(cancelled);
        await vi.advanceTimersByTimeAsync(500);
        await expect(loadWorkspace("atcoder", "abc001")).resolves.toEqual(cancelled);
    });

    it("flush waits for a write that the timer already started", async () => {
        vi.useFakeTimers();
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const setItem = vi.spyOn(storage, "setItem").mockImplementation(() => gate);

        const saver = createDebouncedWorkspaceSaver("atcoder", "abc001", 500);
        saver.save(sampleWorkspace());
        await vi.advanceTimersByTimeAsync(500);
        expect(setItem).toHaveBeenCalledTimes(1);

        let flushed = false;
        const pendingFlush = saver.flush().then(() => {
            flushed = true;
        });
        await Promise.resolve();
        expect(flushed).toBe(false);

        release();
        await pendingFlush;
        expect(flushed).toBe(true);
    });
});
