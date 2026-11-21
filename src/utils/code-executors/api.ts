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
    const report = new Promise<ReportMessage>((resolve, reject) => {
        const listener = (message: unknown): void => {
            if (!isReportMessage(message) || message.execId !== execId) return;
            browser.runtime.onMessage.removeListener(listener);
            resolve(message);
        };
        browser.runtime.onMessage.addListener(listener);
        const request = {
            kind: "request",
            execId,
            code,
            fnName,
            fnParams,
            isStrict,
            timeLimit,
        } satisfies RequestMessage;
        void browser.runtime.sendMessage(request).catch((error: unknown) => {
            browser.runtime.onMessage.removeListener(listener);
            reject(error instanceof Error ? error : new Error(String(error)));
        });
    });
    return toResult(await report);
}
