import { describe, expect, test } from "vitest";

import {
  ensureLightpandaWebSocketEndpoint,
  resolveConfiguredWebSocketEndpoint,
  resolveLightpandaRuntimeConfig
} from "../../src/browser/lightpanda-manager";

describe("resolveLightpandaRuntimeConfig", () => {
  test("prefers an explicit websocket endpoint when configured", async () => {
    const result = await resolveLightpandaRuntimeConfig({
      env: {
        LIGHTPANDA_WS_ENDPOINT: "ws://127.0.0.1:9222",
        LIGHTPANDA_REPO_PATH: "/tmp/browser"
      },
      pathExists: async () => false
    });

    expect(result).toEqual({
      browserWSEndpoint: "ws://127.0.0.1:9222",
      repoPath: "/tmp/browser"
    });
  });

  test("uses LIGHTPANDA_BIN when provided", async () => {
    const result = await resolveLightpandaRuntimeConfig({
      env: {
        LIGHTPANDA_BIN: "/opt/lightpanda/bin/lightpanda"
      },
      pathExists: async () => true
    });

    expect(result.binaryPath).toBe("/opt/lightpanda/bin/lightpanda");
  });

  test("falls back to the local browser repo zig-out binary", async () => {
    const result = await resolveLightpandaRuntimeConfig({
      env: {
        LIGHTPANDA_REPO_PATH: "/home/dministrator/projects/browser"
      },
      pathExists: async (candidate) =>
        candidate === "/home/dministrator/projects/browser/zig-out/bin/lightpanda"
    });

    expect(result).toEqual({
      repoPath: "/home/dministrator/projects/browser",
      binaryPath: "/home/dministrator/projects/browser/zig-out/bin/lightpanda"
    });
  });
});

describe("ensureLightpandaWebSocketEndpoint", () => {
  test("returns the configured websocket endpoint without spawning a process", async () => {
    const spawnProcess = async () => {
      throw new Error("should not spawn");
    };

    const endpoint = await ensureLightpandaWebSocketEndpoint({
      resolveRuntimeConfig: async () => ({
        browserWSEndpoint: "ws://127.0.0.1:9222"
      }),
      resolveConfiguredEndpoint: async (candidate) => candidate,
      spawnProcess
    });

    expect(endpoint).toBe("ws://127.0.0.1:9222");
  });

  test("starts a local lightpanda serve process when only the binary is available", async () => {
    const spawnProcess = async (command: string, args: string[]) => {
      expect(command).toBe("/home/dministrator/projects/browser/zig-out/bin/lightpanda");
      expect(args).toEqual([
        "serve",
        "--host",
        "127.0.0.1",
        "--port",
        "9222"
      ]);

      return {
        pid: 1234
      };
    };

    const endpoint = await ensureLightpandaWebSocketEndpoint({
      resolveRuntimeConfig: async () => ({
        repoPath: "/home/dministrator/projects/browser",
        binaryPath: "/home/dministrator/projects/browser/zig-out/bin/lightpanda"
      }),
      spawnProcess,
      waitForEndpoint: async (candidate) => {
        expect(candidate).toBe("ws://127.0.0.1:9222");
      }
    });

    expect(endpoint).toBe("ws://127.0.0.1:9222");
  });
});

describe("resolveConfiguredWebSocketEndpoint", () => {
  test("resolves a bare Chrome debugging address to its browser websocket URL", async () => {
    const fetchPage = async (input: string) => {
      expect(input).toBe("http://127.0.0.1:9222/json/version");
      return new Response(JSON.stringify({
        webSocketDebuggerUrl: "ws://127.0.0.1:9222/devtools/browser/browser-id"
      }));
    };

    await expect(resolveConfiguredWebSocketEndpoint(
      "ws://127.0.0.1:9222",
      fetchPage
    )).resolves.toBe("ws://127.0.0.1:9222/devtools/browser/browser-id");
  });
});
