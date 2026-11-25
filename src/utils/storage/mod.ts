// ================================================================================================
// Storage Module
// ================================================================================================

import { storage } from "#imports";
import type { SupportedLanguages } from "@/utils/language-adapters/protocol";

// ----------------------------------------------------------------
// ストレージに入れる値の型
// ----------------------------------------------------------------

/** 問題ごとのユーザーコード。`local:user-codes:{siteId}:{problemId}` */
type StorageUserCodeItem = Map<
    string,
    { name: string; kind: "solve" | "input" | "judge"; code: string; language: SupportedLanguages }
>;

/**
 * 設定項目。
 * `sync:extensions-config:{key}`
 */
type StorageExtensionsConfigItems = {
    defaultLanguage: SupportedLanguages;
};

/**
 * 設定項目のデフォルト
 */
const configDefault: StorageExtensionsConfigItems = {
    defaultLanguage: "plaintext",
};

// ----------------------------------------------------------------
// 読み書きメソッド
// ----------------------------------------------------------------

/**
 * 指定されたサイト・問題のユーザーコードをすべて取得します。
 */
const getUserCode = async (siteId: string, problemId: string): Promise<StorageUserCodeItem> => {
    // storageの当該keyを見て、なければ空のMapを返せばOK
    const getResult = await storage.getItem<StorageUserCodeItem>(`local:user-codes:${siteId}:${problemId}`);
    if (getResult == null) {
        return new Map() as StorageUserCodeItem;
    } else {
        return getResult;
    }
};

/**
 * 指定されたサイト・問題のユーザーコードの保存状態を与えたもので上書きします。
 */
const setUserCode = async (siteId: string, problemId: string, userCodes: StorageUserCodeItem): Promise<void> => {
    await storage.setItem<StorageUserCodeItem>(`local:user-codes:${siteId}:${problemId}`, userCodes);
};

/**
 * 指定された設定項目の値を取得します。
 */
const getConfig = async <P extends keyof StorageExtensionsConfigItems>(
    prop: P,
): Promise<StorageExtensionsConfigItems[P]> => {
    const getResult = await storage.getItem<StorageExtensionsConfigItems[P]>(`sync:extensions-config:${prop}`);
    if (getResult == null) {
        return configDefault[prop];
    } else {
        return getResult;
    }
};

/**
 * 指定された設定項目の値を設定します。
 */
const setConfig = async <P extends keyof StorageExtensionsConfigItems>(
    prop: P,
    value: StorageExtensionsConfigItems[P],
): Promise<void> => {
    await storage.setItem<StorageExtensionsConfigItems[P]>(`sync:extensions-config:${prop}`, value);
};

// ----------------------------------------------------------------
// ESM Export
// ----------------------------------------------------------------

export { getUserCode, setUserCode, getConfig, setConfig };
