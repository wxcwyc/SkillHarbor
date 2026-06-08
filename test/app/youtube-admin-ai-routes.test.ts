import { afterEach, describe, expect, test, vi } from "vitest";

const { buildYoutubeAdminAiStatusMock, probeYoutubeAdminAiCapabilityMock } = vi.hoisted(() => ({
  buildYoutubeAdminAiStatusMock: vi.fn(),
  probeYoutubeAdminAiCapabilityMock: vi.fn()
}));

vi.mock("../../src/youtube/admin-ai-status", () => ({
  buildYoutubeAdminAiStatus: buildYoutubeAdminAiStatusMock,
  probeYoutubeAdminAiCapability: probeYoutubeAdminAiCapabilityMock
}));

afterEach(() => {
  buildYoutubeAdminAiStatusMock.mockReset();
  probeYoutubeAdminAiCapabilityMock.mockReset();
});

describe("youtube admin ai routes", () => {
  test("status route returns current youtube ai status", async () => {
    buildYoutubeAdminAiStatusMock.mockResolvedValueOnce({
      preferredBackend: "openai",
      summaryMessage: "当前 YouTube AI 会复用项目里的 OpenAI 连接。",
      backendOrder: ["vllm", "ollama", "openai"],
      backends: {},
      features: {
        summary: true,
        translation: true,
        highlights: true
      }
    });

    const { GET } = await import("../../app/api/youtube/admin-ai-status/route");
    const response = await GET();
    const payload = await response.json();

    expect(payload.preferredBackend).toBe("openai");
    expect(buildYoutubeAdminAiStatusMock).toHaveBeenCalledTimes(1);
  });

  test("test route returns probe result", async () => {
    probeYoutubeAdminAiCapabilityMock.mockResolvedValueOnce({
      status: {
        preferredBackend: "openai",
        summaryMessage: "ok",
        backendOrder: ["vllm", "ollama", "openai"],
        backends: {},
        features: {
          summary: true,
          translation: true,
          highlights: true
        }
      },
      probes: {
        summary: { ok: true, message: "摘要测试成功", backend: "openai", model: "gpt-5.4" },
        translation: { ok: false, message: "没有可用的翻译后端" },
        highlights: { ok: true, message: "高光测试成功", backend: "openai", model: "gpt-5.4" }
      }
    });

    const { POST } = await import("../../app/api/youtube/admin-ai-test/route");
    const response = await POST();
    const payload = await response.json();

    expect(payload.probes.summary.ok).toBe(true);
    expect(payload.probes.translation.ok).toBe(false);
    expect(probeYoutubeAdminAiCapabilityMock).toHaveBeenCalledTimes(1);
  });
});
