import { afterEach, describe, expect, test, vi } from "vitest";

import { buildIntentAnalysisSystemPrompt, generateChatReply } from "../../src/chat/llm";
import { createMemoryDatabase } from "../../src/db/client";
import { makeStoredConnection, saveConnection } from "../../src/llm/auth/store";

const originalFetch = global.fetch;

describe("buildIntentAnalysisSystemPrompt", () => {
  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  test("injects decision-policy instructions without dropping hard runtime constraints", () => {
    const prompt = buildIntentAnalysisSystemPrompt({
      decisionPolicy: {
        id: "decision-policy",
        name: "decision-policy",
        description: "Guide routing choices",
        instructions: "Ask for missing required slots before execution."
      }
    });

    expect(prompt).toContain("You are the main routing agent for SkillHarbor.");
    expect(prompt).toContain("Decision policy skill: decision-policy");
    expect(prompt).toContain("Ask for missing required slots before execution.");
    expect(prompt).toContain('"agent": "chat|browser_extract|browser_crawl|report|skill_task"');
    expect(prompt).toContain("Return JSON only.");
  });

  test("auto-refreshes an expired codex-oauth connection before generating chat replies", async () => {
    const db = createMemoryDatabase();
    const refreshedToken = [
      "header",
      Buffer.from(
        JSON.stringify({
          "https://api.openai.com/auth": {
            chatgpt_account_id: "acct_chat_refresh"
          }
        })
      ).toString("base64url"),
      "sig"
    ].join(".");

    saveConnection(
      db,
      makeStoredConnection({
        authType: "codex-oauth",
        accountLabel: "browser-login",
        state: "connected",
        refreshToken: "refresh-token",
        expiresAt: "2020-01-01T00:00:00.000Z"
      })
    );

    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: refreshedToken,
          refresh_token: "new-refresh-token",
          expires_in: 3600
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          [
            'data: {"type":"response.output_text.delta","delta":"刷新后聊天已恢复。"}',
            "",
            "data: [DONE]",
            ""
          ].join("\n")
      }) as typeof fetch;

    const reply = await generateChatReply("你好", { db });

    expect(reply).toContain("刷新后聊天已恢复");
    expect(global.fetch).toHaveBeenNthCalledWith(
      1,
      "https://auth.openai.com/oauth/token",
      expect.any(Object)
    );
  });

  test("falls back locally when codex-session is passed as a chat model connection", async () => {
    const fetchMock = vi.fn();
    global.fetch = fetchMock as typeof fetch;

    const reply = await generateChatReply("你好", {
      connection: {
        provider: "openai",
        authType: "codex-session",
        state: "connected",
        model: "gpt-5.4",
        baseUrl: "https://chatgpt.com/backend-api/codex/responses",
        headers: {
          Authorization: "Bearer session-token",
          "chatgpt-account-id": "acct_session"
        }
      }
    });

    expect(reply).toContain("我已经收到你的目标");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("force-refreshes codex oauth after a 401 expired-token response for chat replies", async () => {
    const db = createMemoryDatabase();
    const refreshedToken = [
      "header",
      Buffer.from(
        JSON.stringify({
          "https://api.openai.com/auth": {
            chatgpt_account_id: "acct_chat_retry"
          }
        })
      ).toString("base64url"),
      "sig"
    ].join(".");

    saveConnection(
      db,
      makeStoredConnection({
        authType: "codex-oauth",
        accountLabel: "acct_chat_retry",
        state: "connected",
        accessToken: "stale-token",
        refreshToken: "refresh-token",
        expiresAt: "2099-01-01T00:00:00.000Z"
      })
    );

    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: async () =>
          JSON.stringify({
            error: {
              message: "Provided authentication token is expired. Please try signing in again."
            }
          })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: refreshedToken,
          refresh_token: "new-refresh-token",
          expires_in: 3600
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          [
            'data: {"type":"response.output_text.delta","delta":"401 后聊天也恢复了。"}',
            "",
            "data: [DONE]",
            ""
          ].join("\n")
      }) as typeof fetch;

    const reply = await generateChatReply("你好", { db });

    expect(reply).toContain("401 后聊天也恢复了");
    expect(global.fetch).toHaveBeenNthCalledWith(
      2,
      "https://auth.openai.com/oauth/token",
      expect.any(Object)
    );
  });

  test("emits assistant deltas while reading a codex responses stream", async () => {
    const chunks: string[] = [];
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"type":"response.output_text.delta","delta":"你好，"}\n\n')
        );
        controller.enqueue(
          encoder.encode('data: {"type":"response.output_text.delta","delta":"世界"}\n\n')
        );
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      }
    });

    global.fetch = vi.fn(async () =>
      new Response(stream, {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream"
        }
      })
    ) as typeof fetch;

    const reply = await generateChatReply("你好", {
      connection: {
        provider: "openai",
        authType: "codex-oauth",
        state: "connected",
        model: "gpt-5.4",
        baseUrl: "https://chatgpt.com/backend-api/codex/responses",
        headers: {
          Authorization: "Bearer token"
        }
      },
      onDelta(delta) {
        chunks.push(delta);
      }
    });

    expect(chunks).toEqual(["你好，", "世界"]);
    expect(reply).toBe("你好，世界");
  });
});
