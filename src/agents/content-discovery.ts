import type { DiscoveryAgentInput, DiscoveryAgentResult } from "./types";

export function runContentDiscovery(
  input: DiscoveryAgentInput
): DiscoveryAgentResult {
  const firstQuery = input.querySeeds[0] ?? input.goal;

  return {
    agentType: "content-discovery",
    topic: input.topic,
    budget: input.budget,
    items: [
      {
        title: `Content result for ${firstQuery}`,
        type: input.topic,
        source: "youtube",
        link: "https://www.youtube.com/watch?v=skillharbor-demo",
        metrics: {
          views: 42000
        },
        evidenceSummary: "Matched video-oriented seed terms.",
        recommendationReason: "Likely useful as a quick learning resource."
      }
    ]
  };
}
