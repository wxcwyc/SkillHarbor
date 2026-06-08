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
});
