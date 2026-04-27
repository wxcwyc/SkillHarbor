import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, test } from "vitest";

import { loadAssistantRuntimeControlProfile } from "../../src/chat/runtime-control-profile";

const originalRuntimeControlPath = process.env.SKILLHARBOR_RUNTIME_CONTROL_PATH;

afterEach(() => {
  if (originalRuntimeControlPath === undefined) {
    delete process.env.SKILLHARBOR_RUNTIME_CONTROL_PATH;
  } else {
    process.env.SKILLHARBOR_RUNTIME_CONTROL_PATH = originalRuntimeControlPath;
  }
});

describe("assistant runtime control profile", () => {
  test("falls back to default profile when config is missing", () => {
    process.env.SKILLHARBOR_RUNTIME_CONTROL_PATH = "/tmp/not-found-runtime-control.json";
    const profile = loadAssistantRuntimeControlProfile();

    expect(profile.confirmationPattern.test("确认")).toBe(true);
    expect(profile.cancellationPattern.test("取消")).toBe(true);
  });

  test("loads runtime control patterns from custom config", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "runtime-control-profile-"));
    const profilePath = path.join(tempDir, "assistant-runtime-control.json");

    try {
      await writeFile(
        profilePath,
        JSON.stringify({
          id: "custom-runtime-control",
          confirmationPattern: "^(yes-do-it)$",
          cancellationPattern: "^(no-stop)$",
          openedPageSummaryPattern: "highlight please",
          recommendationSelectionActionPattern: "pick",
          listItemOpenActionPattern: "open it"
        }),
        "utf8"
      );

      process.env.SKILLHARBOR_RUNTIME_CONTROL_PATH = profilePath;
      const profile = loadAssistantRuntimeControlProfile();

      expect(profile.id).toBe("custom-runtime-control");
      expect(profile.confirmationPattern.test("yes-do-it")).toBe(true);
      expect(profile.cancellationPattern.test("no-stop")).toBe(true);
      expect(profile.openedPageSummaryPattern.test("highlight please")).toBe(true);
      expect(profile.recommendationSelectionActionPattern.test("pick")).toBe(true);
      expect(profile.listItemOpenActionPattern.test("open it")).toBe(true);
    } finally {
      await rm(tempDir, {
        recursive: true,
        force: true
      });
    }
  });
});
