import type { DiscoveryTopic, NormalizedSource } from "./types";

type AwesomeSourceInput = {
  key: string;
  name: string;
  description: string;
  url: string;
  topic: DiscoveryTopic;
};

export function normalizeAwesomeSource(
  input: AwesomeSourceInput
): NormalizedSource {
  return {
    key: input.key,
    name: input.name,
    type: "awesome",
    topic: input.topic,
    description: input.description,
    config: {
      url: input.url
    }
  };
}
