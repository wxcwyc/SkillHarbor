import { beforeEach, describe, expect, test } from "vitest";

import { clearSharedAssistantMemoryStoreForTests, getSharedAssistantMemoryStore } from "../../src/chat/assistant-memory-store";
import { clearSharedSessionMemoryStoreForTests, getSharedSessionMemoryStore } from "../../src/chat/session-memory-store";
import { clearSharedDatabaseForTests } from "../../src/db/shared";

describe("chat memories route", () => {
  beforeEach(() => {
    clearSharedAssistantMemoryStoreForTests();
    clearSharedSessionMemoryStoreForTests();
    clearSharedDatabaseForTests();
  });

  test("returns conversation history, summary, and long-term memories", async () => {
    const sessionId = `chat_session_mem_1_${Math.random().toString(36).slice(2, 8)}`;
    const sessionStore = getSharedSessionMemoryStore();
    const memoryStore = getSharedAssistantMemoryStore();

    sessionStore.appendTurn({
      sessionId,
      role: "user",
      content: "帮我解析这个仓库"
    });
    sessionStore.appendTurn({
      sessionId,
      role: "assistant",
      content: "已开始解析"
    });
    memoryStore.observeFromMessage("记住：我的常用仓库是 https://github.com/acme/rocket");

    const { GET } = await import("../../app/api/chat/memories/route");
    const response = await GET(
      new Request(`http://localhost/api/chat/memories?sessionId=${sessionId}&query=仓库`)
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.sessionId).toBe(sessionId);
    expect(payload.conversationHistory.length).toBeGreaterThanOrEqual(2);
    expect(payload.conversationHistory.some((entry: { content: string }) => entry.content.includes("帮我解析这个仓库"))).toBe(true);
    expect(payload.longTermMemories.some((entry: { content: string }) => entry.content.includes("常用仓库"))).toBe(true);
  });

  test("deletes selected long-term memories by keys", async () => {
    const memoryStore = getSharedAssistantMemoryStore();
    memoryStore.observeFromMessage("记住：我的常用仓库是 https://github.com/acme/rocket");
    memoryStore.observeFromMessage("记住：我的常用预算是 2000 元以内");
    const all = memoryStore.recall(20);
    const targetKey = all.find((entry) => entry.content.includes("常用仓库"))?.key;

    expect(targetKey).toBeTruthy();
    if (!targetKey) {
      throw new Error("target memory key not found");
    }

    const { DELETE, GET } = await import("../../app/api/chat/memories/route");
    const deleteResponse = await DELETE(
      new Request("http://localhost/api/chat/memories", {
        method: "DELETE",
        body: JSON.stringify({
          scope: "long_term",
          mode: "delete_keys",
          keys: [targetKey]
        })
      })
    );
    const deletePayload = await deleteResponse.json();

    expect(deleteResponse.status).toBe(200);
    expect(deletePayload.removed).toBeGreaterThan(0);

    const getResponse = await GET(new Request("http://localhost/api/chat/memories"));
    const getPayload = await getResponse.json();
    expect(getPayload.longTermMemories.some((entry: { content: string }) => entry.content.includes("常用仓库"))).toBe(false);
    expect(getPayload.longTermMemories.some((entry: { content: string }) => entry.content.includes("常用预算"))).toBe(true);
  });

  test("clears current session conversation history", async () => {
    const sessionId = `chat_session_mem_2_${Math.random().toString(36).slice(2, 8)}`;
    const sessionStore = getSharedSessionMemoryStore();
    sessionStore.appendTurn({
      sessionId,
      role: "user",
      content: "第一条"
    });
    sessionStore.appendTurn({
      sessionId,
      role: "assistant",
      content: "第二条"
    });

    const { DELETE, GET } = await import("../../app/api/chat/memories/route");
    const deleteResponse = await DELETE(
      new Request("http://localhost/api/chat/memories", {
        method: "DELETE",
        body: JSON.stringify({
          scope: "session",
          mode: "clear_session",
          sessionId
        })
      })
    );
    const deletePayload = await deleteResponse.json();
    expect(deleteResponse.status).toBe(200);
    expect(deletePayload.removed).toBe(2);

    const getResponse = await GET(
      new Request(`http://localhost/api/chat/memories?sessionId=${sessionId}`)
    );
    const getPayload = await getResponse.json();
    expect(getPayload.conversationHistory).toEqual([]);
  });
});
