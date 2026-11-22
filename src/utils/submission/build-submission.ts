const FUNCTION_NAME = /^[A-Za-z_$][0-9A-Za-z_$]*$/;

// Node.js (CJS) / Bun は require、Node.js (ESM) と Deno は process.getBuiltinModule、
// それ以外の Deno は Deno.readTextFileSync。提出コードなので型注釈は付けず、@ts-ignore で tsc を通す。
const wrapperFor = (fnName: string): string => `\
;(() => {
    const __aibp_readStdin = () => {
        // @ts-ignore Node.js / Bun の require
        if (typeof require === "function") {
            // @ts-ignore
            return require("node:fs").readFileSync(0, "utf8");
        }
        // @ts-ignore Node.js / Deno の process
        const __aibp_process = globalThis.process;
        // @ts-ignore
        if (__aibp_process && typeof __aibp_process.getBuiltinModule === "function") {
            // @ts-ignore
            return __aibp_process.getBuiltinModule("node:fs").readFileSync(0, "utf8");
        }
        // @ts-ignore Deno
        if (typeof Deno !== "undefined" && typeof Deno.readTextFileSync === "function") {
            // @ts-ignore
            return Deno.readTextFileSync("/dev/stdin");
        }
        throw new Error("標準入力を読めません。");
    };
    const __aibp_input = __aibp_readStdin();
    const __aibp_output = ${fnName}(__aibp_input);
    console.log(__aibp_output);
})();
`;

export const buildSubmissionCode = (userCode: string, fnName = "solve"): string => {
    if (!FUNCTION_NAME.test(fnName)) {
        throw new Error(`関数名が不正です: ${fnName}`);
    }
    const separated = userCode.length === 0 || userCode.endsWith("\n") ? userCode : `${userCode}\n`;
    return `${separated}${wrapperFor(fnName)}`;
};
