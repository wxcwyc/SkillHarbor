import { NextResponse } from "next/server";

import { createMemoryDatabase } from "../../../../../src/db/client";
import { pollDeviceFlowSession } from "../../../../../src/llm/auth/device-flow";

const db = createMemoryDatabase();

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const sessionId = searchParams.get("sessionId");

  if (!sessionId) {
    return NextResponse.json(
      {
        completed: false,
        state: "reauth_required"
      },
      { status: 400 }
    );
  }

  return NextResponse.json(pollDeviceFlowSession(db, sessionId));
}
