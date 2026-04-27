import { afterEach, describe, expect, test, vi } from "vitest";

import {
  buildGithubDetailSourceMaterial,
  fetchGithubDetailContext
} from "../../src/discovery/github-detail-context";

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe("github detail context", () => {
  test("fetches readme, root files, and key entry files", async () => {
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
          content: Buffer.from("# Agency Agents\n\nRun multi-agent workflows.").toString("base64"),
          encoding: "base64"
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ([
          { name: "package.json", type: "file" },
          { name: "README.md", type: "file" },
          { name: "src", type: "dir" },
          { name: "docker-compose.yml", type: "file" }
        ])
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          content: Buffer.from(
            JSON.stringify({
              name: "agency-agents",
              scripts: {
                dev: "tsx src/index.ts"
              }
            })
          ).toString("base64"),
          encoding: "base64"
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          content: Buffer.from("services:\n  app:\n    image: agency-agents").toString("base64"),
          encoding: "base64"
        })
      }) as typeof fetch;

    const context = await fetchGithubDetailContext("msitarzewski/agency-agents");

    expect(context.repo.full_name).toBe("msitarzewski/agency-agents");
    expect(context.readmeText).toContain("Run multi-agent workflows");
    expect(context.rootFiles).toContain("package.json");
    expect(context.keyFiles.map((file) => file.path)).toEqual([
      "package.json",
      "docker-compose.yml"
    ]);

    const material = buildGithubDetailSourceMaterial(context);
    expect(material).toContain("Root files: package.json, README.md, src, docker-compose.yml");
    expect(material).toContain("Key file package.json");
    expect(material).toContain("\"agency-agents\"");
  });
});
