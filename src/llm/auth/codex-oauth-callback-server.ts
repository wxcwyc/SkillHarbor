import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import type { Database } from "../../db/client";
import { getSharedDatabase } from "../../db/shared";
import {
  completeCodexOAuthSessionFromRedirect,
  exchangeCodexOAuthCode,
  parseCodexOAuthRedirect
} from "./codex-oauth";

const SUCCESS_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Authentication successful</title>
</head>
<body>
  <p>Authentication successful. Return to SkillHarbor to continue.</p>
</body>
</html>`;

const FAILURE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Authentication failed</title>
</head>
<body>
  <p>Authentication failed. Return to SkillHarbor and retry.</p>
</body>
</html>`;

type CallbackServerState = {
  started: boolean;
  starting?: Promise<void>;
};

declare global {
  var __skillharborCodexOauthCallbackServer: CallbackServerState | undefined;
}

function getServerState() {
  if (!globalThis.__skillharborCodexOauthCallbackServer) {
    globalThis.__skillharborCodexOauthCallbackServer = {
      started: false
    };
  }

  return globalThis.__skillharborCodexOauthCallbackServer;
}

export async function handleCodexOAuthCallback(db: Database, callbackUrl: string) {
  const parsed = parseCodexOAuthRedirect(callbackUrl);
  const session = db
    .listLlmAuthSessions()
    .find((record) => record.authType === "codex-oauth" && record.oauthState === parsed.state);

  if (!session) {
    throw new Error("OAuth session not found for callback state");
  }

  completeCodexOAuthSessionFromRedirect(db, session.id, callbackUrl);
  return exchangeCodexOAuthCode(db, session.id);
}

async function respondToCallback(req: IncomingMessage, res: ServerResponse) {
  try {
    const callbackUrl = new URL(req.url ?? "", "http://localhost:1455");
    if (callbackUrl.pathname !== "/auth/callback") {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }

    await handleCodexOAuthCallback(getSharedDatabase(), callbackUrl.toString());
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(SUCCESS_HTML);
  } catch {
    res.statusCode = 400;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(FAILURE_HTML);
  }
}

export async function ensureCodexOAuthCallbackServer() {
  if (process.env.NODE_ENV === "test") {
    return;
  }

  const state = getServerState();
  if (state.started) {
    return;
  }

  if (state.starting) {
    await state.starting;
    return;
  }

  state.starting = new Promise<void>((resolve, reject) => {
    const server = createServer((req, res) => {
      void respondToCallback(req, res);
    });

    server.listen(1455, "127.0.0.1", () => {
      state.started = true;
      state.starting = undefined;
      resolve();
    });

    server.on("error", (error) => {
      state.started = false;
      state.starting = undefined;
      reject(error);
    });
  });

  await state.starting;
}
