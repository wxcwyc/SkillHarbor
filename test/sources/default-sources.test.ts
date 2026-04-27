import { describe, expect, test } from "vitest";

import { getDefaultSourcesByTopic } from "../../src/sources/default-sources";
import { normalizeGithubSource } from "../../src/sources/github";

describe("default sources", () => {
  test("returns built-in sources for a topic", () => {
    const sources = getDefaultSourcesByTopic("skill");

    expect(sources.length).toBeGreaterThan(0);
    expect(sources.some((source) => source.type === "github")).toBe(true);
  });

  test("normalizes a github source into the shared adapter shape", () => {
    const source = normalizeGithubSource({
      key: "github-skills",
      name: "GitHub Skills",
      description: "Discover codex and agent skills",
      query: "codex skill agent",
      topic: "skill"
    });

    expect(source).toEqual({
      key: "github-skills",
      name: "GitHub Skills",
      type: "github",
      topic: "skill",
      description: "Discover codex and agent skills",
      config: {
        query: "codex skill agent"
      }
    });
  });
});
