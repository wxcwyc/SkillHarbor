export type HighlightProfileScope = "global" | "project" | "channel" | "video" | "game" | "genre";

export type GameGenre =
  | "fps"
  | "moba"
  | "racing"
  | "rpg"
  | "horror"
  | "sandbox"
  | "survival"
  | "game";

export type HighlightSignalKey =
  | "transcript"
  | "metadata"
  | "audioPeak"
  | "silenceBreak"
  | "subtitleDensity"
  | "emotion"
  | "sceneChange"
  | "frameOcr"
  | "hud"
  | "commentsHeat"
  | "manualMarkers";

export type HighlightRuleOperator =
  | "ocrAny"
  | "transcriptAny"
  | "metadataAny"
  | "emotionAny"
  | "audioPeak"
  | "silenceBreak"
  | "sceneChange"
  | "hudAny"
  | "manualMarker";

export type HighlightRuleCondition = Partial<
  Record<Exclude<HighlightRuleOperator, "audioPeak" | "silenceBreak" | "sceneChange" | "manualMarker">, string[]>
> &
  Partial<Record<"audioPeak" | "silenceBreak" | "sceneChange" | "manualMarker", boolean>>;

export type HighlightRule = {
  id: string;
  label: string;
  when: HighlightRuleCondition;
  score: number;
};

export type HighlightAiRefineTask = "rerank" | "reason" | "title" | "voiceover";

export type HighlightAiRefineSettings = {
  enabled: boolean;
  topPercent: number;
  maxCandidates: number;
  tasks: HighlightAiRefineTask[];
};

export type HighlightProfileOutputSettings = {
  targetCount: number;
  minClipMs: number;
  maxClipMs: number;
  paddingBeforeMs: number;
  paddingAfterMs: number;
  mergeGapMs: number;
};

export type HighlightClassificationHints = {
  titleKeywords?: string[];
  descriptionKeywords?: string[];
  ocrKeywords?: string[];
  transcriptKeywords?: string[];
  minConfidence?: number;
};

export type HighlightProfile = {
  id: string;
  name: string;
  scope: HighlightProfileScope;
  genre?: GameGenre;
  gameTitle?: string | null;
  priority: number;
  classificationHints: HighlightClassificationHints;
  signals: Partial<Record<HighlightSignalKey, number>>;
  aiRefine?: HighlightAiRefineSettings;
  rules: HighlightRule[];
  output: HighlightProfileOutputSettings;
  // Injected into LLM prompt to define what counts as a highlight for this content type.
  highlightDefinition?: string;
};

export type HighlightProfileValidationResult = {
  ok: boolean;
  errors: string[];
};
