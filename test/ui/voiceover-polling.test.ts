import { describe, expect, test } from "vitest";

import { voiceoverPollDelay } from "../../src/ui/clip/voiceover-polling";

describe("voiceover polling", () => {
  test("backs off and stops instead of polling an output plan forever", () => {
    expect(voiceoverPollDelay(0)).toBe(2_000);
    expect(voiceoverPollDelay(1)).toBe(4_000);
    expect(voiceoverPollDelay(2)).toBe(6_000);
    expect(voiceoverPollDelay(3)).toBe(10_000);
    expect(voiceoverPollDelay(11)).toBe(10_000);
    expect(voiceoverPollDelay(12)).toBeNull();
  });
});
