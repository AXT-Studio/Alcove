// ================================================================================================
// IntelliSense: Adapter Worker (1 Worker = 1 言語セッション)
// ================================================================================================

import type {
    IntelliSenseAdapterModule,
    IntelliSenseMethod,
    IntelliSenseMethodMap,
    IntelliSenseReadyMessage,
    IntelliSenseRequestMessage,
    IntelliSenseResponseMessage,
    IntelliSenseWorkerInboundMessage,
} from "./protocol";
import type { IntelliSenseLanguage } from "./registry";

let activeAdapter: IntelliSenseAdapterModule | null = null;
let activeCtx: unknown = null;
let initialized = false;

const formatError = (error: unknown): string => {
    if (error instanceof Error) return error.message;
    return String(error);
};

const loadAdapter = async (language: IntelliSenseLanguage): Promise<IntelliSenseAdapterModule> => {
    switch (language) {
        case "lua":
            return (await import("./adapters/lua/mod")) as IntelliSenseAdapterModule;
        case "python":
            return (await import("./adapters/python/mod")) as IntelliSenseAdapterModule;
        case "ruby":
            return (await import("./adapters/ruby/mod")) as IntelliSenseAdapterModule;
    }
};

const emptyResultFor = <M extends IntelliSenseMethod>(method: M): IntelliSenseMethodMap[M]["res"] => {
    switch (method) {
        case "analyze":
            return [] as IntelliSenseMethodMap[M]["res"];
        case "complete":
            return [] as IntelliSenseMethodMap[M]["res"];
        case "hover":
            return null as IntelliSenseMethodMap[M]["res"];
        case "signatureHelp":
            return null as IntelliSenseMethodMap[M]["res"];
    }
};

const handleInit = async (
    language: IntelliSenseLanguage,
    rootFolderPath: string,
): Promise<IntelliSenseReadyMessage> => {
    try {
        const adapter = await loadAdapter(language);
        const res = await adapter.init({ rootFolderPath });
        if (res.status === "ok") {
            activeAdapter = adapter;
            activeCtx = res.ctx;
            initialized = true;
            return { kind: "ready", status: "ok" };
        }
        return { kind: "ready", status: "error", message: res.message };
    } catch (error) {
        return { kind: "ready", status: "error", message: formatError(error) };
    }
};

const dispatchMethod = async <M extends IntelliSenseMethod>(
    adapter: IntelliSenseAdapterModule,
    ctx: unknown,
    method: M,
    payload: IntelliSenseMethodMap[M]["req"],
): Promise<IntelliSenseMethodMap[M]["res"]> => {
    switch (method) {
        case "analyze": {
            const fn = adapter.analyze;
            return (
                fn ? await fn(ctx, payload as IntelliSenseMethodMap["analyze"]["req"]) : []
            ) as IntelliSenseMethodMap[M]["res"];
        }
        case "complete": {
            const fn = adapter.complete;
            return (
                fn ? await fn(ctx, payload as IntelliSenseMethodMap["complete"]["req"]) : []
            ) as IntelliSenseMethodMap[M]["res"];
        }
        case "hover": {
            const fn = adapter.hover;
            return (
                fn ? await fn(ctx, payload as IntelliSenseMethodMap["hover"]["req"]) : null
            ) as IntelliSenseMethodMap[M]["res"];
        }
        case "signatureHelp": {
            const fn = adapter.signatureHelp;
            return (
                fn ? await fn(ctx, payload as IntelliSenseMethodMap["signatureHelp"]["req"]) : null
            ) as IntelliSenseMethodMap[M]["res"];
        }
    }
};

const handleRequest = async <M extends IntelliSenseMethod>(
    msg: IntelliSenseRequestMessage<M>,
): Promise<IntelliSenseResponseMessage<M>> => {
    const { reqId, method, payload } = msg;
    if (!initialized || !activeAdapter) {
        return { kind: "response", reqId, status: "error", message: "Adapter not initialized" };
    }
    try {
        const result = await dispatchMethod(activeAdapter, activeCtx, method, payload);
        return { kind: "response", reqId, status: "ok", result };
    } catch (error) {
        // 未定義や一時的な失敗はエラー応答に留め、Worker 自体は落とさない
        return { kind: "response", reqId, status: "error", message: formatError(error) };
    }
};

const postOutbound = (message: IntelliSenseReadyMessage | IntelliSenseResponseMessage): void => {
    self.postMessage(message);
};

self.addEventListener("message", async (event: Event) => {
    if (!(event instanceof MessageEvent)) return;
    const data = event.data as IntelliSenseWorkerInboundMessage | undefined;
    if (!data || typeof data !== "object" || !("kind" in data)) return;

    if (data.kind === "init") {
        postOutbound(await handleInit(data.language, data.rootFolderPath));
        return;
    }

    if (data.kind === "request") {
        if (!initialized && !activeAdapter) {
            postOutbound({
                kind: "response",
                reqId: data.reqId,
                status: "error",
                message: "Adapter not initialized",
            });
            return;
        }
        try {
            postOutbound(await handleRequest(data));
        } catch {
            postOutbound({
                kind: "response",
                reqId: data.reqId,
                status: "ok",
                result: emptyResultFor(data.method),
            });
        }
    }
});
