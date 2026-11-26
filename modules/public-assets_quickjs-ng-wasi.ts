// ================================================================================================
// WXT Module: quickjs-ng-wasiをPublic Assetsとして登録
// ================================================================================================

import { defineWxtModule } from "wxt/modules";

export default defineWxtModule({
    setup(wxt) {
        wxt.hook("build:publicAssets", (_, assets) => {
            // TODO: https://github.com/AXT-AyaKoto/quickjs-ng-wasi のGitHub Releaseから持ってきて検証して登録
        });
    },
});
