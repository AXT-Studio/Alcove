// ================================================================================================
// Type of Website Adapter Module
// ================================================================================================

import type { SupportedLanguages } from "@/utils/language-adapters/protocol";

export type WebsiteAdapterModule = {
    siteId: string;
    getProblemId: (url: string) => string;
    getSamples: (document: Document) => Promise<
        Map<
            string,
            {
                input: string;
                output: string;
            }
        >
    >;
    tryPrepareSubmit: (code: string, language: SupportedLanguages, document: Document) => Promise<boolean>;
};
