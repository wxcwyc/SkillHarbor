import { describe, expect, test } from "vitest";

import { buildCapabilitySnapshot } from "../../src/chat/capability-snapshot";

describe("buildCapabilitySnapshot", () => {
  test("builds a stable capability snapshot for browser, file, mail, and skills", () => {
    const snapshot = buildCapabilitySnapshot({
      browserAvailable: true,
      fileAvailable: false,
      mailAvailable: false,
      availableSkills: [
        {
          id: "find-skills",
          name: "find-skills",
          description: "List skills",
          triggers: ["skill"],
          layer: "system",
          riskLevel: "low",
          requiresTools: []
        },
        {
          id: "hot-videos",
          name: "hot-videos",
          description: "Collect hot videos",
          triggers: ["视频"],
          layer: "business",
          riskLevel: "low",
          requiresTools: []
        }
      ]
    });

    expect(snapshot.browser.available).toBe(true);
    expect(snapshot.localFile.available).toBe(false);
    expect(snapshot.mail.available).toBe(false);
    expect(snapshot.skills.availableSkillIds).toEqual(["find-skills", "hot-videos"]);
  });
});
