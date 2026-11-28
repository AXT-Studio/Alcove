// ================================================================================================
// "AyaExpTech Alcove" User Code Template --- Language: TypeScript / Kind: Judge
// https://github.com/AXT-Studio/Alcove
// ================================================================================================

import { readFileSync } from "node:fs";

type JudgePayload = { I: string; T: string; C: string };
function parseJudgeStdin(stdin: string): JudgePayload {
    const header = /^(\d+) (\d+) (\d+) /;
    const m = header.exec(stdin);
    if (!m) throw new Error("invalid judge stdin header");
    const lenI = Number(m[1]);
    const lenT = Number(m[2]);
    const lenC = Number(m[3]);
    const body = stdin.slice(m[0].length);
    const bytes = new TextEncoder().encode(body);
    const expected = lenI + 1 + lenT + 1 + lenC;
    if (bytes.length !== expected) {
        throw new Error(`judge stdin body length mismatch: ${bytes.length} !== ${expected}`);
    }
    const dec = new TextDecoder();
    const slice = (start: number, len: number) => dec.decode(bytes.subarray(start, start + len));
    return {
        I: slice(0, lenI),
        T: slice(lenI + 1, lenT),
        C: slice(lenI + 1 + lenT + 1, lenC),
    };
}

const { T, C } = parseJudgeStdin(readFileSync("/dev/stdin", "utf8"));
const tokens = (text: string): string[] => {
    const trimmed = text.trim();
    if (trimmed === "") return [];
    return trimmed.split(/\s+/);
};
const isAC = (() => {
    const T_tokens = tokens(T);
    const C_tokens = tokens(C);
    if (T_tokens.length !== C_tokens.length) return false;
    for (let i = 0; i < T_tokens.length; i++) {
        const t = T_tokens[i];
        const c = C_tokens[i];
        const t_num = Number(t);
        const c_num = Number(c);
        if (!Number.isNaN(t_num) && !Number.isNaN(c_num)) {
            if (Math.abs(t_num - c_num) > 1e-6) return false;
        } else {
            if (t !== c) return false;
        }
    }
    return true;
})();
console.log(isAC ? "AC" : "WA");
