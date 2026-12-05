import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { getProblemId, getSamples, problemIdToUuid, siteId, tryPrepareSubmit } from "./mod";

class MockDataTransfer {
    #data = new Map<string, string>();
    setData(format: string, data: string): void {
        this.#data.set(format, data);
    }
    getData(format: string): string {
        return this.#data.get(format) ?? "";
    }
}

class MockKeyboardEvent extends Event {
    key: string;
    code: string;
    ctrlKey: boolean;
    metaKey: boolean;
    constructor(type: string, init: KeyboardEventInit = {}) {
        super(type, init);
        this.key = init.key ?? "";
        this.code = init.code ?? "";
        this.ctrlKey = init.ctrlKey ?? false;
        this.metaKey = init.metaKey ?? false;
    }
}

class MockClipboardEvent extends Event {
    clipboardData: DataTransfer | null;
    constructor(type: string, init: ClipboardEventInit = {}) {
        super(type, init);
        this.clipboardData = init.clipboardData ?? null;
    }
}

function stubDomGlobals(platform = "MacIntel"): void {
    vi.stubGlobal("DataTransfer", MockDataTransfer);
    vi.stubGlobal("KeyboardEvent", MockKeyboardEvent);
    vi.stubGlobal("ClipboardEvent", MockClipboardEvent);
    vi.stubGlobal("navigator", { platform });
}

function createMockSubmitDocument(options: {
    hasForm?: boolean;
    hasSelect?: boolean;
    hasEditor?: boolean;
    runtimeValues?: string[];
    wrappedJSObject?: unknown;
    defaultView?: object;
}) {
    const dispatchedOnSelect: Event[] = [];
    const dispatchedOnEditor: Event[] = [];
    const scrollIntoView = vi.fn();
    const focus = vi.fn();

    const selectEl = {
        value: "",
        options: (options.runtimeValues ?? ["cpp23-gcc", "typescript-bun14", "python314"]).map((value) => ({ value })),
        dispatchEvent: (event: Event) => {
            dispatchedOnSelect.push(event);
            return true;
        },
    };

    const cmContentEl = {
        focus,
        dispatchEvent: (event: Event) => {
            dispatchedOnEditor.push(event);
            return true;
        },
        ...(options.wrappedJSObject !== undefined ? { wrappedJSObject: options.wrappedJSObject } : {}),
    };

    const formSectionEl = {
        scrollIntoView,
        querySelector: (selector: string) => {
            if (selector === "select#submission-language") return options.hasSelect === false ? null : selectEl;
            if (selector === ".cm-content") return options.hasEditor === false ? null : cmContentEl;
            return null;
        },
    };

    const mockDocument = {
        ...(options.defaultView !== undefined ? { defaultView: options.defaultView } : {}),
        querySelector: (selector: string) => {
            if (selector === "section.submission-form") return options.hasForm === false ? null : formSectionEl;
            return null;
        },
    } as unknown as Document;

    return { mockDocument, selectEl, dispatchedOnSelect, dispatchedOnEditor, scrollIntoView, focus };
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("shareoj website adapter", () => {
    it("exports expected siteId", () => {
        expect(siteId).toBe("shareoj");
    });

    it("extracts problemId from ShareOJ problem URLs", () => {
        expect(getProblemId("https://www.share-oj.net/problems/03An48ZplkcXZaoIyK4Bgy")).toBe("03An48ZplkcXZaoIyK4Bgy");
        expect(getProblemId("https://www.share-oj.net/problems/5GUREZnOVgTsDPKqiPr5Sw/")).toBe(
            "5GUREZnOVgTsDPKqiPr5Sw",
        );
        expect(() => getProblemId("https://www.share-oj.net/contests/abc")).toThrow();
    });

    it("converts 22-char Base62 problemId to lowercase UUIDv4", () => {
        expect(problemIdToUuid("03An48ZplkcXZaoIyK4Bgy")).toBe("01ae9d53-1e36-4ea3-b175-d21643e0e2b4");
        expect(problemIdToUuid("5GUREZnOVgTsDPKqiPr5Sw")).toBe("ad060dd6-0daf-4dee-b3d7-40ec1750a57e");
        expect(() => problemIdToUuid("too-short")).toThrow();
    });

    it("fetches samples from same-origin API including inputFile/outputFile URLs", async () => {
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
            if (url === "https://www.share-oj.net/api/problems/ad060dd6-0daf-4dee-b3d7-40ec1750a57e/samples") {
                return new Response(
                    JSON.stringify({
                        items: [
                            {
                                name: "sample_001.txt",
                                input: "5\n1 2 1 3 2\n",
                                output: "",
                                outputFile: { url: "https://s3.example/out1" },
                            },
                            {
                                name: "sample_002.txt",
                                input: "",
                                inputFile: { url: "https://s3.example/in2" },
                                output: "1\n",
                            },
                        ],
                    }),
                    { status: 200 },
                );
            }
            if (url === "https://s3.example/out1") return new Response("2\n", { status: 200 });
            if (url === "https://s3.example/in2") return new Response("4\n1 2 2 1\n", { status: 200 });
            return new Response("Not Found", { status: 404 });
        });
        vi.stubGlobal("fetch", fetchMock);

        const doc = {
            URL: "https://www.share-oj.net/problems/5GUREZnOVgTsDPKqiPr5Sw",
            defaultView: { location: { href: "https://www.share-oj.net/problems/5GUREZnOVgTsDPKqiPr5Sw" } },
        } as unknown as Document;

        const samples = await getSamples(doc);
        expect([...samples.entries()]).toEqual([
            ["1", { input: "5\n1 2 1 3 2\n", output: "2\n" }],
            ["2", { input: "4\n1 2 2 1\n", output: "1\n" }],
        ]);
    });

    it("returns empty map when problem has no registered samples", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200 })),
        );

        const doc = {
            URL: "https://www.share-oj.net/problems/03An48ZplkcXZaoIyK4Bgy",
        } as unknown as Document;

        const samples = await getSamples(doc);
        expect(samples.size).toBe(0);
    });

    it("returns false for unsupported language (lua) or missing submission form", async () => {
        stubDomGlobals();
        const { mockDocument } = createMockSubmitDocument({});
        expect(await tryPrepareSubmit("print(1)", "lua", mockDocument)).toBe(false);

        const { mockDocument: loggedOutDoc } = createMockSubmitDocument({ hasForm: false });
        expect(await tryPrepareSubmit("console.log(1)", "typescript", loggedOutDoc)).toBe(false);
    });

    it("selects Bun runtime and pastes code into CodeMirror 6 form", async () => {
        stubDomGlobals("MacIntel");
        const { mockDocument, selectEl, dispatchedOnSelect, dispatchedOnEditor, scrollIntoView, focus } =
            createMockSubmitDocument({});

        const ok = await tryPrepareSubmit("console.log(42);", "typescript", mockDocument);
        expect(ok).toBe(true);
        expect(selectEl.value).toBe("typescript-bun14");
        expect(dispatchedOnSelect.map((e) => e.type)).toEqual(["change"]);
        expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth" });
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });

        expect(dispatchedOnEditor).toHaveLength(2);
        const selectAll = dispatchedOnEditor[0] as MockKeyboardEvent;
        expect(selectAll.type).toBe("keydown");
        expect(selectAll.key).toBe("a");
        expect(selectAll.metaKey).toBe(true);
        expect(selectAll.ctrlKey).toBe(false);

        const paste = dispatchedOnEditor[1] as MockClipboardEvent;
        expect(paste.type).toBe("paste");
        expect(paste.clipboardData?.getData("text/plain")).toBe("console.log(42);");
    });

    it("dispatches Backspace when submitting empty code", async () => {
        stubDomGlobals("Linux x86_64");
        const { mockDocument, dispatchedOnEditor } = createMockSubmitDocument({});

        const ok = await tryPrepareSubmit("", "python", mockDocument);
        expect(ok).toBe(true);
        expect(dispatchedOnEditor).toHaveLength(2);
        const selectAll = dispatchedOnEditor[0] as MockKeyboardEvent;
        expect(selectAll.ctrlKey).toBe(true);
        expect(selectAll.metaKey).toBe(false);
        const del = dispatchedOnEditor[1] as MockKeyboardEvent;
        expect(del.type).toBe("keydown");
        expect(del.key).toBe("Backspace");
    });

    it("replaces CodeMirror 6 document via wrappedJSObject.cmTile.view.dispatch and cloneInto on Firefox", async () => {
        stubDomGlobals("MacIntel");
        const dispatch = vi.fn();
        const clonedMarker = { cloned: true };
        const cloneInto = vi.fn(() => clonedMarker);
        vi.stubGlobal("cloneInto", cloneInto);

        const defaultView = { location: { href: "https://www.share-oj.net/problems/5GUREZnOVgTsDPKqiPr5Sw" } };
        const { mockDocument, selectEl, dispatchedOnSelect, dispatchedOnEditor, scrollIntoView, focus } =
            createMockSubmitDocument({
                defaultView,
                wrappedJSObject: {
                    cmTile: {
                        view: {
                            state: { doc: { length: 18 } },
                            dispatch,
                        },
                    },
                },
            });

        const ok = await tryPrepareSubmit("console.log(7);", "typescript", mockDocument);
        expect(ok).toBe(true);
        expect(selectEl.value).toBe("typescript-bun14");
        expect(dispatchedOnSelect.map((e) => e.type)).toEqual(["change"]);
        expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth" });
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });
        expect(cloneInto).toHaveBeenCalledWith(
            { changes: { from: 0, to: 18, insert: "console.log(7);" } },
            defaultView,
        );
        expect(dispatch).toHaveBeenCalledWith(clonedMarker);
        expect(dispatchedOnEditor).toHaveLength(0);
    });

    it("resolves cmTile.root.view and replaces with empty code on Firefox", async () => {
        stubDomGlobals("Linux x86_64");
        const dispatch = vi.fn();
        const cloneInto = vi.fn(<T>(value: T) => value);
        vi.stubGlobal("cloneInto", cloneInto);

        const rootViewObj = {
            state: { doc: { length: 9 } },
            dispatch,
        };
        const { mockDocument, dispatchedOnEditor } = createMockSubmitDocument({
            wrappedJSObject: {
                cmTile: {
                    root: {
                        view: rootViewObj,
                    },
                },
            },
        });

        const ok = await tryPrepareSubmit("", "python", mockDocument);
        expect(ok).toBe(true);
        expect(cloneInto).toHaveBeenCalledWith({ changes: { from: 0, to: 9, insert: "" } }, rootViewObj);
        expect(dispatch).toHaveBeenCalledWith({ changes: { from: 0, to: 9, insert: "" } });
        expect(dispatchedOnEditor).toHaveLength(0);
    });

    it("replaces CodeMirror 6 document via wrappedJSObject.cmView.view.dispatch and cloneInto on Firefox", async () => {
        stubDomGlobals("MacIntel");
        const dispatch = vi.fn();
        const clonedMarker = { cloned: true };
        const cloneInto = vi.fn(() => clonedMarker);
        vi.stubGlobal("cloneInto", cloneInto);

        const defaultView = { location: { href: "https://www.share-oj.net/problems/5GUREZnOVgTsDPKqiPr5Sw" } };
        const { mockDocument, selectEl, dispatchedOnSelect, dispatchedOnEditor, scrollIntoView, focus } =
            createMockSubmitDocument({
                defaultView,
                wrappedJSObject: {
                    cmView: {
                        view: {
                            state: { doc: { length: 12 } },
                            dispatch,
                        },
                    },
                },
            });

        const ok = await tryPrepareSubmit("console.log(42);", "typescript", mockDocument);
        expect(ok).toBe(true);
        expect(selectEl.value).toBe("typescript-bun14");
        expect(dispatchedOnSelect.map((e) => e.type)).toEqual(["change"]);
        expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth" });
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });
        expect(cloneInto).toHaveBeenCalledWith(
            { changes: { from: 0, to: 12, insert: "console.log(42);" } },
            defaultView,
        );
        expect(dispatch).toHaveBeenCalledWith(clonedMarker);
        expect(dispatchedOnEditor).toHaveLength(0);
    });

    it("resolves cmView.rootView.view and replaces with empty code on Firefox", async () => {
        stubDomGlobals("Linux x86_64");
        const dispatch = vi.fn();
        const cloneInto = vi.fn(<T>(value: T) => value);
        vi.stubGlobal("cloneInto", cloneInto);

        const rootViewObj = {
            state: { doc: { length: 5 } },
            dispatch,
        };
        const { mockDocument, dispatchedOnEditor } = createMockSubmitDocument({
            wrappedJSObject: {
                cmView: {
                    rootView: {
                        view: rootViewObj,
                    },
                },
            },
        });

        const ok = await tryPrepareSubmit("", "python", mockDocument);
        expect(ok).toBe(true);
        expect(cloneInto).toHaveBeenCalledWith({ changes: { from: 0, to: 5, insert: "" } }, rootViewObj);
        expect(dispatch).toHaveBeenCalledWith({ changes: { from: 0, to: 5, insert: "" } });
        expect(dispatchedOnEditor).toHaveLength(0);
    });

    it("falls back to KeyboardEvent + ClipboardEvent when wrappedJSObject lacks cmView or cloneInto is unavailable", async () => {
        stubDomGlobals("MacIntel");
        vi.stubGlobal("cloneInto", vi.fn());
        const { mockDocument: noCmViewDoc, dispatchedOnEditor: noCmViewEvents } = createMockSubmitDocument({
            wrappedJSObject: {},
        });
        expect(await tryPrepareSubmit("print(1)", "python", noCmViewDoc)).toBe(true);
        expect(noCmViewEvents).toHaveLength(2);
        expect((noCmViewEvents[1] as MockClipboardEvent).type).toBe("paste");

        vi.stubGlobal("cloneInto", undefined);
        const dispatch = vi.fn();
        const { mockDocument: noCloneDoc, dispatchedOnEditor: noCloneEvents } = createMockSubmitDocument({
            wrappedJSObject: {
                cmView: {
                    view: {
                        state: { doc: { length: 3 } },
                        dispatch,
                    },
                },
            },
        });
        expect(await tryPrepareSubmit("print(2)", "python", noCloneDoc)).toBe(true);
        expect(dispatch).not.toHaveBeenCalled();
        expect(noCloneEvents).toHaveLength(2);
        expect((noCloneEvents[1] as MockClipboardEvent).type).toBe("paste");
    });
});
