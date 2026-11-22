// Content Script → Background → (MV3: Offscreen Document) → Web Worker
// の各ホップは kind で区別する。実行の混在は execId で区別する。

export type ExecutionSuccess = {
    execId: string;
    status: "succeed";
    returnValue: unknown;
    time: number;
};

export type ExecutionFailure = {
    execId: string;
    status: "CE" | "RE" | "TLE";
    errorMessage: string;
    time: number;
};

export type ExecutionReport = ExecutionSuccess | ExecutionFailure;

export type ExecutionRequest = {
    execId: string;
    code: string;
    fnName: string;
    fnParams: string[];
    isStrict: boolean;
    timeLimit: number;
};

export type RequestMessage = ExecutionRequest & { kind: "request" };
export type RelayMessage = ExecutionRequest & { kind: "relay" };
export type ReportMessage = ExecutionReport & { kind: "report" };
export type ReturnMessage = ExecutionReport & { kind: "return" };

export type PrepareMessage = {
    kind: "prepare";
    execId: string;
    code: string;
    fnName: string;
    isStrict: boolean;
};

export type ReadyMessage = {
    kind: "ready";
    execId: string;
} & ({ status: "OK" } | { status: "CE"; errorMessage: string });

export type ExecuteMessage = {
    kind: "execute";
    execId: string;
    fnParams: string[];
};

export type FinishedMessage = {
    kind: "finished";
    execId: string;
} & ({ status: "succeed"; returnValue: unknown } | { status: "RE"; errorMessage: string });

export const OFFSCREEN_READY_KIND = "offscreen-ready";

export type OffscreenReadyMessage = {
    kind: typeof OFFSCREEN_READY_KIND;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const isStringArray = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((item) => typeof item === "string");

const hasExecutionFields = (value: Record<string, unknown>): value is ExecutionRequest =>
    typeof value.execId === "string" &&
    typeof value.code === "string" &&
    typeof value.fnName === "string" &&
    isStringArray(value.fnParams) &&
    typeof value.isStrict === "boolean" &&
    typeof value.timeLimit === "number" &&
    Number.isFinite(value.timeLimit);

const isExecutionReport = (value: Record<string, unknown>): value is ExecutionReport => {
    if (typeof value.execId !== "string" || typeof value.time !== "number") return false;
    if (value.status === "succeed") return "returnValue" in value;
    return (
        (value.status === "CE" || value.status === "RE" || value.status === "TLE") &&
        typeof value.errorMessage === "string"
    );
};

export const isRequestMessage = (value: unknown): value is RequestMessage =>
    isRecord(value) && value.kind === "request" && hasExecutionFields(value);

export const isRelayMessage = (value: unknown): value is RelayMessage =>
    isRecord(value) && value.kind === "relay" && hasExecutionFields(value);

export const isReportMessage = (value: unknown): value is ReportMessage =>
    isRecord(value) && value.kind === "report" && isExecutionReport(value);

export const isReturnMessage = (value: unknown): value is ReturnMessage =>
    isRecord(value) && value.kind === "return" && isExecutionReport(value);

export const isPrepareMessage = (value: unknown): value is PrepareMessage =>
    isRecord(value) &&
    value.kind === "prepare" &&
    typeof value.execId === "string" &&
    typeof value.code === "string" &&
    typeof value.fnName === "string" &&
    typeof value.isStrict === "boolean";

export const isExecuteMessage = (value: unknown): value is ExecuteMessage =>
    isRecord(value) && value.kind === "execute" && typeof value.execId === "string" && isStringArray(value.fnParams);

export const isReadyMessage = (value: unknown, execId: string): value is ReadyMessage =>
    isRecord(value) &&
    value.kind === "ready" &&
    value.execId === execId &&
    (value.status === "OK" || (value.status === "CE" && typeof value.errorMessage === "string"));

export const isFinishedMessage = (value: unknown, execId: string): value is FinishedMessage =>
    isRecord(value) &&
    value.kind === "finished" &&
    value.execId === execId &&
    ((value.status === "succeed" && "returnValue" in value) ||
        (value.status === "RE" && typeof value.errorMessage === "string"));

export const isOffscreenReadyMessage = (value: unknown): value is OffscreenReadyMessage =>
    isRecord(value) && value.kind === OFFSCREEN_READY_KIND;

export const toRelay = (message: RequestMessage): RelayMessage => ({
    kind: "relay",
    execId: message.execId,
    code: message.code,
    fnName: message.fnName,
    fnParams: message.fnParams,
    isStrict: message.isStrict,
    timeLimit: message.timeLimit,
});

const withoutKind = (report: ExecutionReport): ExecutionReport =>
    report.status === "succeed"
        ? {
              execId: report.execId,
              status: report.status,
              returnValue: report.returnValue,
              time: report.time,
          }
        : {
              execId: report.execId,
              status: report.status,
              errorMessage: report.errorMessage,
              time: report.time,
          };

export const toReport = (report: ExecutionReport): ReportMessage => ({
    kind: "report",
    ...withoutKind(report),
});

export const toReturn = (report: ExecutionReport): ReturnMessage => ({
    kind: "return",
    ...withoutKind(report),
});
