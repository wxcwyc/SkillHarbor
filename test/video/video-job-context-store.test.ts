import { beforeEach, describe, expect, test } from "vitest";
import {
  __resetVideoJobContextStoreForTests,
  getVideoJobContext,
  saveVideoJobContext,
} from "../../src/video/context/store";

beforeEach(() => __resetVideoJobContextStoreForTests());

describe("video job context store", () => {
  test("persists user confirmation context by job", () => {
    saveVideoJobContext({
      jobId: "job-1",
      entityLabel: "Kingdom Come: Deliverance",
      backgroundText: "中世纪 RPG 实机探索视频",
      trustedText: "用户说明这是无解说的氛围展示",
      trustedUrls: ["https://example.com/official"],
    });
    expect(getVideoJobContext("job-1")).toMatchObject({
      entityLabel: "Kingdom Come: Deliverance",
      backgroundText: "中世纪 RPG 实机探索视频",
      trustedUrls: ["https://example.com/official"],
    });
    expect(getVideoJobContext("job-2")).toBeNull();
  });
});
