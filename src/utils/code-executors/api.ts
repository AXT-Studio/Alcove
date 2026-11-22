import { isReportMessage, type ReportMessage, type RequestMessage } from "./protocol";

export type CodeExecutionResult<R> =
    | {
          status: "succeed";
          returnValue: R;
          time: number;
      }
    | {
          status: "CE" | "RE" | "TLE";
          errorMessage: string;
          time: number;
      };

const toResult = <R>(message: ReportMessage): CodeExecutionResult<R> => {
    if (message.status === "succeed") {
        return { status: "succeed", returnValue: message.returnValue as R, time: message.time };
    }
    return { status: message.status, errorMessage: message.errorMessage, time: message.time };
};

export async function executeCode<P extends string[], R>(
    code: string,
    fnName: string,
    fnParams: P,
    isStrict: boolean,
    timeLimit: number,
): Promise<CodeExecutionResult<R>> {
    const execId = crypto.randomUUID();
    const request = {
        kind: "request",
        execId,
        code,
        fnName,
        fnParams,
        isStrict,
        timeLimit,
    } satisfies RequestMessage;
    // 結果は sendMessage の応答で返す。runtime.sendMessage の再放送は Firefox の content script に届かない。
    const message: unknown = await browser.runtime.sendMessage(request);
    if (!isReportMessage(message) || message.execId !== execId) {
        throw new Error("実行結果を受け取れませんでした。");
    }
    return toResult(message);
}
