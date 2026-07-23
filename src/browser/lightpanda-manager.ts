import { access } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";

import type { LightpandaRuntimeConfig } from "./types";

type ResolveOptions = {
  env?: Record<string, string | undefined>;
  pathExists?: (candidate: string) => Promise<boolean>;
};

type EnsureOptions = {
  resolveRuntimeConfig?: () => Promise<LightpandaRuntimeConfig>;
  resolveConfiguredEndpoint?: (candidate: string) => Promise<string>;
  spawnProcess?: (command: string, args: string[]) => Promise<{ pid?: number } | void>;
  waitForEndpoint?: (candidate: string) => Promise<void>;
};

const DEFAULT_REPO_PATH = "/home/dministrator/projects/browser";
const DEFAULT_LIGHTPANDA_ENDPOINT = "ws://127.0.0.1:9222";
let sharedEndpointPromise: Promise<string> | null = null;

async function defaultPathExists(candidate: string) {
  try {
    await access(candidate);
    return true;
  } catch {
    return false;
  }
}

function trimValue(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export async function resolveConfiguredWebSocketEndpoint(
  candidate: string,
  fetchPage: (input: string) => Promise<Response> = fetch
) {
  try {
    const endpoint = new URL(candidate);
    if (!["ws:", "wss:"].includes(endpoint.protocol) || endpoint.pathname !== "/") {
      return candidate;
    }
    const metadataUrl = new URL("/json/version", candidate);
    metadataUrl.protocol = endpoint.protocol === "wss:" ? "https:" : "http:";
    const response = await fetchPage(metadataUrl.toString());
    if (!response.ok) return candidate;
    const body = await response.json() as { webSocketDebuggerUrl?: unknown };
    return typeof body.webSocketDebuggerUrl === "string" && body.webSocketDebuggerUrl.trim()
      ? body.webSocketDebuggerUrl.trim()
      : candidate;
  } catch {
    return candidate;
  }
}

export async function resolveLightpandaRuntimeConfig(
  options: ResolveOptions = {}
): Promise<LightpandaRuntimeConfig> {
  const env = options.env ?? process.env;
  const pathExists = options.pathExists ?? defaultPathExists;
  const repoPath = trimValue(env.LIGHTPANDA_REPO_PATH) ?? DEFAULT_REPO_PATH;
  const browserWSEndpoint = trimValue(env.LIGHTPANDA_WS_ENDPOINT);

  if (browserWSEndpoint) {
    return {
      browserWSEndpoint,
      repoPath
    };
  }

  const explicitBinary = trimValue(env.LIGHTPANDA_BIN);
  if (explicitBinary && (await pathExists(explicitBinary))) {
    return {
      repoPath,
      binaryPath: explicitBinary
    };
  }

  const repoBinary = path.join(repoPath, "zig-out", "bin", "lightpanda");
  if (await pathExists(repoBinary)) {
    return {
      repoPath,
      binaryPath: repoBinary
    };
  }

  return {
    repoPath
  };
}

async function defaultSpawnProcess(command: string, args: string[]) {
  const child = spawn(command, args, {
    stdio: "ignore"
  });
  child.unref();
  return child;
}

async function defaultWaitForEndpoint(_candidate: string) {
  await new Promise((resolve) => {
    setTimeout(resolve, 250);
  });
}

export async function ensureLightpandaWebSocketEndpoint(
  options: EnsureOptions = {}
): Promise<string> {
  const resolveRuntimeConfig = options.resolveRuntimeConfig ?? resolveLightpandaRuntimeConfig;
  const runtimeConfig = await resolveRuntimeConfig();

  if (runtimeConfig.browserWSEndpoint) {
    const resolveConfiguredEndpoint =
      options.resolveConfiguredEndpoint ?? resolveConfiguredWebSocketEndpoint;
    return resolveConfiguredEndpoint(runtimeConfig.browserWSEndpoint);
  }

  if (!runtimeConfig.binaryPath) {
    throw new Error("Lightpanda WebSocket endpoint is not configured");
  }

  if (!sharedEndpointPromise) {
    const spawnProcess = options.spawnProcess ?? defaultSpawnProcess;
    const waitForEndpoint = options.waitForEndpoint ?? defaultWaitForEndpoint;

    sharedEndpointPromise = (async () => {
      await spawnProcess(runtimeConfig.binaryPath!, [
        "serve",
        "--host",
        "127.0.0.1",
        "--port",
        "9222"
      ]);
      await waitForEndpoint(DEFAULT_LIGHTPANDA_ENDPOINT);
      return DEFAULT_LIGHTPANDA_ENDPOINT;
    })().catch((error) => {
      sharedEndpointPromise = null;
      throw error;
    });
  }

  return sharedEndpointPromise;
}
