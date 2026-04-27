export type SessionReferenceSnapshot = {
  lastUrl?: string;
  lastGithubRepoUrl?: string;
};

export type SessionReferenceStore = {
  observeFromMessage: (sessionId: string, message: string) => SessionReferenceSnapshot;
  recall: (sessionId: string) => SessionReferenceSnapshot;
};

const URL_PATTERN = /https?:\/\/[^\s)]+/gi;
const GITHUB_REPO_URL_PATTERN = /https?:\/\/(?:www\.)?github\.com\/[^/\s]+\/[^/\s#?]+/i;

function normalizeUrl(raw: string) {
  return raw.replace(/[),.;:!?]+$/g, "");
}

function extractFirstUrl(message: string) {
  const matched = message.match(URL_PATTERN)?.[0];
  return matched ? normalizeUrl(matched) : undefined;
}

function extractGithubRepoUrl(message: string) {
  const matched = message.match(GITHUB_REPO_URL_PATTERN)?.[0];
  return matched ? normalizeUrl(matched) : undefined;
}

export function createInMemorySessionReferenceStore(params?: {
  maxSessions?: number;
}): SessionReferenceStore {
  const maxSessions = Math.max(32, params?.maxSessions ?? 256);
  const records = new Map<string, SessionReferenceSnapshot>();

  const touch = (sessionId: string, snapshot: SessionReferenceSnapshot) => {
    records.delete(sessionId);
    records.set(sessionId, snapshot);

    if (records.size <= maxSessions) {
      return;
    }

    const first = records.keys().next().value;
    if (first) {
      records.delete(first);
    }
  };

  return {
    observeFromMessage(sessionId, message) {
      const existing = records.get(sessionId) ?? {};
      const next: SessionReferenceSnapshot = {
        ...existing
      };

      const explicitUrl = extractFirstUrl(message);
      if (explicitUrl) {
        next.lastUrl = explicitUrl;
      }

      const githubRepoUrl = extractGithubRepoUrl(message);
      if (githubRepoUrl) {
        next.lastGithubRepoUrl = githubRepoUrl;
        next.lastUrl = githubRepoUrl;
      }

      touch(sessionId, next);
      return next;
    },
    recall(sessionId) {
      return records.get(sessionId) ?? {};
    }
  };
}

let sharedSessionReferenceStore: SessionReferenceStore | undefined;

export function getSharedSessionReferenceStore() {
  if (!sharedSessionReferenceStore) {
    sharedSessionReferenceStore = createInMemorySessionReferenceStore();
  }

  return sharedSessionReferenceStore;
}
