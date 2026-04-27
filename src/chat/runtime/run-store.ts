import {
  makeChatRuntimeEvent,
  makeChatRuntimeRun,
  type Database
} from "../../db/client";
import type {
  ChatRuntimeEventRecord,
  ChatRuntimeRunRecord
} from "../../db/schema";
import type { ChatTurnResult } from "../types";
import type { ChatRuntimeEventPayload, ChatRuntimeRunSummary } from "./types";

function nowIso() {
  return new Date().toISOString();
}

function makeId(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

type RuntimeTurnInput = Pick<ChatTurnResult, "mode" | "action" | "requiresConfirmation">;

function splitAssistantDeltas(text: string) {
  const normalized = text.trim();

  if (!normalized) {
    return [];
  }

  const chunks: string[] = [];
  const chunkSize = 24;

  for (let index = 0; index < normalized.length; index += chunkSize) {
    chunks.push(normalized.slice(index, index + chunkSize));
  }

  return chunks;
}

function appendEvent(
  db: Database,
  runId: string,
  kind: ChatRuntimeEventRecord["kind"],
  input?: {
    message?: string;
    payload?: ChatRuntimeEventPayload;
  }
) {
  db.insertChatRuntimeEvent(
    makeChatRuntimeEvent({
      runId,
      kind,
      message: input?.message,
      payload: input?.payload
    })
  );
}

export function createChatRuntimeRunStore(db: Database) {
  function parseStoredResult(resultJson: string | undefined) {
    if (!resultJson) {
      return null;
    }

    try {
      return JSON.parse(resultJson) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  function parseStoredEvent(event: ChatRuntimeEventRecord) {
    let payload: ChatRuntimeEventPayload | undefined;

    if (event.payloadJson) {
      try {
        payload = JSON.parse(event.payloadJson) as ChatRuntimeEventPayload;
      } catch {
        payload = undefined;
      }
    }

    return {
      kind: event.kind,
      createdAt: event.createdAt,
      message: event.message,
      payload
    };
  }

  function hasEventKind(runId: string, kind: ChatRuntimeEventRecord["kind"]) {
    return db.listChatRuntimeEventsForRun(runId).some((event) => event.kind === kind);
  }

  return {
    createManagedRun(input: {
      sessionId: string;
      turnMode?: ChatRuntimeRunRecord["turnMode"];
      action?: ChatTurnResult["action"];
      requiresConfirmation?: boolean;
    }) {
      const run = makeChatRuntimeRun({
        sessionId: input.sessionId,
        turnMode: input.turnMode ?? "chat",
        action: input.action,
        requiresConfirmation: input.requiresConfirmation ?? false,
        status: "queued"
      });
      db.insertChatRuntimeRun(run);
      return run;
    },
    createRun(input: {
      sessionId: string;
      turn: RuntimeTurnInput;
    }): ChatRuntimeRunRecord | null {
      if (input.turn.mode !== "action") {
        return null;
      }

      const run = makeChatRuntimeRun({
        sessionId: input.sessionId,
        turnMode: input.turn.mode,
        action: input.turn.action,
        requiresConfirmation: input.turn.requiresConfirmation,
        status: "queued"
      });
      db.insertChatRuntimeRun(run);
      return run;
    },
    startRun(runId: string) {
      const startedAt = nowIso();
      const run = db.updateChatRuntimeRun(runId, {
        status: "running",
        startedAt,
        updatedAt: startedAt
      });
      if (!run) {
        return null;
      }
      appendEvent(db, runId, "start", {
        payload: {
          type: "lifecycle",
          phase: "run_started"
        }
      });
      return run;
    },
    completeRun(runId: string, result: { reply?: string; result?: ChatTurnResult } = {}) {
      const endedAt = nowIso();
      const replyMessage = result.result?.reply ?? result.reply;
      const run = db.updateChatRuntimeRun(runId, {
        status: "completed",
        resultJson: result.result ? JSON.stringify(result.result) : undefined,
        updatedAt: endedAt,
        endedAt,
        ...(result.result?.action
          ? {
              action: result.result.action
            }
          : {})
      });
      if (!run) {
        return null;
      }
      if (replyMessage) {
        if (!hasEventKind(runId, "assistant_delta")) {
          for (const chunk of splitAssistantDeltas(replyMessage)) {
            appendEvent(db, runId, "assistant_delta", {
              message: chunk,
              payload: {
                type: "assistant_delta",
                text: chunk
              }
            });
          }
        }
        appendEvent(db, runId, "assistant_message", {
          message: replyMessage,
          payload: {
            type: "assistant_message",
            text: replyMessage
          }
        });
      }
      appendEvent(db, runId, "end", {
        payload: {
          type: "lifecycle",
          phase: "run_completed"
        }
      });
      return run;
    },
    failRun(runId: string, message: string) {
      const endedAt = nowIso();
      const run = db.updateChatRuntimeRun(runId, {
        status: "failed",
        error: message,
        updatedAt: endedAt,
        endedAt
      });
      if (!run) {
        return null;
      }
      appendEvent(db, runId, "error", {
        message,
        payload: {
          type: "error",
          text: message
        }
      });
      return run;
    },
    appendEvent(
      runId: string,
      kind: ChatRuntimeEventRecord["kind"],
      input?: {
        message?: string;
        payload?: ChatRuntimeEventPayload;
      }
    ) {
      appendEvent(db, runId, kind, input);
    },
    getRun(runId: string) {
      return db.getChatRuntimeRun(runId);
    },
    listRuns() {
      return db.listChatRuntimeRuns();
    },
    listEventsForRun(runId: string) {
      return db.listChatRuntimeEventsForRun(runId).map((event) => parseStoredEvent(event));
    },
    getRunSummary(runId: string): ChatRuntimeRunSummary | null {
      const run = db.getChatRuntimeRun(runId);
      if (!run) {
        return null;
      }

      return {
        runId: run.id,
        status: run.status,
        lifecycle: {
          startedAt: run.startedAt,
          endedAt: run.endedAt,
          error: run.error
        },
        result: parseStoredResult(run.resultJson),
        events: db.listChatRuntimeEventsForRun(runId).map((event) => parseStoredEvent(event))
      };
    }
  };
}
