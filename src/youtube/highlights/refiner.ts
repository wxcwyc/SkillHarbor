import type { HighlightProfile } from "./profile-types";
import type { HighlightCandidate } from "./engine";

export type RefinerInput = {
  videoId: string;
  profile: HighlightProfile;
  candidates: HighlightCandidate[];
};

export type RefinedCandidate = HighlightCandidate & {
  refinedTitle?: string;
  refinedReasons?: string[];
  voiceoverText?: string;
  rerankedScore?: number;
  refineWarning?: string;
};

export type RefinerResult = {
  candidates: RefinedCandidate[];
  skipped: boolean;
  warning?: string;
};

type LlmRefinePayload = {
  candidates: Array<{
    id: string;
    title?: string;
    reasons?: string[];
    score?: number;
    voiceoverText?: string;
  }>;
};

export type RefinerLlmClient = {
  requestStructuredJson<T>(
    input: unknown,
    systemPrompt: string,
    usageSource: string
  ): Promise<{ ok: boolean; data?: T; error?: string }>;
};

function pickTopCandidates(
  candidates: HighlightCandidate[],
  settings: HighlightProfile["aiRefine"]
): HighlightCandidate[] {
  if (!settings) return candidates;
  const { topPercent, maxCandidates } = settings;
  const countByPercent = Math.ceil((candidates.length * topPercent) / 100);
  const count = Math.min(countByPercent, maxCandidates);
  return candidates.slice(0, count);
}

function buildSystemPrompt(tasks: string[]): string {
  const taskDescriptions: Record<string, string> = {
    rerank: "Rerank candidates by highlight quality (output as `score` 0..1).",
    reason: "Improve the `reasons` array for each candidate.",
    title: "Write a concise, engaging `title` for each candidate.",
    voiceover: "Write short `voiceoverText` commentary for each candidate."
  };

  const instructions = tasks.map((t) => taskDescriptions[t] ?? t).join(" ");
  return (
    `You are a video highlight curator. Given an array of highlight candidates, perform these tasks: ${instructions} ` +
    `Return a JSON object with a "candidates" array. Each entry must include "id" and any updated fields. ` +
    `Do not invent timestamps or data not provided.`
  );
}

function mergeRefinements(
  original: HighlightCandidate[],
  refined: LlmRefinePayload
): RefinedCandidate[] {
  const refinedById = new Map(refined.candidates.map((c) => [c.id, c]));

  return original.map((candidate) => {
    const ref = refinedById.get(candidate.id);
    if (!ref) return candidate;

    return {
      ...candidate,
      ...(ref.title !== undefined ? { refinedTitle: ref.title } : {}),
      ...(ref.reasons !== undefined ? { refinedReasons: ref.reasons } : {}),
      ...(ref.voiceoverText !== undefined ? { voiceoverText: ref.voiceoverText } : {}),
      ...(ref.score !== undefined ? { rerankedScore: Math.min(1, Math.max(0, ref.score)) } : {})
    };
  });
}

function sortByRerankedScore(candidates: RefinedCandidate[]): RefinedCandidate[] {
  return [...candidates].sort(
    (a, b) => (b.rerankedScore ?? b.score) - (a.rerankedScore ?? a.score)
  );
}

export async function refineCandidates(
  input: RefinerInput,
  llmClient?: RefinerLlmClient
): Promise<RefinerResult> {
  const aiRefine = input.profile.aiRefine;

  if (!aiRefine?.enabled || aiRefine.tasks.length === 0) {
    return { candidates: input.candidates, skipped: true };
  }

  if (!llmClient) {
    return { candidates: input.candidates, skipped: true, warning: "No LLM client provided" };
  }

  const topCandidates = pickTopCandidates(input.candidates, aiRefine);

  const llmInput = {
    videoId: input.videoId,
    candidates: topCandidates.map((c) => ({
      id: c.id,
      title: c.title,
      startMs: c.startMs,
      endMs: c.endMs,
      score: c.score,
      reasons: c.reasons
    }))
  };

  const systemPrompt = buildSystemPrompt(aiRefine.tasks);

  try {
    const result = await llmClient.requestStructuredJson<LlmRefinePayload>(
      llmInput,
      systemPrompt,
      "highlights.refine"
    );

    if (!result.ok || !result.data) {
      return {
        candidates: input.candidates,
        skipped: false,
        warning: result.error ?? "LLM refiner returned no data"
      };
    }

    const refined = mergeRefinements(topCandidates, result.data);
    const sorted = aiRefine.tasks.includes("rerank")
      ? sortByRerankedScore(refined)
      : refined;

    const topIds = new Set(topCandidates.map((c) => c.id));
    const remainder = input.candidates.filter((c) => !topIds.has(c.id));

    return { candidates: [...sorted, ...remainder], skipped: false };
  } catch (error) {
    return {
      candidates: input.candidates,
      skipped: false,
      warning: error instanceof Error ? error.message : "Unknown refiner error"
    };
  }
}
