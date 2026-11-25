// ================================================================================================
// Code Executor: Content Script Public API
// ================================================================================================

import type { SupportedLanguages } from "@/utils/language-adapters/protocol";
import type { RequestMessageData, ReportMessageData } from "@/utils/code-executor/protocol";

export const executeCode = async (
    language: SupportedLanguages,
    code: string,
    stdin: string,
    timeLimit: number, // <- 単位はミリ秒
): Promise<
    | {
          status: "ok";
          stdout: string;
          time: number; // <- 単位はミリ秒
      }
    | {
          status: "CE" | "RE" | "TLE";
          message: string;
          time: number;
      }
> => {
    const execId = crypto.randomUUID();
    // requestを送るとreportが返ってくる
    const requestData: RequestMessageData = {
        execId,
        kind: "request",
        language,
        code,
        stdin,
        timeLimit,
    };
    const reportData: ReportMessageData = await browser.runtime.sendMessage(requestData);
    if (reportData.status === "ok") {
        return {
            status: "ok",
            stdout: reportData.stdout,
            time: reportData.time,
        };
    } else {
        return {
            status: reportData.status,
            message: reportData.message,
            time: reportData.time,
        };
    }
};
