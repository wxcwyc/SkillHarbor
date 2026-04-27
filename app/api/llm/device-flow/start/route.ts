import { NextResponse } from "next/server";

import { createMemoryDatabase } from "../../../../../src/db/client";
import {
  serializeDeviceFlowSession,
  startDeviceFlowSession
} from "../../../../../src/llm/auth/device-flow";

const db = createMemoryDatabase();

export async function POST(request: Request) {
  const body = (await request.json()) as {
    provider?: string;
    verificationUrl?: string;
    expiresAt?: string;
  };

  const session = startDeviceFlowSession(db, {
    provider: body.provider ?? "openai",
    verificationUrl: body.verificationUrl ?? "https://example.com/verify",
    expiresAt: body.expiresAt
  });

  return NextResponse.json(serializeDeviceFlowSession(session));
}
