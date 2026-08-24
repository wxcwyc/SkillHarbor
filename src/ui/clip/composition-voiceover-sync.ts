type CompositionVoiceoverSyncInput = {
  outputMs: number;
  startMs: number;
  endMs: number;
  currentTimeSec: number;
  durationSec: number;
  ended: boolean;
  paused: boolean;
  play: boolean;
  playbackRate?: number;
};

type CompositionVoiceoverSyncDecision = {
  seekTimeSec?: number;
  shouldPause: boolean;
  shouldPlay: boolean;
};

const END_TOLERANCE_SEC = 0.05;
const DRIFT_TOLERANCE_SEC = 0.3;

export function decideCompositionVoiceoverSync(
  input: CompositionVoiceoverSyncInput,
): CompositionVoiceoverSyncDecision {
  const active = input.outputMs >= input.startMs && input.outputMs < input.endMs;
  if (!active || !input.play) {
    return { shouldPause: true, shouldPlay: false };
  }

  const playbackRate = Number.isFinite(input.playbackRate) && input.playbackRate! > 0
    ? input.playbackRate!
    : 1;
  const expectedTimeSec = Math.max(
    0,
    Math.round(((input.outputMs - input.startMs) / 1_000) * playbackRate * 1_000) / 1_000,
  );
  const hasDuration = Number.isFinite(input.durationSec) && input.durationSec > 0;
  if ((hasDuration && expectedTimeSec >= input.durationSec - END_TOLERANCE_SEC) ||
      (input.ended && !hasDuration)) {
    return { shouldPause: true, shouldPlay: false };
  }

  return {
    ...(input.ended ||
      (Math.abs(input.currentTimeSec - expectedTimeSec) > DRIFT_TOLERANCE_SEC &&
        (input.paused || input.currentTimeSec < expectedTimeSec))
      ? { seekTimeSec: expectedTimeSec }
      : {}),
    shouldPause: false,
    shouldPlay: input.paused,
  };
}
