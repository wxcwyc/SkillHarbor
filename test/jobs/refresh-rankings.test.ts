import { describe, expect, test } from "vitest";

import {
  createMemoryDatabase,
  makeItem,
  makeSource,
  makeTopic
} from "../../src/db/client";
import { refreshDefaultSources } from "../../src/jobs/refresh-default-sources";
import { refreshRankings } from "../../src/jobs/refresh-rankings";

describe("background refresh jobs", () => {
  test("refreshes default sources into storage", () => {
    const db = createMemoryDatabase();

    refreshDefaultSources(db);

    expect(db.listSources().length).toBeGreaterThan(0);
    expect(db.listSources().some((source) => source.key === "github-skills")).toBe(
      true
    );
  });

  test("builds lightweight ranking cache", () => {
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
    db.insertItem(
      makeItem({
        sourceKey: "github",
        topicKey: "skill",
        title: "Codex Skill Collection",
        url: "https://example.com/skill-1"
      })
    );
    db.insertItem(
      makeItem({
        sourceKey: "github",
        topicKey: "skill",
        title: "Agent Workflow Notes",
        url: "https://example.com/skill-2"
      })
    );

    const cache = refreshRankings(db);

    expect(cache.generatedAt).toBeTruthy();
    expect(cache.countByTopic.skill).toBe(2);
    expect(cache.topTitlesByTopic.skill).toContain("Codex Skill Collection");
  });
});
