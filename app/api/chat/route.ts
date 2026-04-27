import { NextResponse } from "next/server";

import { runChatTurn } from "../../../src/chat/orchestrator";
import type { ChatTurnRequest } from "../../../src/chat/types";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as ChatTurnRequest;

    if (!body.message?.trim()) {
      return NextResponse.json(
        {
          error: "Message is required"
        },
        { status: 400 }
      );
    }

    const result = await runChatTurn(body);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Unknown chat failure"
      },
      { status: 500 }
    );
  }
}
