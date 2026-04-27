import { NextResponse } from "next/server";

import { getSharedDatabase } from "../../../../../src/db/shared";
import { saveResolvedConnection } from "../../../../../src/llm/auth/store";

export async function POST(request: Request) {
  const body = (await request.json()) as {
    apiKey?: string;
    accountLabel?: string;
  };

  const apiKey = body.apiKey?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: "Missing apiKey" },
      { status: 400 }
    );
  }

  saveResolvedConnection(getSharedDatabase(), {
    provider: "openai",
    authType: "api-key",
    state: "connected",
    accountLabel: body.accountLabel?.trim() || "OpenAI API Key",
    accessToken: apiKey
  });

  return NextResponse.json({
    ok: true
  });
}
