import { useEffect, useState } from "preact/hooks";
import { getWebsiteAdapter } from "../utils/website-adapters";
import type { SampleCase } from "../utils/website-adapters";
import { loadSettings } from "../utils/storage/settings";
import { loadWorkspace } from "../utils/storage/workspace";
import { BottomPanel } from "./BottomPanel";
import { EditorPane } from "./EditorPane";
import { Header } from "./Header";
import { installOverlayFallbacks } from "./overlays";
import "./style.css";
import { createSession, SessionProvider, useSession, type Session } from "./session";

type Boot = { status: "loading" } | { status: "unsupported" } | { status: "ready"; session: Session };

const Desk = () => {
    const session = useSession();
    useEffect(() => {
        const root = document.getElementById("axt-alcove-app");
        if (root === null || Object.hasOwn(HTMLElement.prototype, "focusGroup")) return;
        void import("@microsoft/focusgroup-polyfill").then(({ polyfill }) => {
            polyfill(root);
        });
    }, []);
    return (
        <div id="axt-alcove-app" class="alcove" data-tab={session.tab.value}>
            <Header />
            <EditorPane />
            <BottomPanel />
        </div>
    );
};

const readSamples = (adapter: NonNullable<ReturnType<typeof getWebsiteAdapter>>): SampleCase[] => {
    try {
        return adapter.getSamples(document);
    } catch {
        return [];
    }
};

export const App = () => {
    const [boot, setBoot] = useState<Boot>({ status: "loading" });

    useEffect(() => {
        let cancelled = false;
        let active: Session | undefined;
        void (async () => {
            try {
                await installOverlayFallbacks();
            } catch {
                // 対応ブラウザでは popover と command が属性のまま動く。
            }
            if (cancelled) return;
            const url = new URL(location.href);
            const adapter = getWebsiteAdapter(url);
            const problemId = adapter?.getProblemId(url) ?? null;
            if (adapter === null || problemId === null) {
                setBoot({ status: "unsupported" });
                return;
            }
            const [workspace, settings] = await Promise.all([loadWorkspace(adapter.siteId, problemId), loadSettings()]);
            if (cancelled) return;
            const session = createSession({
                adapter,
                problemId,
                workspace,
                settings,
                samples: readSamples(adapter),
            });
            if (cancelled) {
                await session.dispose();
                return;
            }
            active = session;
            setBoot({ status: "ready", session });
        })();
        return () => {
            cancelled = true;
            void active?.dispose();
        };
    }, []);

    if (boot.status === "loading") {
        return (
            <div id="axt-alcove-app" class="alcove-boot">
                読み込み中
            </div>
        );
    }
    if (boot.status === "unsupported") {
        return (
            <div id="axt-alcove-app" class="alcove-boot">
                このページにはまだ対応していません。
            </div>
        );
    }
    return (
        <SessionProvider session={boot.session}>
            <Desk />
        </SessionProvider>
    );
};
