import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, test } from "vitest";

import { loadAssistantMemoryProfile } from "../../src/chat/memory-profile";

describe("assistant memory profile", () => {
  const originalEnvPath = process.env.SKILLHARBOR_MEMORY_PATH;

  afterEach(() => {
    process.env.SKILLHARBOR_MEMORY_PATH = originalEnvPath;
  });

  test("falls back to default profile when config file does not exist", () => {
    process.env.SKILLHARBOR_MEMORY_PATH = "/tmp/not-found-memory-profile.json";
    const profile = loadAssistantMemoryProfile();

    expect(profile.explicitRememberPattern.test("记住：我喜欢川菜")).toBe(true);
    expect(profile.clearMemoryPattern.test("清空记忆")).toBe(true);
    expect(profile.recallDefaultLimit).toBeGreaterThan(0);
  });

  test("loads memory profile from custom config path", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "memory-profile-"));
    const profilePath = path.join(tempDir, "assistant-memory.json");

    try {
      await writeFile(
        profilePath,
        JSON.stringify(
          {
            id: "custom-memory",
            explicitRememberPattern: "^stash\\s*[:：]?\\s*(.+)$",
            clearMemoryPattern: "^wipe-memory$",
            forgetPattern: "^drop\\s*[:：]?\\s*(.+)$",
            forgetAllPattern: "^everything$",
            namePattern: "^name\\s*[:：]?\\s*([a-z0-9_-]{2,40})$",
            preferredNamePattern: "^call-me\\s*[:：]?\\s*([a-z0-9_-]{2,40})$",
            recallDefaultLimit: 5,
            recallScanMultiplier: 3,
            recallMinScan: 12,
            forgetScanLimit: 50,
            explicitAllowedSkillIds: ["write-report"],
            explicitAllowedAgentTypes: ["skill_task"],
            profileAllowedSkillIds: ["decision-policy"],
            profileAllowedAgentTypes: ["chat"]
          },
          null,
          2
        ),
        "utf8"
      );

      process.env.SKILLHARBOR_MEMORY_PATH = profilePath;
      const profile = loadAssistantMemoryProfile();

      expect(profile.id).toBe("custom-memory");
      expect(profile.explicitRememberPattern.test("stash:alpha")).toBe(true);
      expect(profile.clearMemoryPattern.test("wipe-memory")).toBe(true);
      expect(profile.forgetPattern.test("drop:alpha")).toBe(true);
      expect(profile.forgetAllPattern.test("everything")).toBe(true);
      expect("name:alice".match(profile.namePattern)?.[1]).toBe("alice");
      expect("call-me:ace".match(profile.preferredNamePattern)?.[1]).toBe("ace");
      expect(profile.recallDefaultLimit).toBe(5);
      expect(profile.recallScanMultiplier).toBe(3);
      expect(profile.recallMinScan).toBe(12);
      expect(profile.forgetScanLimit).toBe(50);
      expect(profile.explicitAllowedSkillIds).toEqual(["write-report"]);
      expect(profile.explicitAllowedAgentTypes).toEqual(["skill_task"]);
      expect(profile.profileAllowedSkillIds).toEqual(["decision-policy"]);
      expect(profile.profileAllowedAgentTypes).toEqual(["chat"]);
    } finally {
      await rm(tempDir, {
        recursive: true,
        force: true
      });
    }
  });
});
