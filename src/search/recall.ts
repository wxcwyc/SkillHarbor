import { tokenizeQuery } from "./tokenize";

export type RecallCandidate = {
  id: string;
  title: string;
  description: string;
  topic: string;
  tags: string[];
};

function scoreCandidate(queryTokens: string[], candidate: RecallCandidate) {
  const title = candidate.title.toLowerCase();
  const description = candidate.description.toLowerCase();
  const topic = candidate.topic.toLowerCase();
  const tags = candidate.tags.map((tag) => tag.toLowerCase());

  let score = 0;

  for (const token of queryTokens) {
    if (title.includes(token)) {
      score += 3;
    }
    if (description.includes(token)) {
      score += 2;
    }
    if (topic.includes(token)) {
      score += 1;
    }
    if (tags.some((tag) => tag.includes(token))) {
      score += 2;
    }
  }

  return score;
}

export function runBaselineRecall(
  query: string,
  candidates: RecallCandidate[]
): RecallCandidate[] {
  const tokens = tokenizeQuery(query);

  return candidates
    .map((candidate) => ({
      candidate,
      score: scoreCandidate(tokens, candidate)
    }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .map((entry) => entry.candidate);
}
