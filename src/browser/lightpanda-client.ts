import puppeteer from "puppeteer-core";

import { normalizeExtractedPage } from "./extract-public-page";
import { ensureLightpandaWebSocketEndpoint } from "./lightpanda-manager";
import type { BrowserExtractResult, LightpandaRuntimeConfig, RawExtractedPage } from "./types";

type ConnectOptions = {
  browserWSEndpoint: string;
};

type PageLike = {
  goto: (url: string, options: { waitUntil: "domcontentloaded" }) => Promise<unknown>;
  url: () => string;
  evaluate: (fn: (arg: string) => unknown, arg: string) => Promise<unknown>;
  close: () => Promise<unknown>;
};

type ConnectResult = {
  createBrowserContext: () => Promise<{
    newPage: () => Promise<PageLike>;
    close: () => Promise<unknown>;
  }>;
  disconnect: () => unknown;
};

type ClientDeps = {
  resolveRuntimeConfig?: () => Promise<LightpandaRuntimeConfig>;
  ensureWebSocketEndpoint?: () => Promise<string>;
  connect?: (options: ConnectOptions) => Promise<ConnectResult>;
};

function buildPageSnapshot(page: PageLike, requestedUrl: string) {
  return page.evaluate((inputRequestedUrl) => {
    const textChunks = Array.from(document.querySelectorAll("main, article, p, h1, h2, h3, li"))
      .map((node) => node.textContent?.trim() ?? "")
      .filter(Boolean);

    const description =
      document.querySelector('meta[name="description"]')?.getAttribute("content") ??
      document.querySelector('meta[property="og:description"]')?.getAttribute("content") ??
      undefined;

    const title =
      document.querySelector("title")?.textContent?.trim() ??
      document.querySelector("h1")?.textContent?.trim() ??
      "";

    const links = Array.from(document.querySelectorAll("a")).map((anchor) => ({
      href: anchor.getAttribute("href"),
      text: anchor.textContent?.trim() ?? ""
    }));

    return {
      requestedUrl: inputRequestedUrl,
      finalUrl: window.location.href,
      title,
      description,
      textChunks,
      links
    };
  }, requestedUrl) as Promise<RawExtractedPage>;
}

export async function extractPublicPageWithLightpanda(
  url: string,
  deps: ClientDeps = {}
): Promise<BrowserExtractResult> {
  const connect = deps.connect ?? puppeteer.connect;
  const browserWSEndpoint = deps.ensureWebSocketEndpoint
    ? await deps.ensureWebSocketEndpoint()
    : deps.resolveRuntimeConfig
      ? (await deps.resolveRuntimeConfig()).browserWSEndpoint ??
        (() => {
          throw new Error("Lightpanda WebSocket endpoint is not configured");
        })()
      : await ensureLightpandaWebSocketEndpoint();

  const browser = await connect({
    browserWSEndpoint
  });
  const context = await browser.createBrowserContext();
  const page = await context.newPage();

  try {
    await page.goto(url, {
      waitUntil: "domcontentloaded"
    });

    const snapshot = await buildPageSnapshot(page, url);
    return normalizeExtractedPage({
      ...snapshot,
      requestedUrl: snapshot.requestedUrl || url,
      finalUrl: page.url() || snapshot.finalUrl || url
    });
  } finally {
    await page.close();
    await context.close();
    await Promise.resolve(browser.disconnect());
  }
}
