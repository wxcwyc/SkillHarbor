import { describe, expect, test } from "vitest";

import { buildChineseSummary } from "../../src/llm/summarize";
import { rerankCandidates } from "../../src/llm/rerank";

describe("llm reranking", () => {
  test("builds Chinese summary fields", () => {
    const result = buildChineseSummary({
      title: "Codex Skill Collection",
      source: "github",
      description: "Useful codex workflow and agent skills"
    });

    expect(result.summary).toContain("Codex Skill Collection");
    expect(result.useCases.length).toBeGreaterThan(0);
    expect(result.recommendationReason.length).toBeGreaterThan(0);
  });

  test("reranks results with Chinese explanation fields", async () => {
    const results = await rerankCandidates(
      "找好用的 codex skill",
      [
        {
          id: "1",
          title: "通用自动化工具",
          source: "github",
          description: "通用自动化",
          score: 4
        },
        {
          id: "2",
          title: "Codex Skill Collection",
          source: "github",
          description: "Useful codex workflow and agent skills",
          score: 3
        }
      ],
      {
        connection: {
          provider: "openai",
          authType: "codex-oauth",
          state: "missing",
          model: "gpt-5.4",
          baseUrl: "https://example.com/v1/chat/completions",
          headers: {}
        }
      }
    );

    expect(results[0]?.id).toBe("2");
    expect(results[0]?.summary).toContain("Codex Skill Collection");
    expect(results[0]?.recommendationReason).toContain("codex");
    expect(results[0]?.useCases.length).toBeGreaterThan(0);
  });
});
