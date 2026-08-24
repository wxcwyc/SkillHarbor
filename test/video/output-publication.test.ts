import { describe, expect, test } from "vitest";

import {
  publicationLimits,
  validatePublicationPackage,
} from "../../src/video/output-plan/publication";

describe("output publication packaging", () => {
  test("uses explicit platform packaging limits", () => {
    expect(publicationLimits("xiaohongshu")).toMatchObject({
      titleMinChars: 12,
      titleMaxChars: 24,
      coverTextMaxChars: 12,
      tagMinCount: 5,
      tagMaxCount: 10,
    });
    expect(publicationLimits("youtube").titleMaxChars).toBeGreaterThan(24);
  });

  test("rejects duplicate tags and unsupported claims without changing the package", () => {
    const value = {
      platform: "小红书",
      operationGoal: "种草推荐",
      primaryTitle: "中世纪生存游戏值得关注的核心玩法",
      alternativeTitles: ["不只采集建造的中世纪生存体验", "从逃亡者到反抗力量的成长路线"],
      coverText: "不只砍树盖房",
      description: "介绍探索、聚落建设和反抗势力的发展，并声称已经击败最终首领。",
      tags: ["颂钟长鸣", "中世纪生存", "颂钟长鸣", "开放世界", "游戏推荐"],
      pinnedComment: "你更想看建设还是战斗？",
      missingInformation: [],
    };

    const result = validatePublicationPackage(value, {
      platform: "xiaohongshu",
      outputLanguage: "zh-CN",
      unsupportedClaims: ["已经击败最终首领"],
    });

    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(expect.objectContaining({ code: "DUPLICATED_TAG" }));
    expect(result.errors).toContainEqual(expect.objectContaining({ code: "UNSUPPORTED_CLAIM" }));
    expect(value.tags).toHaveLength(5);
  });

  test("accepts one coherent package within the configured boundaries", () => {
    const result = validatePublicationPackage({
      platform: "小红书",
      operationGoal: "种草推荐",
      primaryTitle: "不只砍树盖房的中世纪生存游戏",
      alternativeTitles: ["颂钟长鸣更值得关注的玩法循环", "探索建设与反抗如何放进同一世界"],
      coverText: "不只砍树盖房",
      description: "《颂钟长鸣》把探索、聚落建设和反抗势力的发展放进同一个开放世界。适合喜欢中世纪生存与经营成长的玩家收藏了解。",
      tags: ["颂钟长鸣", "中世纪生存", "开放世界", "城镇建设", "游戏推荐"],
      pinnedComment: "你更想先看建设还是带兵战斗？",
      missingInformation: [],
    }, {
      platform: "xiaohongshu",
      outputLanguage: "zh-CN",
      unsupportedClaims: [],
    });

    expect(result).toEqual({ ok: true, errors: [] });
  });

  test("rejects Chinese publication copy for an English output", () => {
    const result = validatePublicationPackage({
      platform: "YouTube",
      operationGoal: "Grow subscribers",
      primaryTitle: "颂钟长鸣值得关注的中世纪世界",
      alternativeTitles: ["这款生存游戏不只是采集建造", "从探索城镇到建立反抗力量"],
      coverText: "中世纪生存",
      description: "这段视频介绍《颂钟长鸣》的探索、建设和成长方向。",
      tags: ["颂钟长鸣", "中世纪生存", "开放世界", "游戏推荐", "城镇建设"],
      pinnedComment: "订阅查看更多实机内容。",
      missingInformation: [],
    }, {
      platform: "youtube",
      outputLanguage: "en-US",
      unsupportedClaims: [],
    });

    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(expect.objectContaining({ code: "OUTPUT_LANGUAGE_MISMATCH" }));
  });

  test("rejects English publication copy for a Chinese output", () => {
    const result = validatePublicationPackage({
      platform: "YouTube",
      operationGoal: "Grow subscribers",
      primaryTitle: "Why Bellwright Is More Than Survival Crafting",
      alternativeTitles: ["Explore a Living Medieval Rebellion", "Build Settlements and Lead the Resistance"],
      coverText: "More Than Survival",
      description: "See how exploration, settlement building, and rebellion fit into one medieval world.",
      tags: ["Bellwright", "Medieval Survival", "Open World", "Game Review", "Settlement Building"],
      pinnedComment: "Subscribe for more Bellwright gameplay.",
      missingInformation: [],
    }, {
      platform: "youtube",
      outputLanguage: "zh-CN",
      unsupportedClaims: [],
    });

    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(expect.objectContaining({ code: "OUTPUT_LANGUAGE_MISMATCH" }));
  });
});
