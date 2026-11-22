import { describe, expect, it } from "vite-plus/test";
import GEN_TEMPLATE from "../assets/templates/gen.ts?raw";
import JDG_TEMPLATE from "../assets/templates/jdg.ts?raw";
import SOL_TEMPLATE from "../assets/templates/sol.ts?raw";
import type { ProblemWorkspace } from "../utils/storage/types";
import {
    addFile,
    canDeleteFile,
    deleteFile,
    effectiveRandomConfig,
    patchRandomConfig,
    renameFile,
} from "./workspace-edits";

const workspace = (): ProblemWorkspace => ({
    schemaVersion: 1,
    files: [
        { id: "sol-1", name: "main", kind: "sol", code: "sol", updatedAt: 1 },
        { id: "sol-2", name: "ref", kind: "sol", code: "ref", updatedAt: 2 },
        { id: "gen-1", name: "generator", kind: "gen", code: "gen", updatedAt: 3 },
        { id: "jdg-1", name: "judge", kind: "jdg", code: "jdg", updatedAt: 4 },
    ],
    activeFileId: "gen-1",
    submitFileId: "sol-1",
    customInput: "",
    customExpected: "",
    randomConfig: { solId: "sol-2", genId: "gen-1", refId: "sol-2", jdgId: "jdg-1", count: 4 },
});

describe("workspace edits", () => {
    it("refuses to delete the last solution and allows deleting any other file", () => {
        const only = workspace();
        only.files = only.files.filter((file) => file.id === "sol-1");
        only.activeFileId = "sol-1";

        expect(canDeleteFile(only, "sol-1")).toBe(false);
        expect(deleteFile(only, "sol-1")).toBeNull();
        expect(canDeleteFile(workspace(), "sol-1")).toBe(true);
        expect(canDeleteFile(workspace(), "gen-1")).toBe(true);
    });

    it("moves the active and submit files when the current one is deleted", () => {
        const next = deleteFile(workspace(), "sol-1");

        expect(next?.submitFileId).toBe("sol-2");
        expect(next?.activeFileId).toBe("gen-1");
        expect(next?.files.map((file) => file.id)).toEqual(["sol-2", "gen-1", "jdg-1"]);
    });

    it("selects the submit file when the active file is deleted", () => {
        const next = deleteFile(workspace(), "gen-1");

        expect(next?.activeFileId).toBe("sol-1");
        expect(next?.randomConfig?.genId).toBeUndefined();
        expect(next?.randomConfig?.refId).toBe("sol-2");
    });

    it("inserts a role template under a name that is not already used", () => {
        const added = addFile(workspace(), "gen", 50);
        const file = added.files.at(-1);

        expect(file).toMatchObject({ kind: "gen", name: "generator-2", code: GEN_TEMPLATE, updatedAt: 50 });
        expect(added.activeFileId).toBe(file?.id);
        expect(addFile(workspace(), "jdg", 51).files.at(-1)?.code).toBe(JDG_TEMPLATE);
        expect(addFile(workspace(), "sol", 52).files.at(-1)).toMatchObject({ name: "sol", code: SOL_TEMPLATE });
    });

    it("rejects an empty rename and trims a real one", () => {
        expect(renameFile(workspace(), "sol-1", "   ")).toBeNull();
        expect(renameFile(workspace(), "missing", "next")).toBeNull();
        expect(renameFile(workspace(), "sol-1", "  main-2  ")?.files[0]?.name).toBe("main-2");
    });

    it("falls back when a saved random config points at a missing file", () => {
        const current = workspace();
        current.randomConfig = { solId: "gone", genId: "gone", refId: "gone", jdgId: "gone", count: 3 };

        expect(effectiveRandomConfig(current)).toEqual({
            solId: "sol-1",
            genId: "gen-1",
            refId: undefined,
            jdgId: undefined,
            count: 3,
        });
    });

    it("clears a reference when the patch sets it back to none", () => {
        const next = patchRandomConfig(workspace(), { refId: undefined, count: 2 });

        expect(next.randomConfig?.refId).toBeUndefined();
        expect(next.randomConfig?.count).toBe(2);
        expect(next.randomConfig?.genId).toBe("gen-1");
    });
});
