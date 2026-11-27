import "./style.css";
import type { WebsiteAdapterModule } from "@/utils/website-adapters/common/type";

import { Monaco } from "./Monaco";

export const App = (_props: { adapter: WebsiteAdapterModule }) => {
    return (
        <div id="axt-alcove-app">
            <Monaco />
        </div>
    );
};
