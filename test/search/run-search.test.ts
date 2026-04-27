import { describe, expect, test } from "vitest";

import { createMemoryDatabase, makeSource, makeTopic } from "../../src/db/client";
import { runSearch } from "../../src/search/run-search";

describe("runSearch", () => {
  test("executes recall, agent exploration, reranking, and persists run records", async () => {
    const db = createMemoryDatabase();

    db.insertSource(
      makeSource({
        key: "github",
        name: "GitHub",
        type: "project"
      })
    );
    db.insertTopic(
      makeTopic({
        key: "skill",
        name: "Skills"
      })
    );

    const result = await runSearch({
      db,
      query: "找好用的 codex skill",
      topic: "skill"
    });

    expect(result.query.text).toBe("找好用的 codex skill");
    expect(result.run.agentType).toBe("github-discovery");
    expect(result.results.length).toBeGreaterThan(0);
    expect(result.results[0]?.summary).toBeTruthy();
    expect(db.listQueries()).toHaveLength(1);
    expect(db.listAgentRuns()).toHaveLength(1);
    expect(db.listItems().length).toBeGreaterThan(0);
  });
});
