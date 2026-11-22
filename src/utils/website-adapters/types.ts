export type SampleCase = {
    label: string;
    input: string;
    expected: string;
};

export type WebsiteAdapter = {
    readonly siteId: string;
    match(url: URL): boolean;
    getProblemId(url: URL): string | null;
    getSamples(doc: Document): SampleCase[];
    submit(doc: Document, code: string): Promise<{ ok: true } | { ok: false; errorMessage: string }>;
};
