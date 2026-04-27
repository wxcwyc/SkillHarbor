import { afterEach, describe, expect, test, vi } from "vitest";

import { analyzeGithubOpenSourceProject } from "../../src/agents/github-open-source-analysis";

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe("github-open-source-analysis agent", () => {
  test("collects repo evidence and returns structured detail", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          full_name: "msitarzewski/agency-agents",
          html_url: "https://github.com/msitarzewski/agency-agents",
          description: "Multi-agent orchestration toolkit",
          stargazers_count: 1200,
          language: "TypeScript",
          default_branch: "main"
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          content: Buffer.from(
            "# Agency Agents\n\n<div align=\"center\">\n<img src=\"./logo.png\" />\n<a href=\"https://trendshift.io/repositories/1\">badge</a>\n</div>\n\nMulti-agent runtime for real workflows.\n\n## Install\n\n```bash\npnpm install\npnpm dev\n```"
          ).toString("base64"),
          encoding: "base64"
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ([
          { name: "package.json", type: "file" },
          { name: "README.md", type: "file" },
          { name: "src", type: "dir" }
        ])
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          content: Buffer.from(
            JSON.stringify({
              name: "agency-agents",
              scripts: { dev: "tsx src/index.ts" }
            })
          ).toString("base64"),
          encoding: "base64"
        })
      }) as typeof fetch;

    const detail = await analyzeGithubOpenSourceProject("msitarzewski/agency-agents");

    expect(detail.id).toBe("github:msitarzewski/agency-agents");
    expect(detail.quickStart).toContain("pnpm install");
    expect(detail.evidence.some((entry) => entry.includes("Multi-agent orchestration toolkit"))).toBe(true);
    expect(detail.evidence.some((entry) => entry.includes("trendshift.io"))).toBe(false);
    expect(detail.evidence.some((entry) => entry.includes("<img"))).toBe(false);
    expect(detail.evidence.some((entry) => entry.includes("Multi-agent runtime for real workflows."))).toBe(true);
    expect(detail.projectIdeas.length).toBeGreaterThan(0);
    expect(detail.analysisSource).toBe("fallback");
    expect(detail.valueProposition).toContain("Multi-agent orchestration toolkit");
    expect(detail.reasonsToWatch.some((entry) => entry.includes("package.json"))).toBe(true);
  });
});
