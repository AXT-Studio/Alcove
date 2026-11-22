import { describe, expect, it } from "vite-plus/test";
import { popoverCoordinates } from "./overlays";

const viewport = { width: 800, height: 600 };
const size = { width: 200, height: 120 };

describe("popover placement", () => {
    it("places a menu below the trigger's inline start", () => {
        expect(popoverCoordinates({ left: 40, right: 180, top: 20, bottom: 48 }, size, viewport)).toEqual({
            left: 40,
            top: 52,
        });
    });

    it("flips above the trigger when the bottom edge does not fit", () => {
        expect(popoverCoordinates({ left: 40, right: 180, top: 500, bottom: 540 }, size, viewport)).toEqual({
            left: 40,
            top: 376,
        });
    });

    it("aligns to the trigger end when the inline end does not fit", () => {
        expect(popoverCoordinates({ left: 700, right: 780, top: 20, bottom: 48 }, size, viewport)).toEqual({
            left: 580,
            top: 52,
        });
    });
});
