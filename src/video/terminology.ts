export type TerminologyHintCategory = "entity" | "event" | "scene" | "ui_signal" | "value" | "risk";

export type TerminologyHintSource = "content_profile" | "current_analysis" | "user";

export type TerminologyScope = {
  jobId?: string;
  analysisId?: string;
};

export type TerminologyHint = TerminologyScope & {
  canonical: string;
  aliases: string[];
  category: TerminologyHintCategory;
  source: TerminologyHintSource;
  negativeSignals?: string[];
  evidenceIds?: string[];
};

export type NormalizedTerminologyHint = TerminologyHint & {
  scopeKey: string;
  normalizedCanonical: string;
  normalizedAliases: string[];
  negativeSignals: string[];
  normalizedNegativeSignals: string[];
  evidenceIds: string[];
};

export type TerminologyMatchInput = TerminologyScope & {
  text: string;
  hints: TerminologyHint[];
  evidenceIds?: string[];
};

export type TerminologyMatch = {
  scopeKey: string;
  canonical: string;
  matchedText: string;
  category: TerminologyHintCategory;
  source: TerminologyHintSource;
  evidenceIds: string[];
};

const ASCII_WORD = /[a-z0-9]/;

export function buildTerminologyScopeKey(scope: TerminologyScope) {
  const analysisId = scope.analysisId?.trim();
  const jobId = scope.jobId?.trim();

  if (analysisId && jobId) {
    return `analysis:${analysisId}|job:${jobId}`;
  }

  if (analysisId) {
    return `analysis:${analysisId}`;
  }

  if (jobId) {
    return `job:${jobId}`;
  }

  throw new Error("Terminology scope requires a jobId or analysisId");
}

export function normalizeTerminologyText(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[_\-]+/g, " ")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeTerminologyHint(hint: TerminologyHint): NormalizedTerminologyHint {
  const scopeKey = buildTerminologyScopeKey(hint);
  const normalizedCanonical = normalizeTerminologyText(hint.canonical);
  const normalizedAliases = uniqueNormalizedTerms([hint.canonical, ...hint.aliases]);
  const negativeSignals = hint.negativeSignals ? [...hint.negativeSignals] : [];

  return {
    ...hint,
    scopeKey,
    normalizedCanonical,
    normalizedAliases,
    negativeSignals,
    normalizedNegativeSignals: uniqueNormalizedTerms(negativeSignals),
    evidenceIds: uniqueStrings(hint.evidenceIds),
  };
}

export function matchTerminologyHints(input: TerminologyMatchInput): TerminologyMatch[] {
  const scopeKey = buildTerminologyScopeKey(input);
  const normalizedText = normalizeTerminologyText(input.text);
  const contextEvidenceIds = uniqueStrings(input.evidenceIds);

  const matches = input.hints
    .map((hint) => normalizeTerminologyHint(hint))
    .filter((hint) => hint.scopeKey === scopeKey)
    .flatMap((hint) => {
      if (hint.normalizedNegativeSignals.some((signal) => containsNormalizedTerm(normalizedText, signal))) {
        return [];
      }

      const matchedText = hint.normalizedAliases.find((alias) => containsNormalizedTerm(normalizedText, alias));
      if (!matchedText) {
        return [];
      }

      const evidenceIds = uniqueStrings([...contextEvidenceIds, ...hint.evidenceIds]);
      if (evidenceIds.length === 0) {
        return [];
      }

      return [{
        scopeKey,
        canonical: hint.canonical,
        matchedText,
        category: hint.category,
        source: hint.source,
        evidenceIds,
      }];
    });

  const deduplicated = new Map<string, TerminologyMatch>();
  for (const match of matches) {
    const key = [match.scopeKey, match.canonical, match.category, match.source, match.matchedText].join("|");
    const existing = deduplicated.get(key);
    deduplicated.set(key, existing
      ? { ...existing, evidenceIds: uniqueStrings([...existing.evidenceIds, ...match.evidenceIds]) }
      : match);
  }

  return [...deduplicated.values()].sort((left, right) => {
    const byCanonical = left.canonical.localeCompare(right.canonical);
    if (byCanonical !== 0) {
      return byCanonical;
    }

    const bySource = left.source.localeCompare(right.source);
    if (bySource !== 0) {
      return bySource;
    }

    return left.matchedText.localeCompare(right.matchedText);
  });
}

function uniqueNormalizedTerms(values: string[]) {
  return uniqueStrings(values.map((value) => normalizeTerminologyText(value)).filter(Boolean)).sort((a, b) =>
    a.localeCompare(b)
  );
}

function uniqueStrings(values: string[] | undefined) {
  return [...new Set((values ?? []).map((value) => value.trim()).filter(Boolean))];
}

function containsNormalizedTerm(text: string, term: string) {
  if (!term) {
    return false;
  }

  let fromIndex = 0;
  while (fromIndex <= text.length) {
    const start = text.indexOf(term, fromIndex);
    if (start === -1) {
      return false;
    }

    const end = start + term.length;
    if (isTermBoundary(text, start - 1) && isTermBoundary(text, end)) {
      return true;
    }

    fromIndex = start + 1;
  }

  return false;
}

function isTermBoundary(text: string, index: number) {
  if (index < 0 || index >= text.length) {
    return true;
  }

  return !ASCII_WORD.test(text[index] ?? "");
}
