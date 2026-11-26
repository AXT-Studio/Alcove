// ================================================================================================
// WXT Module: 外部ファイルをPublic Assetsとして登録 (.build_cacheにキャッシュ)
// ================================================================================================

import { defineWxtModule } from "wxt/modules";

export default defineWxtModule({
    setup(wxt) {
        wxt.hook("build:publicAssets", (_, assets) => {
            // TODO: ここに実装
        });
    },
});
