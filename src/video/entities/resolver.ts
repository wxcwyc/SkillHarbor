import type { VideoContentType } from "../types";
import type {
  BuildEntityCandidatesInput,
  EntityCandidate,
  EntityCandidateEvidence,
  EntityCandidateSourceKind,
  EntityProfileType,
} from "./types";

const SOURCE_WEIGHTS: Record<EntityCandidateSourceKind, number> = {
  title: 4,
  platform_metadata: 3,
  transcript: 2,
  ocr: 3,
  visual_summary: 2,
  supporting_context: 5,
};

const GENERIC_PHRASES = new Set([
  "clip",
  "clips",
  "daily",
  "how",
  "what",
  "why",
  "review",
  "breakdown",
  "tutorial",
  "walkthrough",
  "gameplay",
  "match",
  "round",
  "player",
  "players",
  "first person",
  "talking head",
  "messaging",
  "cadence",
  "steam",
  "youtube",
  "官方资料页",
  "产品官方页",
  "资料页",
]);

const TECHNICAL_METADATA_VALUES = new Set([
  "local",
  "upload",
  "ready",
  "unknown",
  "video",
  "audio",
]);

type CandidateAccumulator = {
  label: string;
  entityType: EntityProfileType;
  mentions: Set<string>;
  sourceKinds: Set<EntityCandidateSourceKind>;
  evidence: EntityCandidateEvidence[];
  score: number;
};

function normalizeWhitespace(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function canonicalKey(value: string) {
  return normalizeWhitespace(value)
    .toLowerCase()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, " ")
    .trim();
}

function slug(value: string) {
  return canonicalKey(value).replace(/\s+/g, "-").slice(0, 48) || "candidate";
}

function isUsefulPhrase(value: string) {
  const normalized = normalizeWhitespace(value);
  const key = canonicalKey(normalized);
  if (!normalized || normalized.length < 3 || normalized.length > 80 || key.length < 3) {
    return false;
  }
  if (/(?:\.{3,}|…{2,})/.test(normalized)) {
    return false;
  }
  const punctuationCount = (normalized.match(/[.,!?;，。！？；：]/g) ?? []).length;
  if (punctuationCount >= 3 || punctuationCount / normalized.length > 0.12) {
    return false;
  }
  if (GENERIC_PHRASES.has(key)) {
    return false;
  }
  if (/^\d[\d\s:-]*$/.test(key)) {
    return false;
  }
  return true;
}

export function isReliableEntityLabel(value: string) {
  return isUsefulPhrase(value);
}

function isTechnicalMetadataValue(value: string) {
  const normalized = normalizeWhitespace(value);
  const key = canonicalKey(normalized);
  return TECHNICAL_METADATA_VALUES.has(key) ||
    /^https?:\/\//i.test(normalized) ||
    normalized.startsWith("/") ||
    /[?&][^=\s]+=/i.test(normalized) ||
    /^[a-z][a-z0-9.+-]*\/[a-z0-9.+-]+$/i.test(normalized) ||
    /^(?:local|video_asset|video_analysis|videoops_job)[:_-][a-z0-9%_-]+$/i.test(normalized);
}

export function isEligibleSupportingEntitySource(source: {
  entityName?: string;
  sourceTitle?: string;
  sourceUrl?: string;
}) {
  const label = source.entityName?.trim() || (source.sourceUrl ? source.sourceTitle?.trim() : undefined);
  return Boolean(label && isReliableEntityLabel(label) && !isTechnicalMetadataValue(label));
}

function preferredSurface(value: string) {
  return normalizeWhitespace(value)
    .replace(/^[#@]+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractBracketedPhrases(text: string) {
  const matches = text.match(/[《【"']([^》《】"']{2,48})[》】"']/g) ?? [];
  return matches
    .map((match) => preferredSurface(match.slice(1, -1)))
    .filter(isUsefulPhrase);
}

function extractUppercasePhrases(text: string) {
  const matches = text.match(/\b[A-Z][A-Z0-9]+(?:\s+[A-Z0-9]+){0,3}\b/g) ?? [];
  return matches.map(preferredSurface).filter(isUsefulPhrase);
}

function extractTitleCasePhrases(text: string) {
  const matches = text.match(/\b(?:[A-Z][a-z0-9]+|[A-Z]{2,})(?:\s+(?:[A-Z][a-z0-9]+|[A-Z]{2,})){0,3}\b/g) ?? [];
  return matches.map(preferredSurface).filter(isUsefulPhrase);
}

function cleanTopicPrefix(value: string) {
  return value
    .replace(/^(how to|why|what is|guide to)\s+/i, "")
    .replace(/^(structure|build|create|writing|write)\s+(a|an|the)\s+/i, "")
    .replace(/\b(review|tutorial|breakdown|walkthrough)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTopicPhrase(text: string) {
  const normalized = normalizeWhitespace(text);
  const primary = normalized.split(/[-|:：/]/)[0] ?? normalized;
  const cleaned = cleanTopicPrefix(primary).toLowerCase();
  if (!isUsefulPhrase(cleaned)) {
    return null;
  }
  return cleaned;
}

function collectStringLeaves(value: unknown, collected: string[] = []): string[] {
  if (typeof value === "string") {
    if (value.trim()) {
      collected.push(value);
    }
    return collected;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectStringLeaves(item, collected);
    }
    return collected;
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) {
      collectStringLeaves(item, collected);
    }
  }
  return collected;
}

function inferEntityType(contentType: VideoContentType): EntityProfileType {
  switch (contentType) {
    case "game":
      return "game";
    case "seeding":
    case "product_review":
      return "product";
    case "local_life":
      return "place";
    case "interview":
      return "person";
    default:
      return "topic";
  }
}

function addEvidence(
  bucket: Map<string, CandidateAccumulator>,
  entityType: EntityProfileType,
  phrase: string,
  kind: EntityCandidateSourceKind,
  evidenceText: string,
) {
  const label = preferredSurface(phrase);
  if (!isUsefulPhrase(label)) {
    return;
  }

  const key = canonicalKey(label);
  if (!key) {
    return;
  }

  const accumulator = bucket.get(key) ?? {
    label,
    entityType,
    mentions: new Set<string>(),
    sourceKinds: new Set<EntityCandidateSourceKind>(),
    evidence: [],
    score: 0,
  };
  accumulator.entityType = accumulator.entityType === "topic" ? entityType : accumulator.entityType;
  accumulator.mentions.add(label);
  if (label.toLowerCase() !== label) {
    accumulator.mentions.add(label.toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()));
  }
  accumulator.sourceKinds.add(kind);
  const evidence: EntityCandidateEvidence = {
    kind,
    text: preferredSurface(evidenceText).slice(0, 160),
    weight: SOURCE_WEIGHTS[kind],
  };
  if (!accumulator.evidence.some((item) => item.kind === evidence.kind && item.text === evidence.text)) {
    accumulator.evidence.push(evidence);
    accumulator.score += SOURCE_WEIGHTS[kind];
    if (kind === "platform_metadata" && /title|name|game|brand|series/i.test(evidenceText)) {
      accumulator.score += 1;
    }
  }
  bucket.set(key, accumulator);
}

function buildCandidatesFromSources(
  input: BuildEntityCandidatesInput,
  entityType: EntityProfileType,
) {
  const bucket = new Map<string, CandidateAccumulator>();
  const titleTopic = extractTopicPhrase(input.title ?? "");
  if (entityType === "topic" && titleTopic && input.title?.trim()) {
    addEvidence(bucket, "topic", titleTopic, "title", input.title);
    addEvidence(bucket, "topic", titleTopic, "title", input.title);
  }
  const seedTexts: Array<{ kind: EntityCandidateSourceKind; text?: string }> = [
    { kind: "title", text: input.title },
    { kind: "transcript", text: input.transcriptText },
    { kind: "visual_summary", text: input.visualSummary },
  ];

  for (const source of seedTexts) {
    if (!source.text?.trim()) {
      continue;
    }
    for (const phrase of [
      ...extractBracketedPhrases(source.text),
      ...extractUppercasePhrases(source.text),
      ...extractTitleCasePhrases(source.text),
    ]) {
      addEvidence(bucket, entityType, phrase, source.kind, source.text);
    }
  }

  for (const line of input.ocrText ?? []) {
    for (const phrase of [
      ...extractBracketedPhrases(line),
      ...extractUppercasePhrases(line),
      ...extractTitleCasePhrases(line),
      preferredSurface(line),
    ]) {
      addEvidence(bucket, entityType, phrase, "ocr", line);
    }
  }

  for (const value of collectStringLeaves(input.platformMetadata)) {
    const keyLikeValue = preferredSurface(value);
    if (isTechnicalMetadataValue(keyLikeValue)) {
      continue;
    }
    for (const phrase of [
      ...extractBracketedPhrases(keyLikeValue),
      ...extractUppercasePhrases(keyLikeValue),
      ...extractTitleCasePhrases(keyLikeValue),
      keyLikeValue,
    ]) {
      addEvidence(bucket, entityType, phrase, "platform_metadata", value);
    }
  }

  for (const source of input.supportingSources ?? []) {
    const label = source.entityName?.trim() || (source.sourceUrl ? source.sourceTitle?.trim() : undefined);
    if (!label || !isEligibleSupportingEntitySource(source)) {
      continue;
    }
    addEvidence(
      bucket,
      entityType,
      label,
      "supporting_context",
      source.sourceUrl ? `${label} · ${source.sourceUrl}` : label,
    );
  }

  return bucket;
}

function toConfidence(score: number, classificationConfidence: number) {
  return Math.min(0.99, Number((0.42 + Math.min(score, 12) * 0.045 + classificationConfidence * 0.15).toFixed(2)));
}

export function buildEntityCandidatesFromAnalysis(input: BuildEntityCandidatesInput): EntityCandidate[] {
  const entityType = inferEntityType(input.classification.contentType);
  const bucket = buildCandidatesFromSources(input, entityType);
  const ranked = [...bucket.entries()]
    .map(([key, value]) => ({
      key,
      ...value,
    }))
    .filter((candidate) =>
      candidate.sourceKinds.size > 0 &&
      !(candidate.sourceKinds.size === 1 && candidate.sourceKinds.has("transcript"))
    )
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }
      return left.label.length - right.label.length;
    });

  if (ranked.length === 0) {
    const fallbackSources: Array<{ kind: EntityCandidateSourceKind; text?: string }> = [
      { kind: "title", text: input.title },
      ...(entityType === "topic" ? [{ kind: "visual_summary" as const, text: input.visualSummary }] : []),
    ];
    const fallback = fallbackSources
      .map((source) => ({ ...source, label: extractTopicPhrase(source.text ?? "") }))
      .find((source) => source.label);
    if (!fallback?.label) {
      return [];
    }
    return [{
      candidateId: `candidate:${slug(input.analysisId)}:0:${slug(fallback.label)}`,
      label: fallback.label,
      entityType: "topic",
      confidence: Math.max(0.55, Number((input.classification.confidence * 0.8).toFixed(2))),
      mentions: [fallback.label],
      sourceKinds: [fallback.kind],
      evidence: [{
        kind: fallback.kind,
        text: fallback.text ?? fallback.label,
        weight: 1,
      }],
    }];
  }

  return ranked.slice(0, 8).map((candidate, index) => {
    const sourceKinds = [...candidate.sourceKinds];
    const confidence = toConfidence(candidate.score, input.classification.confidence);
    return {
      candidateId: `candidate:${slug(input.analysisId)}:${index}:${slug(candidate.label)}`,
      label: candidate.label,
      entityType: candidate.entityType,
      confidence: sourceKinds.every((kind) => kind === "supporting_context")
        ? Math.min(0.74, confidence)
        : confidence,
      mentions: [...candidate.mentions],
      sourceKinds,
      evidence: candidate.evidence,
    };
  });
}
