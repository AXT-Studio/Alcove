export const waitForLoadAndDelay = async (
    delay_ms: number,
    document: Document,
    window: Window & typeof globalThis,
): Promise<void> => {
    await new Promise<void>((resolve) => {
        if (document.readyState === "complete") {
            resolve();
            return;
        }
        window.addEventListener("load", () => resolve(), { once: true });
    });
    await new Promise((resolve) => setTimeout(resolve, delay_ms));
};
