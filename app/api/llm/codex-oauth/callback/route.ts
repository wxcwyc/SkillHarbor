import { NextResponse } from "next/server";

import { getSharedDatabase } from "../../../../../src/db/shared";
import {
  completeCodexOAuthSessionFromRedirect,
  exchangeCodexOAuthCode
} from "../../../../../src/llm/auth/codex-oauth";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const sessionId = url.searchParams.get("sessionId");

    if (!sessionId) {
      return NextResponse.json({ error: "Missing sessionId" }, { status: 400 });
    }

    const db = getSharedDatabase();
    completeCodexOAuthSessionFromRedirect(
      db,
      sessionId,
      request.url
    );

    const connection = await exchangeCodexOAuthCode(db, sessionId);

    return NextResponse.json({
      ok: true,
      connectionId: connection.id,
      accountLabel: connection.accountLabel
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to complete Codex OAuth callback"
      },
      { status: 500 }
    );
  }
}
