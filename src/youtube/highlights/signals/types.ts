export type HighlightSignalKind =
  | "transcript"
  | "metadata"
  | "subtitleDensity"
  | "audioPeak"
  | "speechActivity"
  | "silenceBreak"
  | "emotion"
  | "frameOcr"
  | "sceneChange"
  | "hud"
  | "commentsHeat"
  | "manualMarker";

export type HighlightSignal = {
  kind: HighlightSignalKind;
  startMs: number;
  endMs: number;
  score: number;
  text?: string;
  labels?: string[];
  evidence?: Record<string, unknown>;
};
