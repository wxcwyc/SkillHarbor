import { describe, expect, test, vi } from "vitest";

import {
  buildSteamAppDetailsUrl,
  fetchSteamEvidenceSource,
  parseSteamAppId,
} from "../../src/video/evidence/steam-source";

describe("Steam evidence source", () => {
  test("parses an AppID or a Steam store URL without accepting lookalike hosts", () => {
    expect(parseSteamAppId("1812450")).toBe("1812450");
    expect(parseSteamAppId("https://store.steampowered.com/app/1812450/Bellwright/")).toBe("1812450");
    expect(parseSteamAppId("https://store.steampowered.com/app/620/?l=schinese")).toBe("620");
    expect(parseSteamAppId("https://store.steampowered.com.evil.example/app/620/")).toBeNull();
    expect(parseSteamAppId("https://store.steampowered.com/bundle/620/")).toBeNull();
    expect(parseSteamAppId("not-an-app")).toBeNull();
  });

  test("builds the Chinese Steam appdetails request URL", () => {
    expect(buildSteamAppDetailsUrl("1812450")).toBe(
      "https://store.steampowered.com/api/appdetails?appids=1812450&cc=cn&l=schinese",
    );
    expect(() => buildSteamAppDetailsUrl("invalid")).toThrow("Steam AppID 无效");
  });

  test("normalizes and bounds structured Steam fields", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({
        "1812450": {
          success: true,
          data: {
            name: ` Bellwright ${"x".repeat(200)} `,
            short_description: `<p>中世纪<span>城镇</span>经营</p>${"短".repeat(1_200)}`,
            about_the_game: `<h2>关于游戏</h2><p>${"探索与战斗 ".repeat(1_200)}</p>`,
            genres: Array.from({ length: 30 }, (_, index) => ({ description: `类型 ${index} ${"类".repeat(130)}` })),
            categories: Array.from({ length: 30 }, (_, index) => ({ description: `功能 ${index}` })),
            developers: Array.from({ length: 15 }, (_, index) => `开发商 ${index}`),
            publishers: Array.from({ length: 15 }, (_, index) => `发行商 ${index}`),
            release_date: { coming_soon: true, date: `待定 ${"日".repeat(200)}` },
          },
        },
      }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const result = await fetchSteamEvidenceSource(
      "https://store.steampowered.com/app/1812450/_/",
      { fetchImpl },
    );

    expect(fetchImpl).toHaveBeenCalledWith(
      "https://store.steampowered.com/api/appdetails?appids=1812450&cc=cn&l=schinese",
      expect.objectContaining({ headers: expect.objectContaining({ Accept: "application/json" }) }),
    );
    expect(result).toMatchObject({
      adapter: "steam",
      appId: "1812450",
      sourceUrl: "https://store.steampowered.com/app/1812450/",
      finalUrl: "https://store.steampowered.com/app/1812450/",
      title: expect.stringContaining("Bellwright"),
      structuredSource: {
        releaseState: { comingSoon: true },
      },
    });
    expect(result.structuredSource.name.length).toBeLessThanOrEqual(160);
    expect(result.structuredSource.shortDescription).not.toMatch(/[<>]/);
    expect(result.structuredSource.shortDescription.length).toBeLessThanOrEqual(1_000);
    expect(result.structuredSource.aboutTheGame.length).toBeLessThanOrEqual(6_000);
    expect(result.structuredSource.genres).toHaveLength(20);
    expect(result.structuredSource.genres.every((item) => item.length <= 120)).toBe(true);
    expect(result.structuredSource.categories).toHaveLength(20);
    expect(result.structuredSource.developers).toHaveLength(10);
    expect(result.structuredSource.publishers).toHaveLength(10);
    expect(result.structuredSource.releaseState.date?.length).toBeLessThanOrEqual(120);
    expect(result.rawText).toContain('"short_description"');
  });

  test("returns clear failures for invalid input, HTTP errors, and unavailable apps", async () => {
    await expect(fetchSteamEvidenceSource("invalid", { fetchImpl: vi.fn() })).rejects.toThrow(
      "Steam AppID 无效",
    );

    await expect(fetchSteamEvidenceSource("620", {
      fetchImpl: vi.fn(async () => new Response("maintenance", { status: 503 })),
    })).rejects.toThrow("Steam 资料请求失败（HTTP 503）");

    await expect(fetchSteamEvidenceSource("620", {
      fetchImpl: vi.fn(async () => new Response(JSON.stringify({ "620": { success: false } }))),
    })).rejects.toThrow("Steam 应用资料不可用");
  });
});
