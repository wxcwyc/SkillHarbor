import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { afterEach, describe, expect, test } from "vitest";

import { createMemoryDatabase, createSqliteDatabase } from "../../src/db/client";
import { createChatRuntimeRunStore } from "../../src/chat/runtime/run-store";

const tempDirs: string[] = [];

function makeTempDbPath() {
  const dir = mkdtempSync(join(tmpdir(), "skillharbor-runtime-"));
  tempDirs.push(dir);
  return join(dir, "skillharbor.sqlite");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("chat runtime run store", () => {
  test("persists a completed execution run with start and end lifecycle events", () => {
    const dbPath = makeTempDbPath();
    const firstDb = createSqliteDatabase(dbPath);
    const firstStore = createChatRuntimeRunStore(firstDb);

    const run = firstStore.createRun({
      sessionId: "session-1",
      turn: {
        mode: "action",
        action: "browser_extract",
        requiresConfirmation: false
      }
    });

    expect(run).not.toBeNull();
    if (!run) {
      throw new Error("Expected a runtime run for action turns");
    }
    expect(run.status).toBe("queued");

    firstStore.startRun(run.id);
    firstStore.completeRun(run.id, {
      reply: "done"
    });

    const secondDb = createSqliteDatabase(dbPath);
    const secondStore = createChatRuntimeRunStore(secondDb);
    const storedRun = secondStore.getRun(run.id);
    const events = secondStore.listEventsForRun(run.id);

    expect(storedRun?.status).toBe("completed");
    expect(storedRun?.sessionId).toBe("session-1");
    expect(events.map((event) => event.kind)).toEqual([
      "start",
      "assistant_delta",
      "assistant_message",
      "end"
    ]);
    expect(events[1]?.payload).toEqual({
      type: "assistant_delta",
      text: "done"
    });
    expect(events[2]?.payload).toEqual({
      type: "assistant_message",
      text: "done"
    });
  });

  test("records an error lifecycle event when a run fails", () => {
    const db = createMemoryDatabase();
    const store = createChatRuntimeRunStore(db);

    const run = store.createRun({
      sessionId: "session-2",
      turn: {
        mode: "action",
        action: "send_mail",
        requiresConfirmation: true
      }
    });

    if (!run) {
      throw new Error("Expected a runtime run for action turns");
    }

    store.startRun(run.id);
    store.failRun(run.id, "mail adapter unavailable");

    const storedRun = store.getRun(run.id);
    const events = store.listEventsForRun(run.id);

    expect(storedRun?.status).toBe("failed");
    expect(storedRun?.error).toBe("mail adapter unavailable");
    expect(events.map((event) => event.kind)).toEqual(["start", "error"]);
    expect(events[1]?.message).toBe("mail adapter unavailable");
  });

  test("skips runtime run creation for proposal-only turns", () => {
    const db = createMemoryDatabase();
    const store = createChatRuntimeRunStore(db);

    const run = store.createRun({
      sessionId: "session-3",
      turn: {
        mode: "chat",
        requiresConfirmation: false
      }
    });

    expect(run).toBeNull();
    expect(store.listRuns()).toHaveLength(0);
  });
});
