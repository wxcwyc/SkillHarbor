import { runGithubDiscovery } from "../agents/github-discovery";
import type { DiscoveryAgentResult } from "../agents/types";
import type { MemoryDatabase } from "../db/client";
import { rerankCandidates } from "../llm/rerank";
import { runBaselineRecall, type RecallCandidate } from "./recall";
import { storeSearchRun } from "../runs/store-run";

type RunSearchInput = {
  db: MemoryDatabase;
  query: string;
  topic: "skill" | "project" | "video" | "agent" | "automation";
};

async function chooseAgent(input: RunSearchInput): Promise<DiscoveryAgentResult> {
  return runGithubDiscovery({
    topic: input.topic,
    goal: `Find useful ${input.topic} results`,
    querySeeds: [input.query],
    sourcePolicy: ["github"],
    budget: {
      maxSearches: 3,
      maxCandidates: 5
    }
  });
}

export async function runSearch(input: RunSearchInput) {
  const recallCandidates: RecallCandidate[] = [
    {
      id: "baseline-1",
      title: "Codex Skill Collection",
      description: "Useful codex workflow and agent skills",
      topic: input.topic,
      tags: ["codex", "skill", "agent"]
    },
    {
      id: "baseline-2",
      title: "Workflow Notes",
      description: "General workflow references",
      topic: input.topic,
      tags: ["workflow"]
    }
  ];

  const recalled = runBaselineRecall(input.query, recallCandidates);
  const agentResult = await chooseAgent(input);
  const stored = storeSearchRun({
    db: input.db,
    queryText: input.query,
    topic: input.topic,
    agentResult
  });

  const reranked = await rerankCandidates(input.query, [
    ...recalled.map((item, index) => ({
      id: item.id,
      title: item.title,
      source: "baseline",
      description: item.description,
      score: recalled.length - index
    })),
    ...agentResult.items.map((item, index) => ({
      id: `agent-${index + 1}`,
      title: item.title,
      source: item.source,
      description: item.evidenceSummary,
      score: 5 - index
    }))
  ]);

  return {
    query: stored.query,
    run: stored.run,
    results: reranked,
    storedItems: stored.items
  };
}
