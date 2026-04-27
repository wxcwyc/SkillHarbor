import type { DiscoveryTopic, NormalizedSource } from "./types";

type GithubSourceInput = {
  key: string;
  name: string;
  description: string;
  query: string;
  topic: DiscoveryTopic;
};

export function normalizeGithubSource(
  input: GithubSourceInput
): NormalizedSource {
  return {
    key: input.key,
    name: input.name,
    type: "github",
    topic: input.topic,
    description: input.description,
    config: {
      query: input.query
    }
  };
}
