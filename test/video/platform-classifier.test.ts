import { describe, expect, test } from "vitest";
import { classifyVideoUrl } from "../../src/video/platform-classifier";

describe("classifyVideoUrl", () => {
  test("classifies youtube watch and short URLs with platform ids", () => {
    expect(
      classifyVideoUrl(" https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s "),
    ).toEqual({
      source: "youtube",
      normalizedUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
      platformVideoId: "dQw4w9WgXcQ",
    });

    expect(classifyVideoUrl("https://youtu.be/dQw4w9WgXcQ?si=abc")).toEqual({
      source: "youtube",
      normalizedUrl: "https://youtu.be/dQw4w9WgXcQ?si=abc",
      platformVideoId: "dQw4w9WgXcQ",
    });
  });

  test("classifies first-wave social video platforms", () => {
    expect(classifyVideoUrl("https://www.bilibili.com/video/BV1xx411c7mD")).toMatchObject({
      source: "bilibili",
    });
    expect(classifyVideoUrl("https://b23.tv/abc123")).toMatchObject({
      source: "bilibili",
    });
    expect(classifyVideoUrl("https://www.tiktok.com/@creator/video/123")).toMatchObject({
      source: "tiktok",
    });
    expect(classifyVideoUrl("https://v.douyin.com/iabc123/")).toMatchObject({
      source: "douyin",
    });
    expect(classifyVideoUrl("https://www.xiaohongshu.com/explore/abc")).toMatchObject({
      source: "xiaohongshu",
    });
    expect(classifyVideoUrl("https://xhslink.com/a/abc")).toMatchObject({
      source: "xiaohongshu",
    });
  });

  test("returns unknown for unsupported or invalid URLs", () => {
    expect(classifyVideoUrl("https://example.com/watch/123")).toEqual({
      source: "unknown",
      normalizedUrl: "https://example.com/watch/123",
    });

    expect(classifyVideoUrl("not a url")).toEqual({
      source: "unknown",
      normalizedUrl: "not a url",
    });
  });

  test("classifies direct media URLs as playable direct sources", () => {
    expect(classifyVideoUrl("https://cdn.example.com/uploads/demo.mp4")).toEqual({
      source: "direct",
      normalizedUrl: "https://cdn.example.com/uploads/demo.mp4",
    });
    expect(classifyVideoUrl("https://cdn.example.com/uploads/demo.webm?token=abc")).toEqual({
      source: "direct",
      normalizedUrl: "https://cdn.example.com/uploads/demo.webm?token=abc",
    });
  });
});
