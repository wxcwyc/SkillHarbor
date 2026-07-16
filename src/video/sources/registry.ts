import type { VideoSource } from "../types";
import { createBilibiliSourceAdapter } from "./bilibili";
import { createLocalSourceAdapter } from "./local";
import type { SourceAdapter } from "./types";
import { createYoutubeSourceAdapter } from "./youtube";

export type SourceAdapterRegistry = {
  getAdapter(source: VideoSource): SourceAdapter | null;
};

export function createSourceAdapterRegistry(adapters?: SourceAdapter[]): SourceAdapterRegistry {
  const resolvedAdapters = adapters ?? [
    createLocalSourceAdapter(),
    createYoutubeSourceAdapter(),
    createBilibiliSourceAdapter(),
  ];
  const adapterMap = new Map<VideoSource, SourceAdapter>();

  for (const adapter of resolvedAdapters) {
    adapterMap.set(adapter.source, adapter);
  }

  return {
    getAdapter(source: VideoSource) {
      return adapterMap.get(source) ?? null;
    },
  };
}
