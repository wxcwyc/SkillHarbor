import type { DiscoveryTopic, NormalizedSource } from "./types";

type RssSourceInput = {
  key: string;
  name: string;
  description: string;
  url: string;
  topic: DiscoveryTopic;
};

export function normalizeRssSource(input: RssSourceInput): NormalizedSource {
  return {
    key: input.key,
    name: input.name,
    type: "rss",
    topic: input.topic,
    description: input.description,
    config: {
      url: input.url
    }
  };
}
