import { NextResponse } from "next/server";

import { runChatTurn } from "../../../../src/chat/orchestrator";
import { createChatRuntimeRunStore } from "../../../../src/chat/runtime/run-store";
import { getSharedSessionMemoryStore } from "../../../../src/chat/session-memory-store";
import { getSharedDatabase } from "../../../../src/db/shared";
import type { ChatTurnRequest, ChatTurnResult } from "../../../../src/chat/types";

export const runtime = "nodejs";

function makeChatSessionId() {
  return `chat_session_${Math.random().toString(36).slice(2, 10)}`;
}

function stripNestedRuntime(result: ChatTurnResult): ChatTurnResult {
  return {
    ...result,
    runId: undefined,
    runtime: undefined
  };
}

export async function POST(request: Request) {
  const body = (await request.json()) as ChatTurnRequest;

  if (!body.message?.trim()) {
    return NextResponse.json(
      {
        error: "Message is required"
      },
      { status: 400 }
    );
  }

  const store = createChatRuntimeRunStore(getSharedDatabase());
  const sessionMemoryStore = getSharedSessionMemoryStore();
  const sessionId = body.context?.sessionId ?? makeChatSessionId();
  sessionMemoryStore.appendTurn({
    sessionId,
    role: "user",
    content: body.message
  });
  const run = store.createManagedRun({
    sessionId
  });

  void Promise.resolve().then(async () => {
    store.startRun(run.id);

    try {
      const result = await runChatTurn({
        ...body,
        context: {
          ...body.context,
          sessionId
        }
      });

      store.completeRun(run.id, {
        reply: result.reply,
        result: stripNestedRuntime(result)
      });
      sessionMemoryStore.appendTurn({
        sessionId,
        role: "assistant",
        content: result.reply
      });
    } catch (error) {
      store.failRun(
        run.id,
        error instanceof Error ? error.message : "Unknown chat run failure"
      );
    }
  });

  return NextResponse.json(
    {
      runId: run.id,
      sessionId,
      status: run.status
    },
    { status: 202 }
  );
}
