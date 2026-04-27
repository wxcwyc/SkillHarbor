import type { DiscoveryTopic, NormalizedSource } from "./types";

type YoutubeSourceInput = {
  key: string;
  name: string;
  description: string;
  query: string;
  topic: DiscoveryTopic;
};

export function normalizeYoutubeSource(
  input: YoutubeSourceInput
): NormalizedSource {
  return {
    key: input.key,
    name: input.name,
    type: "youtube",
    topic: input.topic,
    description: input.description,
    config: {
      query: input.query
    }
  };
}
