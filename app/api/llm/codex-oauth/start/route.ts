import { NextResponse } from "next/server";

import { getSharedDatabase } from "../../../../../src/db/shared";
import { ensureCodexOAuthCallbackServer } from "../../../../../src/llm/auth/codex-oauth-callback-server";
import {
  OPENAI_CODEX_CLIENT_ID,
  OPENAI_CODEX_REDIRECT_URI,
  startCodexOAuthSession
} from "../../../../../src/llm/auth/codex-oauth";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      clientId?: string;
      redirectUri?: string;
      mode?: "local-callback" | "manual-paste";
    };

    await ensureCodexOAuthCallbackServer();

    const started = startCodexOAuthSession(getSharedDatabase(), {
      clientId: body.clientId ?? OPENAI_CODEX_CLIENT_ID,
      redirectUri: body.redirectUri ?? OPENAI_CODEX_REDIRECT_URI,
      mode: body.mode ?? "local-callback"
    });

    return NextResponse.json(started);
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to start Codex OAuth"
      },
      { status: 500 }
    );
  }
}
