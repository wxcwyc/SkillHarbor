import type { GameGenre, HighlightProfile } from "./profile-types";

export type HighlightClassificationInput = {
  profiles: HighlightProfile[];
  explicitProfileId?: string;
  title?: string;
  description?: string;
  transcriptSnippets?: string[];
  ocrTexts?: string[];
};

export type HighlightClassificationResult = {
  genre: GameGenre;
  gameTitle?: string | null;
  confidence: number;
  recommendedProfileId: string;
  reasons: string[];
};

type ProfileScore = {
  profile: HighlightProfile;
  score: number;
  reasons: string[];
};

function normalizeText(values: Array<string | undefined>) {
  return values
    .filter((value): value is string => Boolean(value?.trim()))
    .join(" ")
    .toLowerCase();
}

function countMatches(text: string, keywords?: string[]) {
  if (!keywords?.length || !text) {
    return [];
  }

  return keywords.filter((keyword) => text.includes(keyword.toLowerCase()));
}

function addSourceScore(input: {
  source: string;
  weight: number;
  text: string;
  keywords?: string[];
  reasons: string[];
}) {
  const matches = countMatches(input.text, input.keywords);
  if (matches.length === 0) {
    return 0;
  }

  input.reasons.push(`${input.source}: ${matches.slice(0, 3).join(", ")}`);
  return Math.min(input.weight, matches.length * input.weight);
}

function scoreProfile(profile: HighlightProfile, input: HighlightClassificationInput): ProfileScore {
  const reasons: string[] = [];
  const titleText = normalizeText([input.title]);
  const descriptionText = normalizeText([input.description]);
  const transcriptText = normalizeText(input.transcriptSnippets ?? []);
  const ocrText = normalizeText(input.ocrTexts ?? []);
  const hints = profile.classificationHints;

  const score =
    addSourceScore({
      source: "title",
      weight: 0.34,
      text: titleText,
      keywords: hints.titleKeywords,
      reasons
    }) +
    addSourceScore({
      source: "description",
      weight: 0.18,
      text: descriptionText,
      keywords: hints.descriptionKeywords,
      reasons
    }) +
    addSourceScore({
      source: "transcript",
      weight: 0.24,
      text: transcriptText,
      keywords: hints.transcriptKeywords,
      reasons
    }) +
    addSourceScore({
      source: "ocr",
      weight: 0.32,
      text: ocrText,
      keywords: hints.ocrKeywords,
      reasons
    });

  return {
    profile,
    score: Math.min(0.99, score),
    reasons
  };
}

function getFallbackProfile(profiles: HighlightProfile[]) {
  return (
    profiles.find((profile) => profile.id === "genre.game.default") ??
    profiles.find((profile) => profile.id === "video.generic.default") ??
    profiles[0]
  );
}

export function classifyHighlightProfile(input: HighlightClassificationInput): HighlightClassificationResult {
  const explicitProfile = input.explicitProfileId
    ? input.profiles.find((profile) => profile.id === input.explicitProfileId)
    : undefined;
  if (explicitProfile) {
    return {
      genre: explicitProfile.genre ?? "game",
      gameTitle: explicitProfile.gameTitle,
      confidence: 1,
      recommendedProfileId: explicitProfile.id,
      reasons: ["explicit profile selected"]
    };
  }

  const candidates = input.profiles
    .filter((profile) => profile.scope === "genre" || profile.scope === "game")
    .map((profile) => scoreProfile(profile, input))
    .sort((left, right) => right.score - left.score || right.profile.priority - left.profile.priority);
  const best = candidates[0];
  const fallback = getFallbackProfile(input.profiles);

  if (!best || best.score <= 0) {
    return {
      genre: fallback?.genre ?? "game",
      gameTitle: fallback?.gameTitle,
      confidence: 0.15,
      recommendedProfileId: fallback?.id ?? "genre.game.default",
      reasons: ["fallback: no profile hints matched"]
    };
  }

  const minConfidence = best.profile.classificationHints.minConfidence ?? 0.72;
  if (best.score < minConfidence) {
    return {
      genre: fallback?.genre ?? "game",
      gameTitle: fallback?.gameTitle,
      confidence: Number(best.score.toFixed(2)),
      recommendedProfileId: fallback?.id ?? "genre.game.default",
      reasons: [`fallback: best match ${best.profile.id} below confidence threshold`, ...best.reasons]
    };
  }

  return {
    genre: best.profile.genre ?? "game",
    gameTitle: best.profile.gameTitle,
    confidence: Number(best.score.toFixed(2)),
    recommendedProfileId: best.profile.id,
    reasons: best.reasons
  };
}
