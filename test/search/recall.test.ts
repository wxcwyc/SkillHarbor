import { describe, expect, test } from "vitest";

import { runBaselineRecall } from "../../src/search/recall";
import type { RecallCandidate } from "../../src/search/recall";

describe("runBaselineRecall", () => {
  test("recalls candidates for a Chinese query", () => {
    const candidates: RecallCandidate[] = [
      {
        id: "1",
        title: "Codex Skill Collection",
        description: "Useful codex workflow and agent skills",
        topic: "skill",
        tags: ["codex", "skill", "agent"]
      },
      {
        id: "2",
        title: "Video Automation Weekly",
        description: "YouTube automation and creators",
        topic: "video",
        tags: ["youtube", "video"]
      }
    ];

    const results = runBaselineRecall("找好用的 codex skill", candidates);

    expect(results).toHaveLength(1);
    expect(results[0]?.id).toBe("1");
  });

  test("sorts stronger matches ahead of weaker matches", () => {
    const candidates: RecallCandidate[] = [
      {
        id: "1",
        title: "Agent Workflow Catalog",
        description: "Workflow tools and references",
        topic: "skill",
        tags: ["workflow"]
      },
      {
        id: "2",
        title: "Codex Agent Workflow Catalog",
        description: "Codex skill workflow automation references",
        topic: "skill",
        tags: ["codex", "agent", "workflow"]
      }
    ];

    const results = runBaselineRecall("codex agent workflow", candidates);

    expect(results.map((result) => result.id)).toEqual(["2", "1"]);
  });
});
