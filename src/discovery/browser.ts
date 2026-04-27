import { extractPublicPageWithLightpanda } from "../browser/lightpanda-client";
import type { BrowserExtractResult } from "../browser/types";
import { makeDiscoveryFailure, type DiscoveryResult } from "./status";
import type { DiscoveryCard } from "./types";

export function isUrlQuery(value: string) {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function toBrowserDiscoveryCard(result: BrowserExtractResult): DiscoveryCard {
  const host = (() => {
    try {
      return new URL(result.finalUrl).host;
    } catch {
      return "browser";
    }
  })();

  return {
    id: `browser:${encodeURIComponent(result.finalUrl)}`,
    kind: "page",
    source: "browser",
    title: result.title || result.finalUrl,
    url: result.finalUrl,
    summary: result.summary,
    recommendationReason: "已通过 Lightpanda 执行页面脚本并提取正文，适合继续查看原文或复用到采集流程。",
    meta: [host, `${result.links.length} links`],
    metrics: {
      links: result.links.length
    }
  };
}

export async function extractBrowserDiscoveryResult(url: string): Promise<DiscoveryResult<DiscoveryCard>> {
  try {
    const result = await extractPublicPageWithLightpanda(url);
    return {
      items: [toBrowserDiscoveryCard(result)],
      error: null
    };
  } catch {
    return {
      items: [],
      error: makeDiscoveryFailure("browser", "upstream_error")
    };
  }
}
