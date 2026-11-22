import { storage } from "wxt/utils/storage";
import type { GlobalSettings, JudgeMode } from "./types";

export const DEFAULT_SETTINGS: GlobalSettings = {
    schemaVersion: 1,
    isStrict: false,
    defaultTimeLimit: 2000,
    defaultJudgeMode: "token",
    defaultFloatTolerance: 1e-6,
};

export const settingsItem = storage.defineItem<GlobalSettings>("local:settings", {
    fallback: DEFAULT_SETTINGS,
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const isJudgeMode = (value: unknown): value is JudgeMode => value === "token" || value === "exact";

const isGlobalSettings = (value: unknown): value is GlobalSettings =>
    isRecord(value) &&
    value.schemaVersion === 1 &&
    typeof value.isStrict === "boolean" &&
    typeof value.defaultTimeLimit === "number" &&
    Number.isFinite(value.defaultTimeLimit) &&
    value.defaultTimeLimit > 0 &&
    isJudgeMode(value.defaultJudgeMode) &&
    typeof value.defaultFloatTolerance === "number" &&
    Number.isFinite(value.defaultFloatTolerance) &&
    value.defaultFloatTolerance >= 0;

export const loadSettings = async (): Promise<GlobalSettings> => {
    const stored = await settingsItem.getValue();
    if (!isGlobalSettings(stored)) return { ...DEFAULT_SETTINGS };
    return { ...stored };
};

export const saveSettings = async (partial: Partial<GlobalSettings>): Promise<void> => {
    const next = { ...(await loadSettings()), ...partial, schemaVersion: 1 as const };
    if (!isGlobalSettings(next)) throw new TypeError("Invalid settings.");
    await settingsItem.setValue(next);
};
