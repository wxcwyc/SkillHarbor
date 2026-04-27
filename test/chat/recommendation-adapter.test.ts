import { describe, expect, test, vi } from "vitest";

import {
  createBrowserRecommendationAdapter,
  executeRecommendationOption
} from "../../src/chat/adapters/recommendation-adapter";

describe("recommendation adapter", () => {
  test("executes a recommendation option through the adapter and returns a list artifact payload", async () => {
    const adapter = {
      execute: vi.fn(async (input: { domain: string; optionLabel: string }) => ({
        title: `${input.domain} 候选结果`,
        items: [
          {
            title: `${input.optionLabel} A`,
            source: "mock-source",
            href: "https://example.com/a",
            summary: "候选 A"
          }
        ]
      }))
    };

    const result = await executeRecommendationOption({
      adapter,
      domain: "food",
      optionLabel: "川菜快餐或小馆",
      optionRationale: "优先控制在100以内",
      userMessage: "按第一个方向继续"
    });

    expect(adapter.execute).toHaveBeenCalledWith({
      domain: "food",
      optionLabel: "川菜快餐或小馆",
      optionRationale: "优先控制在100以内",
      userMessage: "按第一个方向继续"
    });
    expect(result.title).toContain("food");
    expect(result.items).toHaveLength(1);
  });

  test("builds a browser-backed recommendation search and normalizes extracted links into list items", async () => {
    const extractPublicPage = vi.fn(async (url: string) => ({
      requestedUrl: url,
      finalUrl: url,
      title: "Bing Search",
      summary: "search summary",
      content: "search content",
      links: [
        {
          href: "https://example.com/food-a",
          text: "川菜快餐 A"
        },
        {
          href: "https://example.com/food-b",
          text: "川菜快餐 B"
        }
      ]
    }));

    const adapter = createBrowserRecommendationAdapter({
      extractPublicPage
    });

    const result = await adapter.execute({
      domain: "food",
      optionLabel: "川菜快餐或小馆",
      optionRationale: "优先控制在100以内",
      userMessage: "按第一个方向继续"
    });

    expect(extractPublicPage).toHaveBeenCalledTimes(1);
    expect(extractPublicPage.mock.calls[0]?.[0]).toContain("bing.com/search");
    expect(decodeURIComponent(extractPublicPage.mock.calls[0]?.[0] ?? "")).toContain("川菜快餐或小馆");
    expect(result.items).toHaveLength(2);
    expect(result.items[0]?.title).toBe("川菜快餐 A");
    expect(result.items[0]?.source).toBe("example.com");
  });

  test("uses domain-specific search hints for travel and shopping recommendations", async () => {
    const extractPublicPage = vi.fn(async (url: string) => ({
      requestedUrl: url,
      finalUrl: url,
      title: "Bing Search",
      summary: "search summary",
      content: "search content",
      links: []
    }));

    const adapter = createBrowserRecommendationAdapter({
      extractPublicPage
    });

    await adapter.execute({
      domain: "travel",
      optionLabel: "高铁直达优先",
      optionRationale: "优先兼顾稳定性和时间可控",
      userMessage: "按第一个方向继续"
    });

    await adapter.execute({
      domain: "shopping",
      optionLabel: "偏通勤实用型的双肩包",
      optionRationale: "优先控制在500以内",
      userMessage: "按第一个方向继续"
    });

    const firstUrl = decodeURIComponent(extractPublicPage.mock.calls[0]?.[0] ?? "");
    const secondUrl = decodeURIComponent(extractPublicPage.mock.calls[1]?.[0] ?? "");

    expect(firstUrl).toContain("路线");
    expect(firstUrl).toContain("交通");
    expect(secondUrl).toContain("商品");
    expect(secondUrl).toContain("购买");
  });

  test("includes preference signals in the browser-backed recommendation query", async () => {
    const extractPublicPage = vi.fn(async (url: string) => ({
      requestedUrl: url,
      finalUrl: url,
      title: "Bing Search",
      summary: "search summary",
      content: "search content",
      links: []
    }));

    const adapter = createBrowserRecommendationAdapter({
      extractPublicPage
    });

    await adapter.execute({
      domain: "travel",
      optionLabel: "高铁直达优先",
      optionRationale: "优先兼顾稳定性和时间可控",
      userMessage: "按第一个方向继续",
      preferenceSignals: ["上海", "杭州", "上午九点"]
    });

    const url = decodeURIComponent(extractPublicPage.mock.calls[0]?.[0] ?? "");
    expect(url).toContain("上海");
    expect(url).toContain("杭州");
    expect(url).toContain("上午九点");
  });

  test("prioritizes domain-relevant sources when normalizing shopping search results", async () => {
    const extractPublicPage = vi.fn(async (url: string) => ({
      requestedUrl: url,
      finalUrl: url,
      title: "Bing Search",
      summary: "search summary",
      content: "search content",
      links: [
        {
          href: "https://example.com/blog/backpack-review",
          text: "双肩包测评"
        },
        {
          href: "https://item.jd.com/10001.html",
          text: "京东双肩包"
        },
        {
          href: "https://www.tmall.com/product/20002.html",
          text: "天猫双肩包"
        }
      ]
    }));

    const adapter = createBrowserRecommendationAdapter({
      extractPublicPage
    });

    const result = await adapter.execute({
      domain: "shopping",
      optionLabel: "偏通勤实用型的双肩包",
      optionRationale: "优先控制在500以内",
      userMessage: "按第一个方向继续",
      preferenceSignals: ["双肩包", "500以内"]
    });

    expect(result.items[0]?.source).toBe("item.jd.com");
    expect(result.items[1]?.source).toBe("www.tmall.com");
  });

  test("uses domain profiles to shape query sources and result titles", async () => {
    const extractPublicPage = vi.fn(async (url: string) => ({
      requestedUrl: url,
      finalUrl: url,
      title: "Bing Search",
      summary: "search summary",
      content: "search content",
      links: []
    }));

    const adapter = createBrowserRecommendationAdapter({
      extractPublicPage
    });

    const foodResult = await adapter.execute({
      domain: "food",
      optionLabel: "川菜快餐或小馆",
      optionRationale: "优先控制在100以内",
      userMessage: "按第一个方向继续",
      preferenceSignals: ["上海", "川菜", "100以内"]
    });

    const travelResult = await adapter.execute({
      domain: "travel",
      optionLabel: "高铁直达优先",
      optionRationale: "优先兼顾稳定性和时间可控",
      userMessage: "按第一个方向继续",
      preferenceSignals: ["上海", "杭州", "上午九点"]
    });

    const shoppingResult = await adapter.execute({
      domain: "shopping",
      optionLabel: "偏通勤实用型的双肩包",
      optionRationale: "优先控制在500以内",
      userMessage: "按第一个方向继续",
      preferenceSignals: ["双肩包", "500以内"]
    });

    const foodUrl = decodeURIComponent(extractPublicPage.mock.calls[0]?.[0] ?? "");
    const travelUrl = decodeURIComponent(extractPublicPage.mock.calls[1]?.[0] ?? "");
    const shoppingUrl = decodeURIComponent(extractPublicPage.mock.calls[2]?.[0] ?? "");

    expect(foodUrl).toContain("site:dianping.com");
    expect(foodUrl).toContain("site:meituan.com");
    expect(travelUrl).toContain("site:12306.cn");
    expect(travelUrl).toContain("site:ctrip.com");
    expect(shoppingUrl).toContain("site:jd.com");
    expect(shoppingUrl).toContain("site:tmall.com");

    expect(foodResult.title).toBe("餐饮候选结果");
    expect(travelResult.title).toBe("出行候选结果");
    expect(shoppingResult.title).toBe("购物候选结果");
  });
});
