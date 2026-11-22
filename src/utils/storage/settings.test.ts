import { beforeEach, describe, expect, it } from "vite-plus/test";
import { fakeBrowser } from "wxt/testing/fake-browser";
import type { GlobalSettings } from "./types";

// storage は初回 import 時に browser を掴むので、その前に fakeBrowser を置く。
Reflect.set(globalThis, "browser", fakeBrowser);
Reflect.set(globalThis, "chrome", fakeBrowser);

const { storage } = await import("wxt/utils/storage");
const { DEFAULT_SETTINGS, loadSettings, saveSettings, settingsItem } = await import("./settings");

describe("settings storage", () => {
    beforeEach(() => {
        fakeBrowser.reset();
    });

    it("uses the defined fallback when nothing is stored", async () => {
        expect(settingsItem.key).toBe("local:settings");
        expect(settingsItem.fallback).toEqual(DEFAULT_SETTINGS);
        expect(await settingsItem.getValue()).toBe(DEFAULT_SETTINGS);
        expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);
        expect(await loadSettings()).not.toBe(DEFAULT_SETTINGS);
        expect(DEFAULT_SETTINGS).toEqual({
            schemaVersion: 1,
            isStrict: false,
            defaultTimeLimit: 2000,
            defaultJudgeMode: "token",
            defaultFloatTolerance: 1e-6,
        });
    });

    it("merges a partial update and stores the object directly", async () => {
        await saveSettings({ isStrict: true });
        await saveSettings({ defaultJudgeMode: "exact", defaultTimeLimit: 3_000 });

        const expected: GlobalSettings = {
            schemaVersion: 1,
            isStrict: true,
            defaultTimeLimit: 3_000,
            defaultJudgeMode: "exact",
            defaultFloatTolerance: 1e-6,
        };
        expect(await storage.getItem("local:settings")).toEqual(expected);
        expect(typeof (await storage.getItem("local:settings"))).toBe("object");
        await expect(loadSettings()).resolves.toEqual(expected);
    });

    it("does not let a caller mutate the loaded copy", async () => {
        await saveSettings({ isStrict: true });
        const loaded = await loadSettings();
        loaded.isStrict = false;
        loaded.defaultFloatTolerance = 0;

        expect(await loadSettings()).toMatchObject({ isStrict: true, defaultFloatTolerance: 1e-6 });
        expect(DEFAULT_SETTINGS.isStrict).toBe(false);
    });

    it("returns defaults for corrupt settings and keeps the stored value", async () => {
        const cases: unknown[] = [
            "broken",
            [],
            { schemaVersion: 2 },
            { ...DEFAULT_SETTINGS, isStrict: "yes" },
            { ...DEFAULT_SETTINGS, defaultTimeLimit: 0 },
            { ...DEFAULT_SETTINGS, defaultJudgeMode: "diff" },
            { ...DEFAULT_SETTINGS, defaultFloatTolerance: -1 },
        ];

        for (const value of cases) {
            await storage.setItem("local:settings", value);
            expect(await settingsItem.getValue()).toEqual(value);
            await expect(loadSettings()).resolves.toEqual(DEFAULT_SETTINGS);
            expect(await storage.getItem("local:settings")).toEqual(value);
        }
    });

    it("rejects an invalid partial without replacing valid settings", async () => {
        await saveSettings({ isStrict: true, defaultFloatTolerance: 0 });

        await expect(saveSettings({ defaultTimeLimit: 0 })).rejects.toThrow(TypeError);
        await expect(saveSettings({ defaultTimeLimit: Number.NaN })).rejects.toThrow(/Invalid settings/);
        await expect(saveSettings({ defaultTimeLimit: Number.POSITIVE_INFINITY })).rejects.toThrow(TypeError);
        await expect(saveSettings({ defaultJudgeMode: "diff" as GlobalSettings["defaultJudgeMode"] })).rejects.toThrow(
            TypeError,
        );
        await expect(saveSettings({ defaultFloatTolerance: -0.1 })).rejects.toThrow(TypeError);

        await expect(loadSettings()).resolves.toEqual({
            ...DEFAULT_SETTINGS,
            isStrict: true,
            defaultFloatTolerance: 0,
        });
    });

    it("fills defaults when the stored settings are corrupt and a partial is saved", async () => {
        await storage.setItem("local:settings", { schemaVersion: 1, isStrict: true });
        await saveSettings({ defaultTimeLimit: 1_500 });

        await expect(loadSettings()).resolves.toEqual({
            ...DEFAULT_SETTINGS,
            defaultTimeLimit: 1_500,
        });
    });
});
