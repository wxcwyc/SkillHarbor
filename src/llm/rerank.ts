import type { GenerateChineseSummaryOptions } from "./provider";
import { generateChineseSummary } from "./provider";

export type RerankCandidate = {
  id: string;
  title: string;
  source: string;
  description: string;
  score: number;
};

export type RerankedCandidate = RerankCandidate & {
  summary: string;
  useCases: string[];
  recommendationReason: string;
};

function bonusScore(query: string, candidate: RerankCandidate) {
  const normalizedQuery = query.toLowerCase();
  const title = candidate.title.toLowerCase();
  const description = candidate.description.toLowerCase();

  let bonus = 0;
  if (normalizedQuery.includes("codex") && title.includes("codex")) {
    bonus += 3;
  }
  if (normalizedQuery.includes("skill") && description.includes("skill")) {
    bonus += 2;
  }

  return bonus;
}

export async function rerankCandidates(
  query: string,
  candidates: RerankCandidate[],
  options: GenerateChineseSummaryOptions = {}
): Promise<RerankedCandidate[]> {
  const withSummaries = await Promise.all(
    candidates.map(async (candidate) => {
      const summary = await generateChineseSummary(candidate, options);
      return {
        ...candidate,
        ...summary,
        score: candidate.score + bonusScore(query, candidate)
      };
    })
  );

  return withSummaries
    .sort((left, right) => right.score - left.score);
}
