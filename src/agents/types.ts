export type AgentTopic =
  | "skill"
  | "project"
  | "video"
  | "agent"
  | "automation";

export type DiscoveryAgentInput = {
  topic: AgentTopic;
  goal: string;
  querySeeds: string[];
  sourcePolicy: string[];
  budget: {
    maxSearches: number;
    maxCandidates: number;
  };
};

export type DiscoveryAgentItem = {
  title: string;
  type: string;
  source: string;
  link: string;
  metrics: Record<string, number>;
  evidenceSummary: string;
  recommendationReason: string;
};

export type DiscoveryAgentResult = {
  agentType: string;
  topic: AgentTopic;
  budget: DiscoveryAgentInput["budget"];
  items: DiscoveryAgentItem[];
};
