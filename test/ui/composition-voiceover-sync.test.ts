import { describe, expect, it } from "vitest";
import { decideCompositionVoiceoverSync } from "../../src/ui/clip/composition-voiceover-sync";

describe("decideCompositionVoiceoverSync", () => {
  it("does not restart a voiceover after the audio has ended before its timeline slot", () => {
    expect(decideCompositionVoiceoverSync({
      outputMs: 18_000,
      startMs: 0,
      endMs: 19_378,
      currentTimeSec: 17.8,
      durationSec: 17.8,
      ended: true,
      paused: true,
      play: true,
    })).toEqual({
      shouldPause: true,
      shouldPlay: false,
    });
  });

  it("seeks and starts an active voiceover when preview time changes", () => {
    expect(decideCompositionVoiceoverSync({
      outputMs: 6_000,
      startMs: 0,
      endMs: 19_378,
      currentTimeSec: 2,
      durationSec: 17.8,
      ended: false,
      paused: true,
      play: true,
    })).toEqual({
      seekTimeSec: 6,
      shouldPause: false,
      shouldPlay: true,
    });
  });

  it("allows replay from an earlier position after the voiceover has ended", () => {
    expect(decideCompositionVoiceoverSync({
      outputMs: 4_000,
      startMs: 0,
      endMs: 19_378,
      currentTimeSec: 17.8,
      durationSec: 17.8,
      ended: true,
      paused: true,
      play: true,
    })).toEqual({
      seekTimeSec: 4,
      shouldPause: false,
      shouldPlay: true,
    });
  });

  it("does not rewind a playing voiceover when a source seek briefly reports an older composition position", () => {
    expect(decideCompositionVoiceoverSync({
      outputMs: 4_000,
      startMs: 0,
      endMs: 19_378,
      currentTimeSec: 7.8,
      durationSec: 15.3,
      ended: false,
      paused: false,
      play: true,
    })).toEqual({
      shouldPause: false,
      shouldPlay: false,
    });
  });

  it("maps composition time to media time when a measured voiceover uses timing correction", () => {
    expect(decideCompositionVoiceoverSync({
      outputMs: 5_250,
      startMs: 250,
      endMs: 18_728,
      currentTimeSec: 1,
      durationSec: 17.8,
      playbackRate: 0.963,
      ended: false,
      paused: true,
      play: true,
    })).toEqual({
      seekTimeSec: 4.815,
      shouldPause: false,
      shouldPlay: true,
    });
  });
});
