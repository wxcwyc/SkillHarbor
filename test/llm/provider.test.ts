import { afterEach, describe, expect, test, vi } from "vitest";

import { createMemoryDatabase } from "../../src/db/client";
import {
  generateChineseItemDetail,
  generateChineseSummary,
  requestProviderStructuredJson,
  requestChineseSummary
} from "../../src/llm/provider";
import { makeStoredConnection, saveConnection } from "../../src/llm/auth/store";

const originalFetch = global.fetch;

describe("llm provider", () => {
  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  test("falls back to local summary when no connection is available", async () => {
    const result = await generateChineseSummary({
      title: "Codex Skill Collection",
      source: "github",
      description: "Useful codex workflow skills"
    }, {
      connection: {
        provider: "openai",
        authType: "api-key",
        state: "missing",
        model: "gpt-5.4",
        baseUrl: "https://example.com/v1/chat/completions",
        headers: {}
      }
    });

    expect(result.summary).toContain("Codex Skill Collection");
    expect(result.recommendationReason).toBeTruthy();
  });

  test("uses codex oauth connection against chatgpt codex responses", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () =>
        [
          'data: {"type":"response.output_text.delta","delta":"{\\"summary\\":\\"这是一个更贴近中文用户意图的总结。\\",\\"useCases\\":[\\"查找技能\\",\\"评估工作流\\"],\\"recommendationReason\\":\\"结果和 codex skill 查询高度相关。\\"}"}',
          "",
          "data: [DONE]",
          ""
        ].join("\n")
    }) as typeof fetch;

    const result = await generateChineseSummary({
      title: "Codex Skill Collection",
      source: "github",
      description: "Useful codex workflow skills"
    }, {
      connection: {
        provider: "openai",
        authType: "codex-oauth",
        state: "connected",
        model: "gpt-5.4",
        baseUrl: "https://chatgpt.com/backend-api/codex/responses",
        headers: {
          Authorization: "Bearer device-token",
          "chatgpt-account-id": "acct_123"
        }
      }
    });

    expect(result.summary).toContain("中文用户意图");
    expect(result.useCases).toContain("查找技能");
  });

  test("rejects codex-session as a model connection for provider requests", async () => {
    const result = await requestChineseSummary(
      {
        title: "Codex Skill Collection",
        source: "github",
        description: "Useful codex workflow skills"
      },
      {
        connection: {
          provider: "openai",
          authType: "codex-session",
          state: "connected",
          model: "gpt-5.4",
          baseUrl: "https://chatgpt.com/backend-api/codex/responses",
          headers: {
            Authorization: "Bearer session-token",
            "chatgpt-account-id": "acct_456"
          }
        }
      }
    );

    expect(result.ok).toBe(false);
    expect(result.authType).toBe("codex-session");
    expect(result.connectionState).toBe("missing");
    expect(result.error).toContain("not supported");
  });

  test("returns a typed auth failure when oauth connection is expired", async () => {
    const result = await requestChineseSummary(
      {
        title: "Codex Skill Collection",
        source: "github",
        description: "Useful codex workflow skills"
      },
      {
        connection: {
          provider: "openai",
          authType: "codex-oauth",
          state: "expired",
          model: "gpt-5.4",
          baseUrl: "https://chatgpt.com/backend-api/codex/responses",
          headers: {
              Authorization: "Bearer expired-token",
            "chatgpt-account-id": "acct_456"
          }
        }
      }
    );

    expect(result.ok).toBe(false);
    expect(result.connectionState).toBe("expired");
    expect(result.authType).toBe("codex-oauth");
    expect(result.error).toContain("expired");
  });

  test("auto-refreshes an expired codex-oauth connection from db before requesting provider output", async () => {
    const db = createMemoryDatabase();
    const refreshedToken = [
      "header",
      Buffer.from(
        JSON.stringify({
          "https://api.openai.com/auth": {
            chatgpt_account_id: "acct_refreshed"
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
            'data: {"type":"response.output_text.delta","delta":"{\\"summary\\":\\"刷新后成功生成总结。\\",\\"useCases\\":[\\"自动续期\\"],\\"recommendationReason\\":\\"刷新后的 token 可继续请求。\\"}"}',
            "",
            "data: [DONE]",
            ""
          ].join("\n")
      }) as typeof fetch;

    const result = await requestChineseSummary(
      {
        title: "Codex Skill Collection",
        source: "github",
        description: "Useful codex workflow skills"
      },
      {
        db
      }
    );

    expect(result.ok).toBe(true);
    expect(result.authType).toBe("codex-oauth");
    expect(result.connectionState).toBe("connected");
    expect(result.summary?.summary).toContain("刷新后成功");
    expect(global.fetch).toHaveBeenNthCalledWith(
      1,
      "https://auth.openai.com/oauth/token",
      expect.any(Object)
    );
  });

  test("force-refreshes codex oauth after a 401 expired-token response and retries once", async () => {
    const db = createMemoryDatabase();
    const refreshedToken = [
      "header",
      Buffer.from(
        JSON.stringify({
          "https://api.openai.com/auth": {
            chatgpt_account_id: "acct_retry"
          }
        })
      ).toString("base64url"),
      "sig"
    ].join(".");

    saveConnection(
      db,
      makeStoredConnection({
        authType: "codex-oauth",
        accountLabel: "acct_retry",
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
            'data: {"type":"response.output_text.delta","delta":"{\\"summary\\":\\"401 后自动续期成功。\\",\\"useCases\\":[\\"重试\\"],\\"recommendationReason\\":\\"服务端先判过期，但 refresh 后恢复正常。\\"}"}',
            "",
            "data: [DONE]",
            ""
          ].join("\n")
      }) as typeof fetch;

    const result = await requestChineseSummary(
      {
        title: "Codex Skill Collection",
        source: "github",
        description: "Useful codex workflow skills"
      },
      {
        db
      }
    );

    expect(result.ok).toBe(true);
    expect(result.summary?.summary).toContain("401 后自动续期成功");
    expect(global.fetch).toHaveBeenNthCalledWith(
      2,
      "https://auth.openai.com/oauth/token",
      expect.any(Object)
    );
    expect(global.fetch).toHaveBeenNthCalledWith(
      3,
      "https://chatgpt.com/backend-api/codex/responses",
      expect.any(Object)
    );
  });

  test("uses connected llm for item detail extraction", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () =>
        [
          'data: {"type":"response.output_text.delta","delta":"{\\"valueProposition\\":\\"它能让你更快搭出可协作的多代理工作流。\\",\\"projectIdeas\\":[\\"做一个团队内部的 agent orchestration 平台\\"],\\"reasonsToWatch\\":[\\"能直接试装\\",\\"更容易做原型\\",\\"减少前期验证成本\\"],\\"bestFor\\":[\\"需要编排多个 agent 的工程团队\\"],\\"quickStart\\":[\\"pnpm install\\",\\"pnpm dev\\"]}"}',
          "",
          "data: [DONE]",
          ""
        ].join("\n")
    }) as typeof fetch;

    const result = await generateChineseItemDetail(
      {
        title: "agency-agents",
        source: "github",
        description: "Agent orchestration toolkit",
        quickStartCandidates: ["pnpm install"]
      },
      {
        connection: {
          provider: "openai",
          authType: "codex-oauth",
          state: "connected",
          model: "gpt-5.4",
          baseUrl: "https://chatgpt.com/backend-api/codex/responses",
          headers: {
            Authorization: "Bearer oauth-token",
            "chatgpt-account-id": "acct_123"
          }
        }
      }
    );

    expect(result.valueProposition).toContain("多代理工作流");
    expect(result.projectIdeas[0]).toContain("agent orchestration");
    expect(result.reasonsToWatch[0]).toContain("能直接试装");
    expect(result.quickStart).toContain("pnpm dev");
  });

  test("parses structured json from codex oauth fenced output", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () =>
        [
          'data: {"type":"response.output_text.delta","delta":"```json\\n{\\"segments\\":[{\\"index\\":\\"0\\",\\"text\\":\\"你好\\uFF0C世界\\"}]}\\n```"}',
          "",
          "data: [DONE]",
          ""
        ].join("\n")
    }) as typeof fetch;

    const result = await requestProviderStructuredJson<{ segments: Array<{ index: string; text: string }> }>(
      {
        videoId: "demo123",
        segments: [{ index: 0, text: "hello world" }]
      },
      {
        systemPrompt: "Return JSON only.",
        usageSource: "llm.youtube_translation",
        connection: {
          provider: "openai",
          authType: "codex-oauth",
          state: "connected",
          model: "gpt-5.4",
          baseUrl: "https://chatgpt.com/backend-api/codex/responses",
          headers: {
            Authorization: "Bearer oauth-token",
            "chatgpt-account-id": "acct_123"
          }
        }
      }
    );

    expect(result.ok).toBe(true);
    expect(result.data?.segments).toEqual([{ index: "0", text: "你好，世界" }]);
    expect(result.rawContent).toContain("```json");
  });

  test("preserves raw provider content when structured json parsing fails", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ output_text: "not valid json" })
    }) as typeof fetch;

    const result = await requestProviderStructuredJson<{ summary: string }>(
      { topic: "demo" },
      {
        systemPrompt: "Return JSON only.",
        usageSource: "llm.video_campaign_narration",
        connection: {
          provider: "openai",
          authType: "api-key",
          state: "connected",
          model: "gpt-5.4",
          baseUrl: "https://api.openai.com/v1/responses",
          headers: { Authorization: "Bearer test-key", "Content-Type": "application/json" }
        }
      }
    );

    expect(result).toMatchObject({
      ok: false,
      rawContent: "not valid json",
    });
    expect(result.error).toMatch(/json/i);
  });

  test("includes image inputs in OpenAI Responses API requests", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ output_text: "{\"summary\":\"frame\"}" })
    }) as typeof fetch;

    await requestProviderStructuredJson<{ summary: string }>(
      { timestamps: [1000] },
      {
        systemPrompt: "Describe the frame as JSON.",
        usageSource: "llm.video_visual_analysis",
        imageUrls: ["data:image/jpeg;base64,ZmFrZQ=="],
        connection: {
          provider: "openai",
          authType: "api-key",
          state: "connected",
          model: "gpt-5.4",
          baseUrl: "https://api.openai.com/v1/responses",
          headers: { Authorization: "Bearer test-key", "Content-Type": "application/json" }
        }
      }
    );

    const request = vi.mocked(global.fetch).mock.calls[0]?.[1];
    const body = JSON.parse(String(request?.body));
    expect(body.input[1].content).toEqual([
      { type: "input_text", text: JSON.stringify({ timestamps: [1000] }) },
      { type: "input_image", image_url: "data:image/jpeg;base64,ZmFrZQ==", detail: "low" }
    ]);
  });

  test("supports openai responses api payloads for api key style item detail extraction", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        output_text: JSON.stringify({
          valueProposition: "它能帮助团队更快搭建多代理系统。",
          projectIdeas: ["做一个多代理自动化后台"],
          reasonsToWatch: ["能快速做后台原型", "工程化信号明确", "适合验证方向"],
          bestFor: ["正在做 agent orchestration 的团队"],
          quickStart: ["pnpm install"]
        })
      })
    }) as typeof fetch;

    const result = await generateChineseItemDetail(
      {
        title: "agency-agents",
        source: "github",
        description: "Agent orchestration toolkit",
        quickStartCandidates: ["pnpm install"]
      },
      {
        connection: {
          provider: "openai",
          authType: "api-key",
          state: "connected",
          model: "gpt-5.4",
          baseUrl: "https://api.openai.com/v1/responses",
          headers: {
            Authorization: "Bearer session-token"
          }
        }
      }
    );

    expect(result.valueProposition).toContain("多代理系统");
    expect(result.projectIdeas[0]).toContain("自动化后台");
  });
});
