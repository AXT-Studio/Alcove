import preact from "@preact/preset-vite";
import { defineConfig } from "wxt";

export default defineConfig({
    srcDir: "src",
    outDir: "dist",
    vite: () => ({
        plugins: [preact()],
    }),
});
