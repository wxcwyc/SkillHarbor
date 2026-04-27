import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, test } from "vitest";

import { loadAssistantPreflightProfile } from "../../src/chat/preflight-profile";

const originalPreflightPath = process.env.SKILLHARBOR_PREFLIGHT_PATH;

afterEach(() => {
  if (originalPreflightPath === undefined) {
    delete process.env.SKILLHARBOR_PREFLIGHT_PATH;
  } else {
    process.env.SKILLHARBOR_PREFLIGHT_PATH = originalPreflightPath;
  }
});

describe("assistant preflight profile", () => {
  test("falls back to default profile when config file does not exist", () => {
    process.env.SKILLHARBOR_PREFLIGHT_PATH = "/tmp/not-found-preflight-profile.json";
    const profile = loadAssistantPreflightProfile();

    expect(profile.executionPattern.test("帮我抓取这个页面")).toBe(true);
    expect(profile.knownSiteSeedUrls.length).toBeGreaterThan(0);
  });

  test("loads preflight patterns and seed mappings from custom config path", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "preflight-profile-"));
    const profilePath = path.join(tempDir, "assistant-preflight.json");

    try {
      await writeFile(
        profilePath,
        JSON.stringify({
          highRiskEntityPattern: "secret",
          highRiskActionPattern: "purchase",
          conversationPattern: "讨论|解释",
          discussionFirstPattern: "讨论取舍",
          executionPattern: "执行|运行",
          explicitExecutionRequestPattern: "^执行",
          autoSourceSelectionPattern: "你来选",
          knownSiteSeedUrls: [
            {
              keywords: ["example-site"],
              url: "https://example.com"
            }
          ],
          defaultTopicSeedUrls: [
            {
              topic: "custom_topic",
              keywords: ["custom-topic"],
              url: "https://topic.example.com"
            }
          ]
        }),
        "utf8"
      );

      process.env.SKILLHARBOR_PREFLIGHT_PATH = profilePath;
      const profile = loadAssistantPreflightProfile();

      expect(profile.executionPattern.test("请执行这项任务")).toBe(true);
      expect(profile.autoSourceSelectionPattern.test("你来选一个公开站点")).toBe(true);
      expect(profile.knownSiteSeedUrls[0]?.url).toBe("https://example.com");
      expect(profile.defaultTopicSeedUrls[0]?.topic).toBe("custom_topic");
    } finally {
      await rm(tempDir, {
        recursive: true,
        force: true
      });
    }
  });
});
