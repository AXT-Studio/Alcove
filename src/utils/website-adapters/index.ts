import { atcoderAdapter } from "./atcoder";
import type { WebsiteAdapter } from "./types";

const adapters: readonly WebsiteAdapter[] = [atcoderAdapter];

export const getWebsiteAdapter = (url: URL): WebsiteAdapter | null =>
    adapters.find((adapter) => adapter.match(url)) ?? null;

export { atcoderAdapter };
export type { SampleCase, WebsiteAdapter } from "./types";
