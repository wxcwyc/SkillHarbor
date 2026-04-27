import type { MemoryDatabase } from "../db/client";

export function refreshRankings(db: MemoryDatabase) {
  const countByTopic: Record<string, number> = {};
  const topTitlesByTopic: Record<string, string[]> = {};

  for (const item of db.listItems()) {
    countByTopic[item.topicKey] = (countByTopic[item.topicKey] ?? 0) + 1;
    topTitlesByTopic[item.topicKey] = topTitlesByTopic[item.topicKey] ?? [];
    topTitlesByTopic[item.topicKey].push(item.title);
  }

  const cache = {
    generatedAt: new Date().toISOString(),
    countByTopic,
    topTitlesByTopic
  };

  db.setRankingCache(cache);
  return cache;
}
