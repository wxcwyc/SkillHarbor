import { normalizeAwesomeSource } from "./awesome";
import { normalizeGithubSource } from "./github";
import { normalizeRssSource } from "./rss";
import type { DiscoveryTopic, NormalizedSource } from "./types";
import { normalizeYoutubeSource } from "./youtube";

const DEFAULT_SOURCES: NormalizedSource[] = [
  normalizeGithubSource({
    key: "github-skills",
    name: "GitHub Skills",
    description: "GitHub search for skills and agent workflows",
    query: "codex skill agent workflow",
    topic: "skill"
  }),
  normalizeGithubSource({
    key: "github-projects",
    name: "GitHub Projects",
    description: "GitHub search for promising open-source tooling",
    query: "agent automation open source",
    topic: "project"
  }),
  normalizeYoutubeSource({
    key: "youtube-agent-videos",
    name: "YouTube Agent Videos",
    description: "Video search for agent and workflow content",
    query: "agent workflow automation",
    topic: "video"
  }),
  normalizeAwesomeSource({
    key: "awesome-agents",
    name: "Awesome Agents",
    description: "Curated awesome list for agent ecosystems",
    url: "https://github.com/topics/awesome-agent",
    topic: "agent"
  }),
  normalizeRssSource({
    key: "automation-rss",
    name: "Automation RSS",
    description: "RSS feed for automation and tooling updates",
    url: "https://example.com/automation.xml",
    topic: "automation"
  })
];

export function getDefaultSourcesByTopic(
  topic: DiscoveryTopic
): NormalizedSource[] {
  return DEFAULT_SOURCES.filter((source) => source.topic === topic);
}

export function getAllDefaultSources(): NormalizedSource[] {
  return DEFAULT_SOURCES;
}
