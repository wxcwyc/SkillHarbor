import { afterEach, describe, expect, test, vi } from "vitest";

import { runGithubDiscovery } from "../../src/agents/github-discovery";

const originalFetch = global.fetch;

describe("github discovery live adapter", () => {
  afterEach(() => {
    global.fetch = originalFetch;
    delete process.env.SKILLHARBOR_ENABLE_LIVE_GITHUB;
    delete process.env.GITHUB_TOKEN;
    vi.restoreAllMocks();
  });

  test("maps GitHub search API results into discovery items", async () => {
    process.env.SKILLHARBOR_ENABLE_LIVE_GITHUB = "1";
    process.env.GITHUB_TOKEN = "demo-token";

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        items: [
          {
            full_name: "demo/codex-skills",
            html_url: "https://github.com/demo/codex-skills",
            description: "Useful codex workflow skills",
            stargazers_count: 3210
          }
        ]
      })
    }) as typeof fetch;

    const result = await runGithubDiscovery({
      topic: "skill",
      goal: "Find useful codex skills",
      querySeeds: ["codex skill"],
      sourcePolicy: ["github"],
      budget: {
        maxSearches: 3,
        maxCandidates: 5
      }
    });

    expect(result.items[0]).toMatchObject({
      source: "github",
      title: "demo/codex-skills",
      link: "https://github.com/demo/codex-skills"
    });
    expect(result.items[0]?.metrics.stars).toBe(3210);
  });
});
