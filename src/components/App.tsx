import "./style.css";
import { useEffect } from "preact/hooks";
import type { WebsiteAdapterModule } from "@/utils/website-adapters/common/type";
import { BottomPanel } from "./BottomPanel";
import { DeleteDialog, Header } from "./Header";
import { MonacoHost } from "./MonacoHost";
import { bootError, disposeWorkspace, initWorkspace, ready, statusMessage } from "./workspace";

export const App = (props: { adapter: WebsiteAdapterModule }) => {
    useEffect(() => {
        let live = true;
        void initWorkspace(props.adapter).then((ok) => {
            if (live && ok) ready.value = true;
        });
        return () => {
            live = false;
            disposeWorkspace();
        };
    }, [props.adapter]);

    return (
        <aside id="axt-alcove-app" lang="en" aria-label="Alcove">
            <p class="alcove-sr" role="status">
                {statusMessage.value}
            </p>
            {bootError.value ? (
                <p class="alcove-boot" role="alert">
                    {bootError.value}
                </p>
            ) : !ready.value ? (
                <p class="alcove-boot">Loading this problem.</p>
            ) : (
                <>
                    <a class="alcove-sr alcove-skip" href="#axt-alcove-tabs">
                        Skip to tests
                    </a>
                    <Header />
                    <div class="alcove-editor-host">
                        <MonacoHost />
                    </div>
                    <BottomPanel />
                    <DeleteDialog />
                </>
            )}
        </aside>
    );
};
