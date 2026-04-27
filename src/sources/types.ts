export type DiscoveryTopic =
  | "skill"
  | "project"
  | "video"
  | "agent"
  | "automation";

export type SourceAdapterType = "github" | "youtube" | "rss" | "awesome";

export type NormalizedSource = {
  key: string;
  name: string;
  type: SourceAdapterType;
  topic: DiscoveryTopic;
  description: string;
  config: Record<string, string>;
};
