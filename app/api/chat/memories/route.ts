import { NextResponse } from "next/server";

import { getSharedAssistantMemoryStore } from "../../../../src/chat/assistant-memory-store";
import { getSharedSessionMemoryStore } from "../../../../src/chat/session-memory-store";

export const runtime = "nodejs";

function parseLimit(value: string | null, fallback: number, max = 200) {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return Math.max(1, Math.min(max, parsed));
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const sessionId = url.searchParams.get("sessionId")?.trim() || undefined;
  const query = url.searchParams.get("query")?.trim() || undefined;
  const sessionLimit = parseLimit(url.searchParams.get("sessionLimit"), 20, 400);
  const longTermLimit = parseLimit(url.searchParams.get("longTermLimit"), 12, 100);

  const sessionMemoryStore = getSharedSessionMemoryStore();
  const assistantMemoryStore = getSharedAssistantMemoryStore();

  const conversationHistory = sessionId
    ? sessionMemoryStore.listRecentTurns({
        sessionId,
        limit: sessionLimit
      })
    : [];
  const conversationSummary = sessionId
    ? sessionMemoryStore.summarizeSession?.({
        sessionId,
        recentWindow: Math.min(12, sessionLimit),
        scanLimit: Math.max(80, sessionLimit * 3)
      })
    : undefined;
  const longTermMemories = assistantMemoryStore.recall({
    limit: longTermLimit,
    query
  });

  return NextResponse.json({
    sessionId,
    conversationHistory,
    conversationSummary,
    longTermMemories
  });
}

type DeleteMemoryPayload =
  | {
      scope: "long_term";
      mode: "delete_keys";
      keys: string[];
    }
  | {
      scope: "long_term";
      mode: "clear_all";
    }
  | {
      scope: "session";
      mode: "clear_session";
      sessionId: string;
    };

function isDeleteKeysPayload(body: unknown): body is Extract<DeleteMemoryPayload, { mode: "delete_keys" }> {
  if (typeof body !== "object" || !body) {
    return false;
  }

  const payload = body as Record<string, unknown>;
  return (
    payload.scope === "long_term" &&
    payload.mode === "delete_keys" &&
    Array.isArray(payload.keys) &&
    payload.keys.every((value) => typeof value === "string")
  );
}

function isClearAllPayload(body: unknown): body is Extract<DeleteMemoryPayload, { mode: "clear_all" }> {
  if (typeof body !== "object" || !body) {
    return false;
  }

  const payload = body as Record<string, unknown>;
  return payload.scope === "long_term" && payload.mode === "clear_all";
}

function isClearSessionPayload(body: unknown): body is Extract<DeleteMemoryPayload, { mode: "clear_session" }> {
  if (typeof body !== "object" || !body) {
    return false;
  }

  const payload = body as Record<string, unknown>;
  return (
    payload.scope === "session" &&
    payload.mode === "clear_session" &&
    typeof payload.sessionId === "string" &&
    payload.sessionId.trim().length > 0
  );
}

export async function DELETE(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: "Invalid memory delete payload"
      },
      { status: 400 }
    );
  }

  if (isDeleteKeysPayload(payload)) {
    const normalizedKeys = Array.from(
      new Set(payload.keys.map((value) => value.trim()).filter((value) => value.length > 0))
    );
    const removed = getSharedAssistantMemoryStore().forgetByKeys?.(normalizedKeys) ?? 0;

    return NextResponse.json({
      scope: "long_term",
      mode: "delete_keys",
      removed
    });
  }

  if (isClearAllPayload(payload)) {
    const removed = getSharedAssistantMemoryStore().clearAll?.() ?? 0;

    return NextResponse.json({
      scope: "long_term",
      mode: "clear_all",
      removed
    });
  }

  if (isClearSessionPayload(payload)) {
    const removed = getSharedSessionMemoryStore().clearSession?.(payload.sessionId.trim()) ?? 0;

    return NextResponse.json({
      scope: "session",
      mode: "clear_session",
      sessionId: payload.sessionId.trim(),
      removed
    });
  }

  return NextResponse.json(
    {
      error: "Unsupported memory delete action"
    },
    { status: 400 }
  );
}
