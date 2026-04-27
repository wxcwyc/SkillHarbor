import { NextResponse } from "next/server";

import { createChatRuntimeRunStore } from "../../../../../../src/chat/runtime/run-store";
import { getSharedDatabase } from "../../../../../../src/db/shared";

export const runtime = "nodejs";

function buildSafeErrorMessage(status: string) {
  if (status === "failed") {
    return "执行失败。你可以稍后重试，或重新发起这个动作。";
  }

  return undefined;
}

function buildRunPayload(runId: string) {
  const store = createChatRuntimeRunStore(getSharedDatabase());
  const run = store.getRun(runId);

  if (!run) {
    return null;
  }

  const summary = store.getRunSummary(runId);
  const safeErrorMessage = buildSafeErrorMessage(run.status);

  return {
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
  };
}

function encodeServerEvent(event: string, payload: unknown) {
  return `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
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
  const initialPayload = buildRunPayload(runId);

  if (!initialPayload) {
    return NextResponse.json(
      {
        error: "Run not found"
      },
      { status: 404 }
    );
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let interval: ReturnType<typeof setInterval> | undefined;
      let lastFingerprint = "";
      let emittedEventCount = 0;
      let closed = false;

      const close = () => {
        if (interval) {
          clearInterval(interval);
          interval = undefined;
        }
        if (!closed) {
          closed = true;
          controller.close();
        }
      };

      const emitSnapshot = () => {
        const payload = buildRunPayload(runId);

        if (!payload) {
          controller.enqueue(
            encoder.encode(
              encodeServerEvent("run.failed", {
                runId,
                status: "failed",
                error: {
                  message: "执行失败。你可以稍后重试，或重新发起这个动作。"
                },
                events: []
              })
            )
          );
          close();
          return;
        }

        const fingerprint = JSON.stringify({
          status: payload.status,
          lifecycle: payload.lifecycle,
          events: payload.events,
          result: payload.result
        });

        const nextEvents = payload.events.slice(emittedEventCount);
        for (const event of nextEvents) {
          controller.enqueue(encoder.encode(encodeServerEvent("runtime.event", event)));
        }
        emittedEventCount = payload.events.length;

        if (fingerprint !== lastFingerprint) {
          lastFingerprint = fingerprint;
          const eventName =
            payload.status === "completed"
              ? "run.completed"
              : payload.status === "failed"
                ? "run.failed"
                : "run.update";
          controller.enqueue(encoder.encode(encodeServerEvent(eventName, payload)));
        }

        if (payload.status === "completed" || payload.status === "failed") {
          close();
        }
      };

      emitSnapshot();

      if (!closed) {
        interval = setInterval(emitSnapshot, 250);
      }
    },
    cancel() {
      return undefined;
    }
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive"
    }
  });
}
