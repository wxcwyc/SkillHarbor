import { NextResponse } from "next/server";

import { createChatRuntimeRunStore } from "../../../../../src/chat/runtime/run-store";
import { getSharedDatabase } from "../../../../../src/db/shared";

export const runtime = "nodejs";

function buildSafeErrorMessage(status: string) {
  if (status === "failed") {
    return "执行失败。你可以稍后重试，或重新发起这个动作。";
  }

  return undefined;
}

export async function GET(
  _request: Request,
  context: {
    params: Promise<{
      runId: string;
    }>;
  }
) {
  const { runId } = await context.params;
  const store = createChatRuntimeRunStore(getSharedDatabase());
  const run = store.getRun(runId);

  if (!run) {
    return NextResponse.json(
      {
        error: "Run not found"
      },
      { status: 404 }
    );
  }

  const summary = store.getRunSummary(runId);
  const safeErrorMessage = buildSafeErrorMessage(run.status);

  return NextResponse.json({
    runId: run.id,
    sessionId: run.sessionId,
    action: run.action,
    status: run.status,
    lifecycle: summary?.lifecycle ?? null,
    result: summary?.result ?? null,
    events: summary?.events ?? [],
    ...(safeErrorMessage
      ? {
          error: {
            message: safeErrorMessage
          }
        }
      : {})
  });
}
