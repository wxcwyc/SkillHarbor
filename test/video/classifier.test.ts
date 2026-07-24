import { describe, expect, test } from "vitest";

import { classifyVideoContent } from "../../src/video/classifier";

describe("classifyVideoContent", () => {
  test("classifies games from title and OCR", () => {
    const result = classifyVideoContent({
      title: "Valorant clutch montage",
      ocrText: ["headshot", "victory"],
    });

    expect(result.contentType).toBe("game");
    expect(result.selectedProfileId).toBe("content.game.default");
  });

  test("classifies seeding content from transcript", () => {
    const result = classifyVideoContent({
      transcriptText: "这个产品解决了通勤痛点，实测续航很好，适合新手入门。",
    });

    expect(result.contentType).toBe("seeding");
  });

  test("classifies short drama from reversal cues", () => {
    const result = classifyVideoContent({
      transcriptText: "她没想到真相竟然是这样，下一秒反转来了。",
    });

    expect(result.contentType).toBe("short_drama");
  });

  test("prefers direct gameplay evidence over one ambiguous supporting-context keyword", () => {
    const result = classifyVideoContent({
      visualText: [
        "第三人称游戏角色沿城堡石板路移动",
        "玩家角色经过 NPC 后走向灯塔",
      ].join("\n"),
      supportingContextText: "故事背景包含阴谋与真相。",
    });

    expect(result.contentType).toBe("game");
    expect(result.reasons).toEqual(
      expect.arrayContaining([expect.stringContaining("视频证据")]),
    );
  });

  test("does not classify an isolated narrative perspective term as gameplay", () => {
    const result = classifyVideoContent({
      transcriptText: "这篇小说采用第三人称叙事。",
    });

    expect(result.contentType).toBe("unknown");
  });

  test("does not let several supporting-context terms override direct video evidence", () => {
    const result = classifyVideoContent({
      visualText: "玩家角色进入新的区域。",
      supportingContextText: "背景资料涉及真相、误会、反转和打脸。",
    });

    expect(result.contentType).toBe("game");
  });

  test("does not let generic environment wording tie-break explicit gameplay evidence", () => {
    const result = classifyVideoContent({
      visualText: [
        "一名披着深色披风、穿盔甲的游戏角色沿木制坡道前进。",
        "角色在高处回廊观察周边环境。",
      ].join("\n"),
      supportingContextText: "官方资料介绍了游戏世界环境与探索玩法。",
    });

    expect(result.contentType).toBe("game");
    expect(result.reasons).toEqual(
      expect.arrayContaining(["视频证据命中关键词：游戏角色"]),
    );
  });

  test("keeps content type unknown when only supporting context contains category keywords", () => {
    const result = classifyVideoContent({
      visualText: "人物在室内向前移动。",
      supportingContextText: "官方资料介绍了游戏角色、NPC、环境与推荐玩法。",
    });

    expect(result.contentType).toBe("unknown");
    expect(result.reasons).toEqual([]);
  });

  test("does not classify from one generic cross-domain video term", () => {
    expect(classifyVideoContent({ visualText: "镜头展示周边环境。" }).contentType).toBe("unknown");
    expect(classifyVideoContent({ transcriptText: "下面进行操作。" }).contentType).toBe("unknown");
    expect(classifyVideoContent({ transcriptText: "这是今天的测试。" }).contentType).toBe("unknown");
  });

  test("does not turn several generic terms into false certainty", () => {
    const result = classifyVideoContent({
      transcriptText: "这里环境不错，适合推荐给新手，下面记录操作和测试过程。",
    });

    expect(result.contentType).toBe("unknown");
  });
});
