import { createHash } from "node:crypto";

import { makeAssistantMemory, type Database } from "../db/client";
import { getSharedDatabase } from "../db/shared";
import { loadAssistantMemoryProfile, type AssistantMemoryProfile } from "./memory-profile";

export type AssistantMemorySnapshot = {
  key: string;
  content: string;
  tags: string[];
  score: number;
  updatedAt: string;
};

export type AssistantMemoryObserveOptions = {
  matchedSkillId?: string;
  agentType?: string;
};

export type AssistantMemoryStore = {
  observeFromMessage: (message: string, options?: AssistantMemoryObserveOptions) => void;
  recall: (options?: number | {
    limit?: number;
    query?: string;
  }) => AssistantMemorySnapshot[];
  forgetByKeys?: (keys: string[]) => number;
  clearAll?: () => number;
};

function normalizeWhitespace(input: string) {
  return input.replace(/\s+/g, " ").trim();
}

function keyByText(prefix: string, text: string) {
  const hash = createHash("sha256").update(text).digest("hex").slice(0, 20);
  return `${prefix}:${hash}`;
}

function extractExplicitMemories(
  message: string,
  profile: AssistantMemoryProfile
) {
  const trimmed = message.trim();
  const entries: Array<{
    key: string;
    content: string;
    tags: string[];
    score: number;
    memoryType: "explicit" | "profile";
  }> = [];

  const rememberMatch = trimmed.match(profile.explicitRememberPattern);
  if (rememberMatch?.[1]) {
    const content = normalizeWhitespace(rememberMatch[1]);
    if (content) {
      entries.push({
        key: keyByText("explicit", content.toLowerCase()),
        content,
        tags: ["user-explicit"],
        score: 10,
        memoryType: "explicit"
      });
    }
  }

  const nameMatch = trimmed.match(profile.namePattern);
  if (nameMatch?.[1]) {
    const name = normalizeWhitespace(nameMatch[1]);
    entries.push({
      key: "profile:name",
      content: `用户名字是${name}`,
      tags: ["profile", "name"],
      score: 12,
      memoryType: "profile"
    });
  }

  const styleMatch = trimmed.match(profile.preferredNamePattern);
  if (styleMatch?.[1]) {
    const nickname = normalizeWhitespace(styleMatch[1]);
    entries.push({
      key: "profile:preferred_name",
      content: `用户偏好被称呼为${nickname}`,
      tags: ["profile", "name"],
      score: 12,
      memoryType: "profile"
    });
  }

  return entries;
}

function isClearMemoryCommand(message: string, profile: AssistantMemoryProfile) {
  return profile.clearMemoryPattern.test(message);
}

function extractForgetTarget(message: string, profile: AssistantMemoryProfile) {
  const matched = message.match(profile.forgetPattern);
  if (!matched?.[1]) {
    return undefined;
  }

  const target = normalizeWhitespace(matched[1]).replace(/[。!！?？]+$/g, "");
  if (!target || profile.forgetAllPattern.test(target)) {
    return "__all__";
  }

  return target;
}

function tokenizeText(input: string) {
  const normalized = normalizeWhitespace(input).toLowerCase();
  if (!normalized) {
    return [];
  }

  const tokens = new Set<string>();
  const urls = normalized.match(/https?:\/\/[^\s)]+/g) ?? [];
  const chineseChunks = normalized.match(/[\u4e00-\u9fa5]{2,}/g) ?? [];
  const words = normalized.match(/[a-z0-9][a-z0-9_-]{1,}/g) ?? [];
  for (const token of [...urls, ...chineseChunks, ...words]) {
    if (token.length < 2) {
      continue;
    }
    tokens.add(token);
  }

  for (const chunk of chineseChunks) {
    const maxSize = Math.min(4, chunk.length);
    for (let size = 2; size <= maxSize; size += 1) {
      for (let index = 0; index <= chunk.length - size; index += 1) {
        tokens.add(chunk.slice(index, index + size));
      }
    }
  }

  return Array.from(tokens);
}

function toSnapshot(memory: ReturnType<Database["listAssistantMemories"]>[number]) {
  return {
    key: memory.memoryKey,
    content: memory.content,
    tags: memory.tags,
    score: memory.score,
    updatedAt: memory.updatedAt
  } satisfies AssistantMemorySnapshot;
}

function computeRelevanceScore(memory: AssistantMemorySnapshot, queryTokens: string[]) {
  if (queryTokens.length === 0) {
    return 0;
  }

  const content = normalizeWhitespace(memory.content).toLowerCase();
  const key = memory.key.toLowerCase();
  const tags = memory.tags.map((tag) => tag.toLowerCase());

  let score = 0;
  for (const token of queryTokens) {
    if (content.includes(token)) {
      score += token.startsWith("http") ? 8 : token.length >= 6 ? 4 : 3;
      continue;
    }

    if (key.includes(token)) {
      score += 2;
      continue;
    }

    if (tags.some((tag) => tag.includes(token))) {
      score += 1;
    }
  }

  return score;
}

function allowlistMatch(allowlist: string[], candidate: string | undefined) {
  if (allowlist.length === 0) {
    return true;
  }

  if (!candidate?.trim()) {
    return false;
  }

  const normalizedCandidate = candidate.trim().toLowerCase();
  return allowlist.some((entry) => entry.trim().toLowerCase() === normalizedCandidate);
}

function isMemoryWriteAllowed(params: {
  memoryType: "explicit" | "profile";
  profile: AssistantMemoryProfile;
  observeOptions?: AssistantMemoryObserveOptions;
}) {
  const skillAllowlist =
    params.memoryType === "explicit"
      ? params.profile.explicitAllowedSkillIds
      : params.profile.profileAllowedSkillIds;
  const agentAllowlist =
    params.memoryType === "explicit"
      ? params.profile.explicitAllowedAgentTypes
      : params.profile.profileAllowedAgentTypes;

  return (
    allowlistMatch(skillAllowlist, params.observeOptions?.matchedSkillId) &&
    allowlistMatch(agentAllowlist, params.observeOptions?.agentType)
  );
}

export function createAssistantMemoryStore(
  db: Database,
  options?: {
    profile?: AssistantMemoryProfile;
  }
): AssistantMemoryStore {
  const profile = options?.profile ?? loadAssistantMemoryProfile();

  return {
    observeFromMessage(message, observeOptions) {
      const normalizedMessage = normalizeWhitespace(message);
      if (!normalizedMessage) {
        return;
      }

      if (isClearMemoryCommand(normalizedMessage, profile)) {
        db.clearAssistantMemories();
        return;
      }

      const forgetTarget = extractForgetTarget(normalizedMessage, profile);
      if (forgetTarget) {
        if (forgetTarget === "__all__") {
          db.clearAssistantMemories();
          return;
        }

        const normalizedTarget = forgetTarget.toLowerCase();
        const keys = db
          .listAssistantMemories(profile.forgetScanLimit)
          .filter((memory) => {
            const key = memory.memoryKey.toLowerCase();
            const content = normalizeWhitespace(memory.content).toLowerCase();
            const tags = (memory.tags ?? []).map((tag) => tag.toLowerCase());

            return (
              key === normalizedTarget ||
              key.includes(normalizedTarget) ||
              content.includes(normalizedTarget) ||
              tags.some((tag) => tag.includes(normalizedTarget))
            );
          })
          .map((memory) => memory.memoryKey);

        db.deleteAssistantMemoriesByKeys(keys);
        return;
      }

      for (const memory of extractExplicitMemories(message, profile)) {
        if (!isMemoryWriteAllowed({
          memoryType: memory.memoryType,
          profile,
          observeOptions
        })) {
          continue;
        }

        db.upsertAssistantMemory(
          makeAssistantMemory({
            scope: "global",
            memoryKey: memory.key,
            content: memory.content,
            tags: memory.tags,
            score: memory.score
          })
        );
      }
    },
    recall(options) {
      const defaultLimit = profile.recallDefaultLimit;
      const limit =
        typeof options === "number"
          ? options
          : typeof options?.limit === "number"
            ? options.limit
            : defaultLimit;
      const query = typeof options === "object" ? options.query : undefined;
      const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : defaultLimit;
      const scanSize = Math.max(
        safeLimit * profile.recallScanMultiplier,
        profile.recallMinScan
      );
      const memories = db.listAssistantMemories(scanSize).map(toSnapshot);

      const queryTokens = query ? tokenizeText(query) : [];
      if (queryTokens.length === 0) {
        return memories.slice(0, safeLimit);
      }

      const ranked = memories
        .map((memory) => ({
          memory,
          relevance: computeRelevanceScore(memory, queryTokens)
        }))
        .sort((left, right) => {
          if (right.relevance !== left.relevance) {
            return right.relevance - left.relevance;
          }
          if (right.memory.score !== left.memory.score) {
            return right.memory.score - left.memory.score;
          }
          return right.memory.updatedAt.localeCompare(left.memory.updatedAt);
        });

      if (ranked[0]?.relevance === 0) {
        return memories.slice(0, safeLimit);
      }

      return ranked.slice(0, safeLimit).map((entry) => entry.memory);
    },
    forgetByKeys(keys) {
      const normalizedKeys = Array.from(
        new Set(keys.map((value) => value.trim()).filter((value) => value.length > 0))
      );
      if (normalizedKeys.length === 0) {
        return 0;
      }

      return db.deleteAssistantMemoriesByKeys(normalizedKeys);
    },
    clearAll() {
      return db.clearAssistantMemories();
    }
  };
}

let sharedAssistantMemoryStore: AssistantMemoryStore | undefined;

export function getSharedAssistantMemoryStore() {
  if (!sharedAssistantMemoryStore) {
    sharedAssistantMemoryStore = createAssistantMemoryStore(getSharedDatabase());
  }

  return sharedAssistantMemoryStore;
}

export function clearSharedAssistantMemoryStoreForTests() {
  sharedAssistantMemoryStore = undefined;
}
