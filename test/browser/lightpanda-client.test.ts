import { describe, expect, test, vi } from "vitest";

import { extractPublicPageWithLightpanda } from "../../src/browser/lightpanda-client";

describe("extractPublicPageWithLightpanda", () => {
  test("connects through the configured websocket endpoint and returns normalized extraction", async () => {
    const goto = vi.fn(async () => undefined);
    const pageClose = vi.fn(async () => undefined);
    const contextClose = vi.fn(async () => undefined);
    const disconnect = vi.fn(async () => undefined);

    const page = {
      goto,
      url: vi.fn(() => "https://example.com/final"),
      evaluate: vi.fn(async (_fn, requestedUrl: string) => ({
        requestedUrl,
        title: "Example title",
        description: "Example summary",
        textChunks: ["First paragraph.", "Second paragraph."],
        links: [{ href: "/docs", text: "Docs" }]
      })),
      close: pageClose
    };

    const context = {
      newPage: vi.fn(async () => page),
      close: contextClose
    };

    const connect = vi.fn(async (options: { browserWSEndpoint: string }) => {
      expect(options.browserWSEndpoint).toBe("ws://127.0.0.1:9222");

      return {
        createBrowserContext: vi.fn(async () => context),
        disconnect
      };
    });

    const result = await extractPublicPageWithLightpanda("https://example.com/start", {
      resolveRuntimeConfig: async () => ({
        browserWSEndpoint: "ws://127.0.0.1:9222"
      }),
      connect
    });

    expect(goto).toHaveBeenCalledWith("https://example.com/start", {
      waitUntil: "domcontentloaded"
    });
    expect(result).toEqual({
      requestedUrl: "https://example.com/start",
      finalUrl: "https://example.com/final",
      title: "Example title",
      summary: "Example summary",
      content: "First paragraph.\n\nSecond paragraph.",
      links: [{ href: "https://example.com/docs", text: "Docs" }]
    });
    expect(pageClose).toHaveBeenCalled();
    expect(contextClose).toHaveBeenCalled();
    expect(disconnect).toHaveBeenCalled();
  });

  test("fails clearly when no websocket endpoint is available", async () => {
    await expect(
      extractPublicPageWithLightpanda("https://example.com/start", {
        resolveRuntimeConfig: async () => ({
          repoPath: "/home/dministrator/projects/browser",
          binaryPath: "/home/dministrator/projects/browser/zig-out/bin/lightpanda"
        })
      })
    ).rejects.toThrow("Lightpanda WebSocket endpoint is not configured");
  });
});
