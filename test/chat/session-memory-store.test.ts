import { describe, expect, test } from "vitest";

import { createMemoryDatabase } from "../../src/db/client";
import { createSessionMemoryStore } from "../../src/chat/session-memory-store";

describe("session memory store", () => {
  test("stores and recalls recent session turns in chronological order", () => {
    const db = createMemoryDatabase();
    const store = createSessionMemoryStore(db);

    store.appendTurn({
      sessionId: "s1",
      role: "user",
      content: "first"
    });
    store.appendTurn({
      sessionId: "s1",
      role: "assistant",
      content: "second"
    });
    store.appendTurn({
      sessionId: "s2",
      role: "user",
      content: "other session"
    });

    const turns = store.listRecentTurns({
      sessionId: "s1",
      limit: 10
    });

    expect(turns.map((turn) => turn.content)).toEqual(["first", "second"]);
    expect(turns.every((turn) => turn.content !== "other session")).toBe(true);
  });

  test("builds a compact session summary when history exceeds recent window", () => {
    const db = createMemoryDatabase();
    const store = createSessionMemoryStore(db);

    for (let index = 0; index < 18; index += 1) {
      store.appendTurn({
        sessionId: "s3",
        role: index % 2 === 0 ? "user" : "assistant",
        content:
          index === 2
            ? "先解析这个仓库 https://github.com/acme/rocket"
            : index === 6
              ? "接着看这个链接 https://example.com/docs"
              : `turn-${index}`
      });
    }

    const summary = store.summarizeSession?.({
      sessionId: "s3",
      recentWindow: 10,
      scanLimit: 30
    });

    expect(summary).toBeTruthy();
    expect(summary).toContain("已压缩");
    expect(summary).toContain("github.com/acme/rocket");
  });
});
