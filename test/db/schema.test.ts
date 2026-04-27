import { describe, expect, test } from "vitest";

import {
  createMemoryDatabase,
  makeAgentRun,
  makeItem,
  makeQuery,
  makeSkillCandidate,
  makeSource,
  makeTopic
} from "../../src/db/client";

describe("memory database schema", () => {
  test("stores and retrieves core entities", () => {
    const db = createMemoryDatabase();

    const source = makeSource({
      key: "github",
      name: "GitHub",
      type: "project"
    });
    const topic = makeTopic({
      key: "skill",
      name: "Skills"
    });
    const query = makeQuery({
      text: "找好用的 codex skill",
      topicKey: topic.key
    });
    const item = makeItem({
      sourceKey: source.key,
      topicKey: topic.key,
      title: "Codex Skill Collection",
      url: "https://example.com/skill"
    });
    const run = makeAgentRun({
      queryId: query.id,
      topicKey: topic.key,
      agentType: "github-discovery"
    });
    const candidate = makeSkillCandidate({
      itemId: item.id,
      title: "GitHub Skill Discovery Gap"
    });

    db.insertSource(source);
    db.insertTopic(topic);
    db.insertQuery(query);
    db.insertItem(item);
    db.insertAgentRun(run);
    db.insertSkillCandidate(candidate);

    expect(db.listSources()).toEqual([source]);
    expect(db.listTopics()).toEqual([topic]);
    expect(db.listQueries()).toEqual([query]);
    expect(db.listItems()).toEqual([item]);
    expect(db.listAgentRuns()).toEqual([run]);
    expect(db.listSkillCandidates()).toEqual([candidate]);
  });
});
