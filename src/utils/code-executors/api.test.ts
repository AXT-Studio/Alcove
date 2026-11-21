import { describe, expect, it } from "vite-plus/test";
import { executeCode } from "./api";

type Listener = (message: unknown) => void;

const installBrowser = (): { listeners: Set<Listener>; sent: unknown[] } => {
    const listeners = new Set<Listener>();
    const sent: unknown[] = [];
    Reflect.set(globalThis, "browser", {
        runtime: {
            onMessage: {
                addListener(listener: Listener) {
                    listeners.add(listener);
                },
                removeListener(listener: Listener) {
                    listeners.delete(listener);
                },
            },
            sendMessage(message: unknown) {
                sent.push(message);
                return Promise.resolve();
            },
        },
    });
    return { listeners, sent };
};

describe("executeCode", () => {
    it("sends a request and returns the matching report", async () => {
        const channel = installBrowser();
        const pending = executeCode<[], string>("const sol = (): string => 'ok';", "sol", [], true, 1_500);
        await Promise.resolve();
        expect(channel.sent).toHaveLength(1);
        const request = channel.sent[0] as {
            kind: string;
            execId: string;
            fnName: string;
            fnParams: string[];
            isStrict: boolean;
            timeLimit: number;
        };
        expect(request).toMatchObject({
            kind: "request",
            fnName: "sol",
            fnParams: [],
            isStrict: true,
            timeLimit: 1_500,
        });
        expect(request.execId).toMatch(/^[0-9a-f-]{36}$/);

        for (const listener of channel.listeners) {
            listener({ kind: "report", execId: "other", status: "succeed", returnValue: "nope", time: 1 });
            listener({ kind: "relay", execId: request.execId, status: "succeed", returnValue: "nope", time: 1 });
            listener({ kind: "report", execId: request.execId, status: "succeed", returnValue: "ok", time: 12 });
        }

        await expect(pending).resolves.toEqual({ status: "succeed", returnValue: "ok", time: 12 });
        expect(channel.listeners.size).toBe(0);
    });

    it("returns compile, runtime, and time-limit failures", async () => {
        const channel = installBrowser();
        const pending = executeCode("bad", "sol", ["input"], false, 10);
        await Promise.resolve();
        const request = channel.sent[0] as { execId: string; fnParams: string[] };
        expect(request.fnParams).toEqual(["input"]);
        for (const listener of channel.listeners) {
            listener({
                kind: "report",
                execId: request.execId,
                status: "TLE",
                errorMessage: "Time limit exceeded.",
                time: 10,
            });
        }
        await expect(pending).resolves.toEqual({
            status: "TLE",
            errorMessage: "Time limit exceeded.",
            time: 10,
        });
    });
});
