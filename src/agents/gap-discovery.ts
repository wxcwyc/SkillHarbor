import type { DiscoveryAgentInput, DiscoveryAgentResult } from "./types";

export function runGapDiscovery(
  input: DiscoveryAgentInput
): DiscoveryAgentResult {
  const firstQuery = input.querySeeds[0] ?? input.goal;

  return {
    agentType: "gap-discovery",
    topic: input.topic,
    budget: input.budget,
    items: [
      {
        title: `Potential skill gap for ${firstQuery}`,
        type: "skill-candidate",
        source: "gap-analysis",
        link: "https://skillharbor.local/gaps/codex-skill-gap",
        metrics: {
          confidence: 78
        },
        evidenceSummary: "Repeated intent suggests a reusable skill opportunity.",
        recommendationReason: "Worth evaluating as a future skill candidate."
      }
    ]
  };
}
