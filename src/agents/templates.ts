import type { DiscoveryAgentInput } from "./types";

export const defaultGithubDiscoveryTemplate: DiscoveryAgentInput = {
  topic: "skill",
  goal: "Find useful codex skills",
  querySeeds: ["codex skill", "agent workflow"],
  sourcePolicy: ["github", "awesome"],
  budget: {
    maxSearches: 3,
    maxCandidates: 5
  }
};
