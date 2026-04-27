import type { DiscoveryCard } from "../discovery/types";

export type LeaderboardSnapshot = {
  kind: "leaderboard_snapshot";
  capturedAt: string;
  github: {
    daily: DiscoveryCard[];
    weekly: DiscoveryCard[];
    monthly: DiscoveryCard[];
  };
  youtube: {
    hot: DiscoveryCard[];
  };
};
