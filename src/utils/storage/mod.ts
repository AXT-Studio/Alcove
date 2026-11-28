// ================================================================================================
// Storage Module
// ================================================================================================

import { storage } from "#imports";
import type { SupportedLanguages } from "@/utils/language-adapters/protocol";

// ----------------------------------------------------------------
// ストレージに入れる値の型
// ----------------------------------------------------------------

type ProblemStorageItem = {
    userCodes: [
        uuid: string,
        data: { name: string; kind: "Solve" | "Input" | "Judge"; code: string; language: SupportedLanguages },
    ][];
    manualTestcase: {
        input: string;
        expected: string;
    };
    currentTab: "sample" | "custom" | "manual"; // <- 今下部のタブがどれか
    currentEditCode: string; // <- エディタで今開いているコードのUUID
    currentSubmitTargetCode: string; // <- 提出ボタン横の提出対象として今選択しているSolveコードのUUID
};

type GlobalStorageItem = {
    config: {
        defaultLanguage: SupportedLanguages;
        editorFontSize?: number;
        editorWrapWord?: boolean;
    };
};

// ----------------------------------------------------------------
// クラス
// ----------------------------------------------------------------

/**
 * (siteId, problemId)の組ごとに持つアイテムのストレージアクセスクラス
 */
export class ProblemStorage {
    #siteId: string;
    #problemId: string;

    constructor(siteId: string, problemId: string) {
        this.#siteId = siteId;
        this.#problemId = problemId;
    }

    async getItem<K extends keyof ProblemStorageItem>(key: K): Promise<ProblemStorageItem[K] | undefined> {
        const res = await storage.getItem<ProblemStorageItem[K]>(`local:${this.#siteId}:${this.#problemId}:${key}`);
        if (res == null) return undefined;
        return res;
    }

    async setItem<K extends keyof ProblemStorageItem>(key: K, value: ProblemStorageItem[K]): Promise<void> {
        await storage.setItem<ProblemStorageItem[K]>(`local:${this.#siteId}:${this.#problemId}:${key}`, value);
    }

    async upsertItem<K extends keyof ProblemStorageItem>(
        key: K,
        ifNotExist: ProblemStorageItem[K],
    ): Promise<ProblemStorageItem[K] | undefined> {
        const res = await storage.getItem<ProblemStorageItem[K]>(`local:${this.#siteId}:${this.#problemId}:${key}`);
        if (res == null) {
            await storage.setItem<ProblemStorageItem[K]>(`local:${this.#siteId}:${this.#problemId}:${key}`, ifNotExist);
            return ifNotExist;
        }
        return res;
    }
}

/**
 * 拡張機能で1つ持つアイテム(主にグローバル設定)のストレージアクセスクラス
 */
export class GlobalStorage {
    constructor() {}

    async getItem<K extends keyof GlobalStorageItem>(key: K): Promise<GlobalStorageItem[K] | undefined> {
        const res = await storage.getItem<GlobalStorageItem[K]>(`sync:global-storage:${key}`);
        if (res == null) return undefined;
        return res;
    }

    async setItem<K extends keyof GlobalStorageItem>(key: K, value: GlobalStorageItem[K]): Promise<void> {
        await storage.setItem<GlobalStorageItem[K]>(`sync:global-storage:${key}`, value);
    }

    async upsertItem<K extends keyof GlobalStorageItem>(
        key: K,
        ifNotExist: GlobalStorageItem[K],
    ): Promise<GlobalStorageItem[K] | undefined> {
        const res = await storage.getItem<GlobalStorageItem[K]>(`sync:global-storage:${key}`);
        if (res == null) {
            await storage.setItem<GlobalStorageItem[K]>(`sync:global-storage:${key}`, ifNotExist);
            return ifNotExist;
        }
        return res;
    }
}
