import { describe, expect, it } from "vite-plus/test";
import { executeCode } from "./api";

const installBrowser = (reportFor: (request: { execId: string }) => unknown): { sent: unknown[] } => {
    const sent: unknown[] = [];
    Reflect.set(globalThis, "browser", {
        runtime: {
            sendMessage(message: unknown) {
                sent.push(message);
                return Promise.resolve(reportFor(message as { execId: string }));
            },
        },
    });
    return { sent };
};

describe("executeCode", () => {
    it("sends a request and returns the matching report", async () => {
        const channel = installBrowser((request) => ({
            kind: "report",
            execId: request.execId,
            status: "succeed",
            returnValue: "ok",
            time: 12,
        }));
        const pending = executeCode<[], string>("const sol = (): string => 'ok';", "sol", [], true, 1_500);
        await expect(pending).resolves.toEqual({ status: "succeed", returnValue: "ok", time: 12 });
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
    });

    it("rejects a response that belongs to another run", async () => {
        installBrowser(() => ({
            kind: "report",
            execId: "other",
            status: "succeed",
            returnValue: "nope",
            time: 1,
        }));
        await expect(executeCode("bad", "sol", ["input"], false, 10)).rejects.toThrow(
            "実行結果を受け取れませんでした。",
        );
    });

    it("returns compile, runtime, and time-limit failures", async () => {
        const channel = installBrowser((request) => ({
            kind: "report",
            execId: request.execId,
            status: "TLE",
            errorMessage: "Time limit exceeded.",
            time: 10,
        }));
        const pending = executeCode("bad", "sol", ["input"], false, 10);
        await expect(pending).resolves.toEqual({
            status: "TLE",
            errorMessage: "Time limit exceeded.",
            time: 10,
        });
        expect((channel.sent[0] as { fnParams: string[] }).fnParams).toEqual(["input"]);
    });
});
