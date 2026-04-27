import { NextResponse } from "next/server";

import { getSharedDatabase } from "../../../../../src/db/shared";
import {
  completeCodexOAuthSessionFromRedirect,
  exchangeCodexOAuthCode
} from "../../../../../src/llm/auth/codex-oauth";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      sessionId?: string;
      redirectUrl?: string;
    };

    if (!body.sessionId || !body.redirectUrl) {
      return NextResponse.json(
        { error: "Missing sessionId or redirectUrl" },
        { status: 400 }
      );
    }

    const db = getSharedDatabase();
    completeCodexOAuthSessionFromRedirect(
      db,
      body.sessionId,
      body.redirectUrl
    );

    const connection = await exchangeCodexOAuthCode(db, body.sessionId);

    return NextResponse.json({
      ok: true,
      connectionId: connection.id,
      accountLabel: connection.accountLabel
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to complete Codex OAuth"
      },
      { status: 500 }
    );
  }
}
