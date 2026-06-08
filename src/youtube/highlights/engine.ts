import type { HighlightProfile, HighlightRule, HighlightSignalKey } from "./profile-types";
import type { HighlightSignal, HighlightSignalKind } from "./signals/types";

export type HighlightCandidate = {
  id: string;
  title: string;
  startMs: number;
  endMs: number;
  score: number;
  confidence: number;
  profileId: string;
  reasons: string[];
  matchedSignals: HighlightSignal[];
};

type RuleMatch = {
  rule: HighlightRule;
  signals: HighlightSignal[];
  windowStartMs: number;
  windowEndMs: number;
};

function signalKindToSignalKey(kind: HighlightSignalKind): HighlightSignalKey | null {
  const map: Partial<Record<HighlightSignalKind, HighlightSignalKey>> = {
    transcript: "transcript",
    metadata: "metadata",
    subtitleDensity: "subtitleDensity",
    audioPeak: "audioPeak",
    silenceBreak: "silenceBreak",
    emotion: "emotion",
    frameOcr: "frameOcr",
    sceneChange: "sceneChange",
    hud: "hud",
    commentsHeat: "commentsHeat",
    manualMarker: "manualMarkers"
  };
  return map[kind] ?? null;
}

function matchesRule(rule: HighlightRule, signals: HighlightSignal[]): HighlightSignal[] {
  const matched: HighlightSignal[] = [];
  const when = rule.when;

  const checkLabelMatch = (kind: HighlightSignalKind, keywords: string[]) => {
    const lowerKeywords = keywords.map((k) => k.toLowerCase());
    return signals.filter(
      (s) =>
        s.kind === kind &&
        (s.labels ?? []).some((label) =>
          lowerKeywords.some((kw) => label.toLowerCase().includes(kw))
        )
    );
  };

  if (when.transcriptAny) {
    matched.push(...checkLabelMatch("transcript", when.transcriptAny));
  }
  if (when.ocrAny) {
    matched.push(...checkLabelMatch("frameOcr", when.ocrAny));
  }
  if (when.metadataAny) {
    matched.push(...checkLabelMatch("metadata", when.metadataAny));
  }
  if (when.emotionAny) {
    matched.push(...checkLabelMatch("emotion", when.emotionAny));
  }
  if (when.hudAny) {
    matched.push(...checkLabelMatch("hud", when.hudAny));
  }
  if (when.audioPeak) {
    matched.push(...signals.filter((s) => s.kind === "audioPeak"));
  }
  if (when.silenceBreak) {
    matched.push(...signals.filter((s) => s.kind === "silenceBreak"));
  }
  if (when.sceneChange) {
    matched.push(...signals.filter((s) => s.kind === "sceneChange"));
  }
  if (when.manualMarker) {
    matched.push(...signals.filter((s) => s.kind === "manualMarker"));
  }

  return matched;
}

function buildRuleMatches(profile: HighlightProfile, signals: HighlightSignal[]): RuleMatch[] {
  const matches: RuleMatch[] = [];

  for (const rule of profile.rules) {
    const ruleSignals = matchesRule(rule, signals);
    if (ruleSignals.length === 0) {
      continue;
    }

    for (const signal of ruleSignals) {
      matches.push({
        rule,
        signals: [signal],
        windowStartMs: signal.startMs,
        windowEndMs: signal.endMs
      });
    }
  }

  return matches;
}

type MergedWindow = {
  startMs: number;
  endMs: number;
  ruleMatches: RuleMatch[];
};

function mergeWindows(matches: RuleMatch[], mergeGapMs: number): MergedWindow[] {
  if (matches.length === 0) {
    return [];
  }

  const sorted = [...matches].sort((a, b) => a.windowStartMs - b.windowStartMs);
  const merged: MergedWindow[] = [];
  let current: MergedWindow = {
    startMs: sorted[0].windowStartMs,
    endMs: sorted[0].windowEndMs,
    ruleMatches: [sorted[0]]
  };

  for (let i = 1; i < sorted.length; i++) {
    const match = sorted[i];
    if (match.windowStartMs <= current.endMs + mergeGapMs) {
      current.endMs = Math.max(current.endMs, match.windowEndMs);
      current.ruleMatches.push(match);
    } else {
      merged.push(current);
      current = {
        startMs: match.windowStartMs,
        endMs: match.windowEndMs,
        ruleMatches: [match]
      };
    }
  }
  merged.push(current);

  return merged;
}

function scoreWindow(window: MergedWindow, profile: HighlightProfile): number {
  const allSignals = window.ruleMatches.flatMap((m) => m.signals);
  let weightedSum = 0;
  let weightTotal = 0;

  for (const signal of allSignals) {
    const signalKey = signalKindToSignalKey(signal.kind);
    const weight = signalKey ? (profile.signals[signalKey] ?? 0.5) : 0.5;
    weightedSum += signal.score * weight;
    weightTotal += weight;
  }

  const signalScore = weightTotal > 0 ? weightedSum / weightTotal : 0;

  const ruleScoreSum = window.ruleMatches.reduce((sum, m) => sum + m.rule.score, 0);
  const ruleScore = Math.min(ruleScoreSum / window.ruleMatches.length, 1);

  return Math.min((signalScore * 0.6 + ruleScore * 0.4), 1);
}

function applyOutputSettings(
  startMs: number,
  endMs: number,
  profile: HighlightProfile
): { startMs: number; endMs: number } {
  const { paddingBeforeMs, paddingAfterMs, minClipMs, maxClipMs } = profile.output;
  let clippedStart = Math.max(0, startMs - paddingBeforeMs);
  let clippedEnd = endMs + paddingAfterMs;
  const duration = clippedEnd - clippedStart;

  if (duration < minClipMs) {
    const extra = minClipMs - duration;
    clippedEnd += extra;
  }

  if (clippedEnd - clippedStart > maxClipMs) {
    clippedEnd = clippedStart + maxClipMs;
  }

  return { startMs: clippedStart, endMs: clippedEnd };
}

function buildReasons(window: MergedWindow): string[] {
  const seen = new Set<string>();
  const reasons: string[] = [];

  for (const match of window.ruleMatches) {
    const label = match.rule.label;
    if (!seen.has(label)) {
      seen.add(label);
      reasons.push(label);
    }
  }

  return reasons;
}

const LOW_VALUE_TERMS = [
  "subscribe",
  "like",
  "follow",
  "intro",
  "outro",
  "loading",
  "menu",
  "settings",
  "cta"
];

function hasLowValueOnlySignals(signals: HighlightSignal[]): boolean {
  if (signals.length === 0) {
    return false;
  }

  return signals.every((signal) => {
    const text = [
      signal.text,
      ...(signal.labels ?? []),
      ...Object.values(signal.evidence ?? {}).map((value) => String(value))
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    return LOW_VALUE_TERMS.some((term) => text.includes(term));
  });
}

function deduplicateSignals(signals: HighlightSignal[]): HighlightSignal[] {
  const seen = new Set<string>();
  return signals.filter((s) => {
    const key = `${s.kind}:${s.startMs}:${s.endMs}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function overlapRatio(a: HighlightCandidate, b: HighlightCandidate): number {
  const overlap = Math.max(0, Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs));
  const shortest = Math.min(a.endMs - a.startMs, b.endMs - b.startMs);
  return shortest > 0 ? overlap / shortest : 0;
}

function deduplicateCandidates(candidates: HighlightCandidate[]): HighlightCandidate[] {
  const kept: HighlightCandidate[] = [];
  for (const candidate of candidates) {
    if (kept.some((existing) => overlapRatio(existing, candidate) >= 0.6)) {
      continue;
    }
    kept.push(candidate);
  }
  return kept;
}

export function runHighlightEngine(
  profile: HighlightProfile,
  signals: HighlightSignal[]
): HighlightCandidate[] {
  const ruleMatches = buildRuleMatches(profile, signals);
  const merged = mergeWindows(ruleMatches, profile.output.mergeGapMs);

  const candidates: HighlightCandidate[] = merged.flatMap((window, index) => {
    const score = scoreWindow(window, profile);
    const { startMs, endMs } = applyOutputSettings(
      window.startMs,
      window.endMs,
      profile
    );
    const allSignals = deduplicateSignals(window.ruleMatches.flatMap((m) => m.signals));
    if (hasLowValueOnlySignals(allSignals)) {
      return [];
    }

    return [{
      id: `candidate-${index}`,
      title: buildReasons(window)[0] ?? "Highlight",
      startMs,
      endMs,
      score,
      confidence: Math.min(score + 0.1 * allSignals.length, 1),
      profileId: profile.id,
      reasons: buildReasons(window),
      matchedSignals: allSignals
    }];
  });

  const sorted = candidates.sort((a, b) => b.score - a.score);
  return deduplicateCandidates(sorted).slice(0, profile.output.targetCount);
}
