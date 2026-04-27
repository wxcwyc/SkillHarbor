import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, test } from "vitest";

import { loadAssistantRoutingProfile } from "../../src/chat/routing-profile";

const originalRoutingPath = process.env.SKILLHARBOR_ROUTING_PATH;

afterEach(() => {
  if (originalRoutingPath === undefined) {
    delete process.env.SKILLHARBOR_ROUTING_PATH;
  } else {
    process.env.SKILLHARBOR_ROUTING_PATH = originalRoutingPath;
  }
});

describe("assistant routing profile", () => {
  test("falls back to default profile when config file does not exist", () => {
    process.env.SKILLHARBOR_ROUTING_PATH = "/tmp/not-found-routing-profile.json";
    const profile = loadAssistantRoutingProfile();

    expect(profile.id).toBe("skillharbor-routing");
    expect(profile.rules.length).toBeGreaterThan(0);
  });

  test("loads routing profile from a custom config path", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "routing-profile-"));
    const profilePath = path.join(tempDir, "assistant-routing.json");

    try {
      await writeFile(
        profilePath,
        JSON.stringify({
          id: "custom-routing",
          notes: ["custom note"],
          rules: [
            {
              target: "skill_task",
              when: "custom rule"
            }
          ]
        }),
        "utf8"
      );

      process.env.SKILLHARBOR_ROUTING_PATH = profilePath;
      const profile = loadAssistantRoutingProfile();

      expect(profile.id).toBe("custom-routing");
      expect(profile.notes).toEqual(["custom note"]);
      expect(profile.rules[0]?.target).toBe("skill_task");
      expect(profile.rules[0]?.when).toBe("custom rule");
    } finally {
      await rm(tempDir, {
        recursive: true,
        force: true
      });
    }
  });
});
