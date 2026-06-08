import type { YoutubeCompositionPlan } from "./composer-types";

export type YoutubeCompositionPlanRecord = {
  id: string;
  videoId: string;
  plan: YoutubeCompositionPlan;
  version: number;
  createdAt: string;
};

type ComposeStore = {
  upsert: (videoId: string, plan: YoutubeCompositionPlan) => Promise<{ id: string; version: number }>;
  getLatest: (videoId: string) => Promise<YoutubeCompositionPlanRecord | null>;
};

const inMemoryStore = new Map<string, YoutubeCompositionPlanRecord>();

const defaultStore: ComposeStore = {
  async upsert(videoId, plan) {
    const existing = inMemoryStore.get(videoId);
    const version = existing ? existing.version + 1 : 1;
    const record: YoutubeCompositionPlanRecord = {
      id: plan.id,
      videoId,
      plan,
      version,
      createdAt: new Date().toISOString()
    };
    inMemoryStore.set(videoId, record);
    return { id: record.id, version };
  },
  async getLatest(videoId) {
    return inMemoryStore.get(videoId) ?? null;
  }
};

export async function upsertCompositionPlan(
  videoId: string,
  plan: YoutubeCompositionPlan,
  store: ComposeStore = defaultStore
): Promise<{ id: string; version: number }> {
  return store.upsert(videoId, plan);
}

export async function getLatestCompositionPlan(
  videoId: string,
  store: ComposeStore = defaultStore
): Promise<YoutubeCompositionPlanRecord | null> {
  return store.getLatest(videoId);
}

export function __resetComposeStoreForTests(): void {
  inMemoryStore.clear();
}
