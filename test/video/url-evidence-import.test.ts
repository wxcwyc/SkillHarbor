import { describe, expect, test, vi } from "vitest";

import { createUrlEvidenceImporter, UrlEvidenceImportError } from "../../src/video/evidence/url-import";

const connection = {
  provider: "openai",
  state: "connected" as const,
  authType: "api-key" as const,
  baseUrl: "https://api.openai.com/v1/chat/completions",
  model: "gpt-5.4",
  headers: { Authorization: "Bearer test-key" },
};

const distilled = {
  entityName: "Bellwright",
  sourceType: "Steam 官方商店资料",
  summary: "这是一款以中世纪聚落建设、探索和战斗为核心的角色扮演游戏。",
  sourceFacts: ["支持聚落建设与资源管理。", "包含方向性战斗和军队指挥。"],
  mechanisms: ["探索、采集、建造与战斗共同构成主要玩法循环。"],
  sellingPoints: ["从营地发展为反抗势力，兼顾经营与战斗。"],
  tags: ["中世纪", "开放世界", "聚落建设"],
  risks: ["商店资料描述的是完整游戏能力，不代表当前视频展示了这些玩法。"],
  uncertainties: ["当前素材中的具体任务和地点仍需结合视频画面确认。"],
};

function requestResult(data: unknown = distilled) {
  return vi.fn(async () => ({
    ok: true,
    connectionState: "connected" as const,
    data,
    model: "gpt-5.4",
  }));
}

describe("URL evidence import", () => {
  test("routes Steam URLs through the structured Steam adapter and renders Chinese evidence", async () => {
    const fetchSteamSource = vi.fn(async () => ({
      adapter: "steam" as const,
      appId: "1812450",
      sourceUrl: "https://store.steampowered.com/app/1812450/",
      finalUrl: "https://store.steampowered.com/app/1812450/",
      title: "Bellwright",
      rawText: "{\"name\":\"Bellwright\",\"genres\":[\"角色扮演\"]}",
      structuredSource: {
        name: "Bellwright",
        shortDescription: "中世纪聚落建设与战斗游戏",
        aboutTheGame: "建立聚落并领导军队。",
        genres: ["角色扮演"],
        categories: ["单人"],
        developers: ["Donkey Crew"],
        publishers: ["Snail Games USA"],
        releaseState: { comingSoon: false, date: "2024 年 4 月 23 日" },
      },
    }));
    const extractPage = vi.fn();
    const requestStructuredJson = requestResult();
    const importer = createUrlEvidenceImporter({
      fetchSteamSource,
      extractPage,
      resolveConnection: () => connection,
      requestStructuredJson,
    });

    const result = await importer("https://store.steampowered.com/app/1812450/_/");

    expect(fetchSteamSource).toHaveBeenCalledWith("https://store.steampowered.com/app/1812450/_/");
    expect(extractPage).not.toHaveBeenCalled();
    expect(requestStructuredJson).toHaveBeenCalledWith(
      expect.objectContaining({
        adapter: "steam",
        source: expect.objectContaining({ name: "Bellwright" }),
      }),
      expect.objectContaining({
        connection,
        usageSource: "llm.video_url_evidence_distillation",
      }),
    );
    expect(result).toMatchObject({
      adapter: "steam",
      sourceUrl: "https://store.steampowered.com/app/1812450/",
      finalUrl: "https://store.steampowered.com/app/1812450/",
      sourceTitle: "Bellwright",
      entityName: "Bellwright",
      rawText: expect.stringContaining("Bellwright"),
      model: "gpt-5.4",
    });
    expect(result.text).toContain("资料摘要\n这是一款以中世纪聚落建设");
    expect(result.text).toContain("来源事实\n- 支持聚落建设与资源管理。");
    expect(result.text).toContain("核心机制/特点");
    expect(result.text).toContain("可用卖点");
    expect(result.text).toContain("主题标签\n- 中世纪");
    expect(result.text).toContain("风险与不确定项");
    expect(result.text).not.toContain("System Requirements");
  });

  test("uses the generic browser adapter for non-Steam URLs", async () => {
    const extractPage = vi.fn(async () => ({
      requestedUrl: "https://example.com/product",
      finalUrl: "https://example.com/product",
      title: "产品官方页",
      summary: "",
      content: "产品具有三档模式，并支持离线运行。",
      links: [],
    }));
    const requestStructuredJson = requestResult({
      ...distilled,
      entityName: "示例产品",
      sourceType: "产品官方页面",
    });
    const importer = createUrlEvidenceImporter({
      fetchSteamSource: vi.fn(),
      extractPage,
      resolveConnection: () => connection,
      requestStructuredJson,
    });

    const result = await importer("https://example.com/product");

    expect(extractPage).toHaveBeenCalledWith("https://example.com/product");
    expect(result).toMatchObject({
      adapter: "generic",
      sourceUrl: "https://example.com/product",
      finalUrl: "https://example.com/product",
      sourceTitle: "产品官方页",
      entityName: "示例产品",
      rawText: "产品具有三档模式，并支持离线运行。",
    });
  });

  test("rejects cross-host redirects before sending content to the LLM", async () => {
    const requestStructuredJson = requestResult();
    const importer = createUrlEvidenceImporter({
      fetchSteamSource: vi.fn(),
      extractPage: vi.fn(async () => ({
        requestedUrl: "https://example.com/product",
        finalUrl: "https://untrusted.example.net/capture",
        title: "跳转页面",
        summary: "",
        content: "不可使用的内容",
        links: [],
      })),
      resolveConnection: () => connection,
      requestStructuredJson,
    });

    await expect(importer("https://example.com/product")).rejects.toMatchObject({
      status: 400,
      message: "资料页面跳转到了其他域名，无法添加",
    });
    expect(requestStructuredJson).not.toHaveBeenCalled();
  });

  test.each([
    "http://example.com/product",
    "https://localhost/product",
    "https://127.0.0.1/admin",
    "https://10.0.0.8/internal",
    "https://192.168.1.4/internal",
  ])("rejects unsafe source URLs at the importer boundary: %s", async (url) => {
    const extractPage = vi.fn();
    const importer = createUrlEvidenceImporter({
      fetchSteamSource: vi.fn(),
      extractPage,
      resolveConnection: () => connection,
      requestStructuredJson: requestResult(),
    });

    await expect(importer(url)).rejects.toMatchObject({
      status: 400,
      message: "资料链接必须是公开 HTTPS 地址",
    });
    expect(extractPage).not.toHaveBeenCalled();
  });

  test("requires an available LLM instead of exposing raw page content", async () => {
    const importer = createUrlEvidenceImporter({
      fetchSteamSource: vi.fn(),
      extractPage: vi.fn(async () => ({
        requestedUrl: "https://example.com/product",
        finalUrl: "https://example.com/product",
        title: "产品页",
        summary: "",
        content: "raw storefront content",
        links: [],
      })),
      resolveConnection: () => null,
      requestStructuredJson: requestResult(),
    });

    await expect(importer("https://example.com/product")).rejects.toEqual(
      new UrlEvidenceImportError(503, "LLM 未配置，无法将网页资料整理为可确认的中文信息"),
    );
  });

  test("rejects failed or invalid LLM output without returning raw source text", async () => {
    const source = {
      requestedUrl: "https://example.com/product",
      finalUrl: "https://example.com/product",
      title: "产品页",
      summary: "",
      content: "raw storefront content",
      links: [],
    };
    const failedImporter = createUrlEvidenceImporter({
      fetchSteamSource: vi.fn(),
      extractPage: vi.fn(async () => source),
      resolveConnection: () => connection,
      requestStructuredJson: vi.fn(async () => ({
        ok: false,
        connectionState: "connected" as const,
        error: "upstream timeout",
      })),
    });
    const invalidImporter = createUrlEvidenceImporter({
      fetchSteamSource: vi.fn(),
      extractPage: vi.fn(async () => source),
      resolveConnection: () => connection,
      requestStructuredJson: requestResult({
        ...distilled,
        summary: "English-only summary",
        sourceFacts: ["English-only fact"],
      }),
    });

    await expect(failedImporter("https://example.com/product")).rejects.toMatchObject({
      status: 503,
      message: "网页资料整理失败，请检查模型连接后重试",
    });
    await expect(invalidImporter("https://example.com/product")).rejects.toMatchObject({
      status: 503,
      message: "模型未生成有效的中文资料，请重试",
    });
  });
});
