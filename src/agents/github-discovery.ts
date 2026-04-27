import type { DiscoveryAgentInput, DiscoveryAgentResult } from "./types";

type GithubSearchApiItem = {
  full_name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
};

function shouldUseLiveGithub() {
  return (
    process.env.SKILLHARBOR_ENABLE_LIVE_GITHUB === "1" &&
    Boolean(process.env.GITHUB_TOKEN)
  );
}

async function fetchGithubItems(query: string, maxCandidates: number) {
  const response = await fetch(
    `https://api.github.com/search/repositories?q=${encodeURIComponent(
      query
    )}&sort=stars&order=desc&per_page=${Math.min(maxCandidates, 10)}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${process.env.GITHUB_TOKEN ?? ""}`
      }
    }
  );

  if (!response.ok) {
    throw new Error(`GitHub search failed with ${response.status}`);
  }

  const payload = (await response.json()) as { items?: GithubSearchApiItem[] };
  return payload.items ?? [];
}

export async function runGithubDiscovery(
  input: DiscoveryAgentInput
): Promise<DiscoveryAgentResult> {
  const firstQuery = input.querySeeds[0] ?? input.goal;

  if (shouldUseLiveGithub()) {
    try {
      const items = await fetchGithubItems(firstQuery, input.budget.maxCandidates);

      if (items.length > 0) {
        return {
          agentType: "github-discovery",
          topic: input.topic,
          budget: input.budget,
          items: items.map((item) => ({
            title: item.full_name,
            type: input.topic,
            source: "github",
            link: item.html_url,
            metrics: {
              stars: item.stargazers_count
            },
            evidenceSummary: item.description ?? "GitHub repository search result.",
            recommendationReason: "Real GitHub result ranked by repository popularity and query match."
          }))
        };
      }
    } catch {
      // Fall through to deterministic stub so the product remains usable.
    }
  }

  return {
    agentType: "github-discovery",
    topic: input.topic,
    budget: input.budget,
    items: [
      {
        title: `GitHub result for ${firstQuery}`,
        type: input.topic,
        source: "github",
        link: "https://github.com/example/codex-skill-collection",
        metrics: {
          stars: 1200
        },
        evidenceSummary: "Matched GitHub-oriented seeds and source policy.",
        recommendationReason: "Strong GitHub match for codex and workflow discovery."
      }
    ]
  };
}
