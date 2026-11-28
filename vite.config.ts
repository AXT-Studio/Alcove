import { defineConfig } from "vite-plus";

export default defineConfig({
    staged: {
        "*": "vp check --fix",
    },
    fmt: {},
    lint: {
        ignorePatterns: [
            "src/utils/language-adapters/typescript/env.d.ts",
            "src/utils/language-adapters/javascript/shims/**",
            "src/utils/language-templates/**",
        ],
        jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
        rules: { "vite-plus/prefer-vite-plus-imports": "error" },
        options: { typeAware: true, typeCheck: true },
    },
});
