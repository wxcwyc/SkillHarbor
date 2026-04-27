import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type {
  AgentRunRecord,
  AssistantMemoryRecord,
  ChatSessionTurnRecord,
  ChatRuntimeEventRecord,
  ChatRuntimeRunRecord,
  ItemRecord,
  LlmAuthSessionRecord,
  LlmConnectionRecord,
  PreferenceRecord,
  QueryRecord,
  SkillCandidateRecord,
  SourceRecord,
  SourceType,
  TopicRecord
} from "./schema";
import type { ChatRuntimeEventPayload } from "../chat/runtime/types";

function nowIso() {
  return new Date().toISOString();
}

function makeId(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function makeSource(input: {
  key: string;
  name: string;
  type: SourceType;
  url?: string;
}): SourceRecord {
  return {
    id: makeId("src"),
    ...input
  };
}

export function makeTopic(input: {
  key: string;
  name: string;
}): TopicRecord {
  return {
    id: makeId("topic"),
    ...input
  };
}

export function makeQuery(input: {
  text: string;
  topicKey: string;
}): QueryRecord {
  return {
    id: makeId("query"),
    createdAt: nowIso(),
    ...input
  };
}

export function makeItem(input: {
  sourceKey: string;
  topicKey: string;
  title: string;
  url: string;
}): ItemRecord {
  return {
    id: makeId("item"),
    createdAt: nowIso(),
    ...input
  };
}

export function makeAgentRun(input: {
  queryId: string;
  topicKey: string;
  agentType: string;
}): AgentRunRecord {
  return {
    id: makeId("run"),
    status: "queued",
    createdAt: nowIso(),
    ...input
  };
}

export function makeSkillCandidate(input: {
  itemId: string;
  title: string;
}): SkillCandidateRecord {
  return {
    id: makeId("candidate"),
    createdAt: nowIso(),
    ...input
  };
}

export function makeChatRuntimeRun(input: {
  sessionId: string;
  turnMode: ChatRuntimeRunRecord["turnMode"];
  action?: string;
  requiresConfirmation: boolean;
  status?: ChatRuntimeRunRecord["status"];
  resultJson?: string;
  createdAt?: string;
  updatedAt?: string;
  startedAt?: string;
  endedAt?: string;
  error?: string;
}): ChatRuntimeRunRecord {
  const timestamp = nowIso();

  return {
    id: makeId("chat_run"),
    sessionId: input.sessionId,
    turnMode: input.turnMode,
    action: input.action,
    requiresConfirmation: input.requiresConfirmation,
    status: input.status ?? "queued",
    resultJson: input.resultJson,
    createdAt: input.createdAt ?? timestamp,
    updatedAt: input.updatedAt ?? timestamp,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    error: input.error
  };
}

export function makeChatRuntimeEvent(input: {
  runId: string;
  kind: ChatRuntimeEventRecord["kind"];
  message?: string;
  payload?: ChatRuntimeEventPayload;
  createdAt?: string;
}): ChatRuntimeEventRecord {
  return {
    id: makeId("chat_event"),
    runId: input.runId,
    kind: input.kind,
    message: input.message,
    payloadJson: input.payload ? JSON.stringify(input.payload) : undefined,
    createdAt: input.createdAt ?? nowIso()
  };
}

export function makeChatSessionTurn(input: {
  sessionId: string;
  role: ChatSessionTurnRecord["role"];
  content: string;
  createdAt?: string;
}): ChatSessionTurnRecord {
  return {
    id: makeId("chat_turn"),
    sessionId: input.sessionId,
    role: input.role,
    content: input.content,
    createdAt: input.createdAt ?? nowIso()
  };
}

export function makeAssistantMemory(input: {
  scope?: AssistantMemoryRecord["scope"];
  memoryKey: string;
  content: string;
  tags?: string[];
  score?: number;
  updatedAt?: string;
}): AssistantMemoryRecord {
  return {
    id: makeId("mem"),
    scope: input.scope ?? "global",
    memoryKey: input.memoryKey,
    content: input.content,
    tags: input.tags ?? [],
    score: input.score ?? 1,
    updatedAt: input.updatedAt ?? nowIso()
  };
}

export type Database = {
  insertSource(record: SourceRecord): void;
  insertTopic(record: TopicRecord): void;
  insertQuery(record: QueryRecord): void;
  insertItem(record: ItemRecord): void;
  insertAgentRun(record: AgentRunRecord): void;
  insertChatRuntimeRun(record: ChatRuntimeRunRecord): void;
    updateChatRuntimeRun(
      id: string,
      update: Partial<
        Pick<
          ChatRuntimeRunRecord,
        "action" | "status" | "error" | "resultJson" | "startedAt" | "endedAt" | "updatedAt"
      >
    >
  ): ChatRuntimeRunRecord | null;
  getChatRuntimeRun(id: string): ChatRuntimeRunRecord | null;
  listChatRuntimeRuns(): ChatRuntimeRunRecord[];
  insertChatRuntimeEvent(record: ChatRuntimeEventRecord): void;
  listChatRuntimeEventsForRun(runId: string): ChatRuntimeEventRecord[];
  insertChatSessionTurn(record: ChatSessionTurnRecord): void;
  listChatSessionTurns(sessionId: string, limit?: number): ChatSessionTurnRecord[];
  deleteChatSessionTurns(sessionId: string): number;
  clearChatSessionTurns(): number;
  insertSkillCandidate(record: SkillCandidateRecord): void;
  upsertAssistantMemory(record: AssistantMemoryRecord): void;
  listAssistantMemories(limit?: number): AssistantMemoryRecord[];
  deleteAssistantMemoriesByKeys(memoryKeys: string[]): number;
  clearAssistantMemories(): number;
  incrementPreference(record: {
    category: PreferenceRecord["category"];
    value: string;
    amount?: number;
  }): void;
  listPreferences(): PreferenceRecord[];
  upsertLlmConnection(record: LlmConnectionRecord): void;
  listLlmConnections(): LlmConnectionRecord[];
  updateLlmConnection(
    id: string,
    update: Partial<
      Pick<LlmConnectionRecord, "state" | "lastError" | "updatedAt" | "expiresAt">
    >
  ): LlmConnectionRecord | null;
  insertLlmAuthSession(record: LlmAuthSessionRecord): void;
  listLlmAuthSessions(): LlmAuthSessionRecord[];
  consumeLlmAuthSession(id: string): LlmAuthSessionRecord | null;
  listSources(): SourceRecord[];
  listTopics(): TopicRecord[];
  listQueries(): QueryRecord[];
  listItems(): ItemRecord[];
  findTopicByKey(key: string): TopicRecord | null;
  findSourceByKey(key: string): SourceRecord | null;
  listAgentRuns(): AgentRunRecord[];
  listSkillCandidates(): SkillCandidateRecord[];
  setRankingCache(cache: {
    generatedAt: string;
    countByTopic: Record<string, number>;
    topTitlesByTopic: Record<string, string[]>;
  }): void;
  getRankingCache():
    | {
        generatedAt: string;
        countByTopic: Record<string, number>;
        topTitlesByTopic: Record<string, string[]>;
      }
    | null;
};

export type MemoryDatabase = Database;

export function makeLlmConnection(input: {
  id?: string;
  provider?: string;
  authType: LlmConnectionRecord["authType"];
  accountLabel: string;
  state?: LlmConnectionRecord["state"];
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: string;
  scopes?: string[];
  createdAt?: string;
  updatedAt?: string;
  lastError?: string;
}): LlmConnectionRecord {
  const timestamp = nowIso();

  return {
    id: input.id ?? makeId("llm_conn"),
    provider: input.provider ?? "openai",
    authType: input.authType,
    accountLabel: input.accountLabel,
    state: input.state ?? "connected",
    accessToken: input.accessToken ?? "access-token",
    refreshToken: input.refreshToken,
    expiresAt: input.expiresAt,
    scopes: input.scopes ?? ["model:read"],
    createdAt: input.createdAt ?? timestamp,
    updatedAt: input.updatedAt ?? timestamp,
    lastError: input.lastError
  };
}

export function makeLlmAuthSession(input: {
  id?: string;
  provider?: string;
  authType: LlmAuthSessionRecord["authType"];
  state?: LlmAuthSessionRecord["state"];
  verificationUrl?: string;
  code?: string;
  codeVerifier?: string;
  redirectUri?: string;
  mode?: LlmAuthSessionRecord["mode"];
  createdAt?: string;
  updatedAt?: string;
  expiresAt?: string;
  oauthState?: string;
}): LlmAuthSessionRecord {
  const timestamp = nowIso();

  return {
    id: input.id ?? makeId("llm_session"),
    provider: input.provider ?? "openai",
    authType: input.authType,
    state: input.state ?? "missing",
    verificationUrl: input.verificationUrl,
    code: input.code,
    codeVerifier: input.codeVerifier,
    redirectUri: input.redirectUri,
    mode: input.mode,
    createdAt: input.createdAt ?? timestamp,
    updatedAt: input.updatedAt ?? timestamp,
    expiresAt: input.expiresAt,
    oauthState: input.oauthState
  };
}

function createBaseDatabase(): Database {
  const sources: SourceRecord[] = [];
  const topics: TopicRecord[] = [];
  const queries: QueryRecord[] = [];
  const items: ItemRecord[] = [];
  const runs: AgentRunRecord[] = [];
  const chatRuntimeRuns: ChatRuntimeRunRecord[] = [];
  const chatRuntimeEvents: ChatRuntimeEventRecord[] = [];
  const chatSessionTurns: ChatSessionTurnRecord[] = [];
  const candidates: SkillCandidateRecord[] = [];
  const assistantMemories: AssistantMemoryRecord[] = [];
  const preferences: PreferenceRecord[] = [];
  const llmConnections: LlmConnectionRecord[] = [];
  const llmAuthSessions: LlmAuthSessionRecord[] = [];
  let rankingCache:
    | {
        generatedAt: string;
        countByTopic: Record<string, number>;
        topTitlesByTopic: Record<string, string[]>;
      }
    | null = null;

  return {
    insertSource(record: SourceRecord) {
      sources.push(record);
    },
    insertTopic(record: TopicRecord) {
      topics.push(record);
    },
    insertQuery(record: QueryRecord) {
      queries.push(record);
    },
    insertItem(record: ItemRecord) {
      items.push(record);
    },
    insertAgentRun(record: AgentRunRecord) {
      runs.push(record);
    },
    insertChatRuntimeRun(record: ChatRuntimeRunRecord) {
      chatRuntimeRuns.push(record);
    },
    updateChatRuntimeRun(
      id: string,
      update: Partial<
        Pick<ChatRuntimeRunRecord, "status" | "error" | "startedAt" | "endedAt" | "updatedAt">
      >
    ) {
      const run = chatRuntimeRuns.find((record) => record.id === id);
      if (!run) {
        return null;
      }
      Object.assign(run, update);
      return run;
    },
    getChatRuntimeRun(id: string) {
      return chatRuntimeRuns.find((record) => record.id === id) ?? null;
    },
    listChatRuntimeRuns() {
      return chatRuntimeRuns;
    },
    insertChatRuntimeEvent(record: ChatRuntimeEventRecord) {
      chatRuntimeEvents.push(record);
    },
    listChatRuntimeEventsForRun(runId: string) {
      return chatRuntimeEvents.filter((event) => event.runId === runId);
    },
    insertChatSessionTurn(record: ChatSessionTurnRecord) {
      chatSessionTurns.push(record);
    },
    listChatSessionTurns(sessionId: string, limit = 20) {
      const filtered = chatSessionTurns
        .filter((turn) => turn.sessionId === sessionId)
        .sort((left, right) => left.createdAt.localeCompare(right.createdAt));

      if (limit <= 0) {
        return filtered;
      }

      return filtered.slice(-limit);
    },
    deleteChatSessionTurns(sessionId) {
      let removed = 0;
      for (let index = chatSessionTurns.length - 1; index >= 0; index -= 1) {
        if (chatSessionTurns[index]?.sessionId === sessionId) {
          chatSessionTurns.splice(index, 1);
          removed += 1;
        }
      }
      return removed;
    },
    clearChatSessionTurns() {
      const removed = chatSessionTurns.length;
      chatSessionTurns.length = 0;
      return removed;
    },
    insertSkillCandidate(record: SkillCandidateRecord) {
      candidates.push(record);
    },
    upsertAssistantMemory(record: AssistantMemoryRecord) {
      const existingIndex = assistantMemories.findIndex(
        (memory) => memory.scope === record.scope && memory.memoryKey === record.memoryKey
      );
      if (existingIndex >= 0) {
        assistantMemories.splice(existingIndex, 1, record);
        return;
      }
      assistantMemories.push(record);
    },
    listAssistantMemories(limit = 20) {
      const sorted = [...assistantMemories].sort((left, right) => {
        if (right.score !== left.score) {
          return right.score - left.score;
        }
        return right.updatedAt.localeCompare(left.updatedAt);
      });

      if (limit <= 0) {
        return sorted;
      }

      return sorted.slice(0, limit);
    },
    deleteAssistantMemoriesByKeys(memoryKeys) {
      if (!Array.isArray(memoryKeys) || memoryKeys.length === 0) {
        return 0;
      }

      const keySet = new Set(
        memoryKeys
          .map((key) => key.trim())
          .filter((key) => key.length > 0)
      );
      if (keySet.size === 0) {
        return 0;
      }

      let removed = 0;
      for (let index = assistantMemories.length - 1; index >= 0; index -= 1) {
        const memory = assistantMemories[index];
        if (memory && keySet.has(memory.memoryKey)) {
          assistantMemories.splice(index, 1);
          removed += 1;
        }
      }

      return removed;
    },
    clearAssistantMemories() {
      const removed = assistantMemories.length;
      assistantMemories.length = 0;
      return removed;
    },
    incrementPreference(record) {
      const existing = preferences.find(
        (preference) =>
          preference.category === record.category && preference.value === record.value
      );
      if (existing) {
        existing.score += record.amount ?? 1;
        existing.updatedAt = nowIso();
        return;
      }

      preferences.push({
        id: makeId("pref"),
        category: record.category,
        value: record.value,
        score: record.amount ?? 1,
        updatedAt: nowIso()
      });
    },
    listPreferences() {
      return preferences;
    },
    upsertLlmConnection(record: LlmConnectionRecord) {
      const existingIndex = llmConnections.findIndex(
        (connection) => connection.authType === record.authType
      );
      if (existingIndex >= 0) {
        llmConnections.splice(existingIndex, 1, record);
        return;
      }
      llmConnections.push(record);
    },
    listLlmConnections() {
      return llmConnections;
    },
    updateLlmConnection(
      id: string,
      update: Partial<
        Pick<LlmConnectionRecord, "state" | "lastError" | "updatedAt" | "expiresAt">
      >
    ) {
      const connection = llmConnections.find((record) => record.id === id);
      if (!connection) {
        return null;
      }
      Object.assign(connection, update);
      return connection;
    },
    insertLlmAuthSession(record: LlmAuthSessionRecord) {
      llmAuthSessions.push(record);
    },
    listLlmAuthSessions() {
      return llmAuthSessions;
    },
    consumeLlmAuthSession(id: string) {
      const index = llmAuthSessions.findIndex((record) => record.id === id);
      if (index < 0) {
        return null;
      }
      const [session] = llmAuthSessions.splice(index, 1);
      return session ?? null;
    },
    listSources() {
      return sources;
    },
    listTopics() {
      return topics;
    },
    listQueries() {
      return queries;
    },
    listItems() {
      return items;
    },
    findTopicByKey(key: string) {
      return topics.find((topic) => topic.key === key) ?? null;
    },
    findSourceByKey(key: string) {
      return sources.find((source) => source.key === key) ?? null;
    },
    listAgentRuns() {
      return runs;
    },
    listSkillCandidates() {
      return candidates;
    },
    setRankingCache(cache: {
      generatedAt: string;
      countByTopic: Record<string, number>;
      topTitlesByTopic: Record<string, string[]>;
    }) {
      rankingCache = cache;
    },
    getRankingCache() {
      return rankingCache;
    }
  };
}

export function createMemoryDatabase() {
  return createBaseDatabase();
}

function decodeScopes(value: string | null) {
  if (!value) {
    return [];
  }
  try {
    return JSON.parse(value) as string[];
  } catch {
    return [];
  }
}

function parseEventPayload(value: string | null | undefined) {
  if (!value) {
    return undefined;
  }

  try {
    return JSON.parse(value) as ChatRuntimeEventPayload;
  } catch {
    return undefined;
  }
}

export function createSqliteDatabase(path: string): Database {
  mkdirSync(dirname(path), { recursive: true });

  const sqlite = new DatabaseSync(path);
  sqlite.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA synchronous = NORMAL;
  `);

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS llm_connections (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      auth_type TEXT NOT NULL UNIQUE,
      account_label TEXT NOT NULL,
      state TEXT NOT NULL,
      access_token TEXT NOT NULL,
      refresh_token TEXT,
      expires_at TEXT,
      scopes_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_error TEXT
    );

    CREATE TABLE IF NOT EXISTS llm_auth_sessions (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      auth_type TEXT NOT NULL,
      state TEXT NOT NULL,
      verification_url TEXT,
      code TEXT,
      code_verifier TEXT,
      redirect_uri TEXT,
      mode TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      expires_at TEXT,
      oauth_state TEXT
    );

    CREATE TABLE IF NOT EXISTS user_preferences (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      value TEXT NOT NULL,
      score INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(category, value)
    );

    CREATE TABLE IF NOT EXISTS chat_runtime_runs (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      turn_mode TEXT NOT NULL,
      action TEXT,
      requires_confirmation INTEGER NOT NULL,
      status TEXT NOT NULL,
      result_json TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      started_at TEXT,
      ended_at TEXT
    );

    CREATE TABLE IF NOT EXISTS chat_runtime_events (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      message TEXT,
      payload_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_session_turns (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assistant_memories (
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL,
      memory_key TEXT NOT NULL,
      content TEXT NOT NULL,
      tags_json TEXT NOT NULL,
      score INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(scope, memory_key)
    );
  `);

  try {
    sqlite.exec(`ALTER TABLE chat_runtime_runs ADD COLUMN result_json TEXT;`);
  } catch {
    // Column already exists.
  }

  try {
    sqlite.exec(`ALTER TABLE chat_runtime_events ADD COLUMN payload_json TEXT;`);
  } catch {
    // Column already exists.
  }

  const base = createBaseDatabase();

  return {
    ...base,
    upsertLlmConnection(record) {
      sqlite
        .prepare(
          `
          INSERT INTO llm_connections (
            id, provider, auth_type, account_label, state, access_token,
            refresh_token, expires_at, scopes_json, created_at, updated_at, last_error
          ) VALUES (
            $id, $provider, $authType, $accountLabel, $state, $accessToken,
            $refreshToken, $expiresAt, $scopesJson, $createdAt, $updatedAt, $lastError
          )
          ON CONFLICT(auth_type) DO UPDATE SET
            id = excluded.id,
            provider = excluded.provider,
            account_label = excluded.account_label,
            state = excluded.state,
            access_token = excluded.access_token,
            refresh_token = excluded.refresh_token,
            expires_at = excluded.expires_at,
            scopes_json = excluded.scopes_json,
            created_at = excluded.created_at,
            updated_at = excluded.updated_at,
            last_error = excluded.last_error
        `
        )
        .run({
          $id: record.id,
          $provider: record.provider,
          $authType: record.authType,
          $accountLabel: record.accountLabel,
          $state: record.state,
          $accessToken: record.accessToken,
          $refreshToken: record.refreshToken ?? null,
          $expiresAt: record.expiresAt ?? null,
          $scopesJson: JSON.stringify(record.scopes),
          $createdAt: record.createdAt,
          $updatedAt: record.updatedAt,
          $lastError: record.lastError ?? null
        });
    },
    listLlmConnections() {
      const rows = sqlite
        .prepare(
          `
          SELECT
            id,
            provider,
            auth_type,
            account_label,
            state,
            access_token,
            refresh_token,
            expires_at,
            scopes_json,
            created_at,
            updated_at,
            last_error
          FROM llm_connections
          ORDER BY created_at ASC
        `
        )
        .all() as Array<Record<string, string | null>>;

      return rows.map((row) => ({
        id: row.id ?? "",
        provider: row.provider ?? "openai",
        authType: (row.auth_type ?? "codex-oauth") as LlmConnectionRecord["authType"],
        accountLabel: row.account_label ?? "",
        state: (row.state ?? "missing") as LlmConnectionRecord["state"],
        accessToken: row.access_token ?? "",
        refreshToken: row.refresh_token ?? undefined,
        expiresAt: row.expires_at ?? undefined,
        scopes: decodeScopes(row.scopes_json),
        createdAt: row.created_at ?? nowIso(),
        updatedAt: row.updated_at ?? nowIso(),
        lastError: row.last_error ?? undefined
      }));
    },
    updateLlmConnection(id, update) {
      const existing = this.listLlmConnections().find((record) => record.id === id);
      if (!existing) {
        return null;
      }

      const next = {
        ...existing,
        ...update
      };

      this.upsertLlmConnection(next);
      return next;
    },
    insertLlmAuthSession(record) {
      sqlite
        .prepare(
          `
          INSERT INTO llm_auth_sessions (
            id, provider, auth_type, state, verification_url, code, code_verifier,
            redirect_uri, mode, created_at, updated_at, expires_at, oauth_state
          ) VALUES (
            $id, $provider, $authType, $state, $verificationUrl, $code, $codeVerifier,
            $redirectUri, $mode, $createdAt, $updatedAt, $expiresAt, $oauthState
          )
        `
        )
        .run({
          $id: record.id,
          $provider: record.provider,
          $authType: record.authType,
          $state: record.state,
          $verificationUrl: record.verificationUrl ?? null,
          $code: record.code ?? null,
          $codeVerifier: record.codeVerifier ?? null,
          $redirectUri: record.redirectUri ?? null,
          $mode: record.mode ?? null,
          $createdAt: record.createdAt,
          $updatedAt: record.updatedAt,
          $expiresAt: record.expiresAt ?? null,
          $oauthState: record.oauthState ?? null
        });
    },
    incrementPreference(record) {
      const now = nowIso();
      const existing = sqlite
        .prepare(
          `
          SELECT id, score
          FROM user_preferences
          WHERE category = ? AND value = ?
        `
        )
        .get(record.category, record.value) as { id: string; score: number } | undefined;

      if (existing) {
        sqlite
          .prepare(
            `
            UPDATE user_preferences
            SET score = ?, updated_at = ?
            WHERE id = ?
          `
          )
          .run(existing.score + (record.amount ?? 1), now, existing.id);
        return;
      }

      sqlite
        .prepare(
          `
          INSERT INTO user_preferences (
            id, category, value, score, updated_at
          ) VALUES (
            $id, $category, $value, $score, $updatedAt
          )
        `
        )
        .run({
          $id: makeId("pref"),
          $category: record.category,
          $value: record.value,
          $score: record.amount ?? 1,
          $updatedAt: now
        });
    },
    insertChatRuntimeRun(record) {
      const turnMode = record.turnMode === "action" ? "action" : "chat";
      const sessionId = String(record.sessionId);
      const action = record.action ? String(record.action) : null;
      const status = String(record.status);
      const resultJson = record.resultJson ? String(record.resultJson) : null;
      const error = record.error ? String(record.error) : null;
      const createdAt = String(record.createdAt);
      const updatedAt = String(record.updatedAt);
      const startedAt = record.startedAt ? String(record.startedAt) : null;
      const endedAt = record.endedAt ? String(record.endedAt) : null;

      sqlite
        .prepare(
          `
          INSERT INTO chat_runtime_runs (
            id, session_id, turn_mode, action, requires_confirmation, status,
            result_json, error, created_at, updated_at, started_at, ended_at
          ) VALUES (
            $id, $sessionId, $turnMode, $action, $requiresConfirmation, $status,
            $resultJson, $error, $createdAt, $updatedAt, $startedAt, $endedAt
          )
          ON CONFLICT(id) DO UPDATE SET
            session_id = excluded.session_id,
            turn_mode = excluded.turn_mode,
            action = excluded.action,
            requires_confirmation = excluded.requires_confirmation,
            status = excluded.status,
            result_json = excluded.result_json,
            error = excluded.error,
            created_at = excluded.created_at,
            updated_at = excluded.updated_at,
            started_at = excluded.started_at,
            ended_at = excluded.ended_at
        `
        )
        .run({
          $id: String(record.id),
          $sessionId: sessionId,
          $turnMode: turnMode,
          $action: action,
          $requiresConfirmation: record.requiresConfirmation ? 1 : 0,
          $status: status,
          $resultJson: resultJson,
          $error: error,
          $createdAt: createdAt,
          $updatedAt: updatedAt,
          $startedAt: startedAt,
          $endedAt: endedAt
        });
    },
    updateChatRuntimeRun(id, update) {
      const existing = this.getChatRuntimeRun(id);
      if (!existing) {
        return null;
      }

      const next = {
        ...existing,
        ...update
      };

      sqlite
        .prepare(
          `
          UPDATE chat_runtime_runs
          SET action = $action,
              status = $status,
              result_json = $resultJson,
              error = $error,
              updated_at = $updatedAt,
              started_at = $startedAt,
              ended_at = $endedAt
          WHERE id = $id
        `
        )
        .run({
          $id: String(id),
          $action: next.action ? String(next.action) : null,
          $status: String(next.status),
          $resultJson: next.resultJson ? String(next.resultJson) : null,
          $error: next.error ? String(next.error) : null,
          $updatedAt: String(next.updatedAt ?? nowIso()),
          $startedAt: next.startedAt ? String(next.startedAt) : null,
          $endedAt: next.endedAt ? String(next.endedAt) : null
        });

      return next;
    },
    getChatRuntimeRun(id) {
      const row = sqlite
        .prepare(
          `
          SELECT
            id,
            session_id,
            turn_mode,
            action,
            requires_confirmation,
            status,
            result_json,
            error,
            created_at,
            updated_at,
            started_at,
            ended_at
          FROM chat_runtime_runs
          WHERE id = ?
        `
        )
        .get(id) as Record<string, string | number | null> | undefined;

      if (!row) {
        return null;
      }

      return {
        id: String(row.id ?? ""),
        sessionId: String(row.session_id ?? ""),
        turnMode: String(row.turn_mode ?? "chat") as ChatRuntimeRunRecord["turnMode"],
        action: row.action ? String(row.action) : undefined,
        requiresConfirmation: Number(row.requires_confirmation ?? 0) === 1,
        status: String(row.status ?? "queued") as ChatRuntimeRunRecord["status"],
        resultJson: row.result_json ? String(row.result_json) : undefined,
        error: row.error ? String(row.error) : undefined,
        createdAt: String(row.created_at ?? nowIso()),
        updatedAt: String(row.updated_at ?? nowIso()),
        startedAt: row.started_at ? String(row.started_at) : undefined,
        endedAt: row.ended_at ? String(row.ended_at) : undefined
      };
    },
    listChatRuntimeRuns() {
      return sqlite
        .prepare(
          `
          SELECT
            id,
            session_id,
            turn_mode,
            action,
            requires_confirmation,
            status,
            result_json,
            error,
            created_at,
            updated_at,
            started_at,
            ended_at
          FROM chat_runtime_runs
          ORDER BY created_at ASC
        `
        )
        .all()
        .map((row) => row as Record<string, string | number | null>)
        .map((row) => ({
          id: String(row.id ?? ""),
          sessionId: String(row.session_id ?? ""),
          turnMode: String(row.turn_mode ?? "chat") as ChatRuntimeRunRecord["turnMode"],
          action: row.action ? String(row.action) : undefined,
          requiresConfirmation: Number(row.requires_confirmation ?? 0) === 1,
          status: String(row.status ?? "queued") as ChatRuntimeRunRecord["status"],
          resultJson: row.result_json ? String(row.result_json) : undefined,
          error: row.error ? String(row.error) : undefined,
          createdAt: String(row.created_at ?? nowIso()),
          updatedAt: String(row.updated_at ?? nowIso()),
          startedAt: row.started_at ? String(row.started_at) : undefined,
          endedAt: row.ended_at ? String(row.ended_at) : undefined
        }));
    },
    insertChatRuntimeEvent(record) {
      sqlite
        .prepare(
          `
          INSERT INTO chat_runtime_events (
            id, run_id, kind, message, payload_json, created_at
          ) VALUES (
            $id, $runId, $kind, $message, $payloadJson, $createdAt
          )
        `
        )
        .run({
          $id: record.id,
          $runId: record.runId,
          $kind: record.kind,
          $message: record.message ?? null,
          $payloadJson: record.payloadJson ?? null,
          $createdAt: record.createdAt
        });
    },
    listChatRuntimeEventsForRun(runId) {
      return sqlite
        .prepare(
          `
          SELECT id, run_id, kind, message, payload_json, created_at
          FROM chat_runtime_events
          WHERE run_id = ?
          ORDER BY created_at ASC
        `
        )
        .all(runId)
        .map((row) => row as Record<string, string | null>)
        .map((row) => ({
          id: String(row.id ?? ""),
          runId: String(row.run_id ?? ""),
          kind: String(row.kind ?? "start") as ChatRuntimeEventRecord["kind"],
          message: row.message ? String(row.message) : undefined,
          payloadJson: row.payload_json ? String(row.payload_json) : undefined,
          createdAt: String(row.created_at ?? nowIso())
        }));
    },
    insertChatSessionTurn(record) {
      sqlite
        .prepare(
          `
          INSERT INTO chat_session_turns (
            id, session_id, role, content, created_at
          ) VALUES (
            $id, $sessionId, $role, $content, $createdAt
          )
        `
        )
        .run({
          $id: String(record.id),
          $sessionId: String(record.sessionId),
          $role: String(record.role),
          $content: String(record.content),
          $createdAt: String(record.createdAt)
        });
    },
    listChatSessionTurns(sessionId, limit = 20) {
      const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 20;
      const rows = sqlite
        .prepare(
          `
          SELECT id, session_id, role, content, created_at
          FROM chat_session_turns
          WHERE session_id = ?
          ORDER BY created_at DESC
          LIMIT ?
        `
        )
        .all(sessionId, safeLimit) as Array<Record<string, string | null>>;

      return rows
        .map((row) => ({
          id: String(row.id ?? ""),
          sessionId: String(row.session_id ?? ""),
          role: String(row.role ?? "user") as ChatSessionTurnRecord["role"],
          content: String(row.content ?? ""),
          createdAt: String(row.created_at ?? nowIso())
        }))
        .reverse();
    },
    deleteChatSessionTurns(sessionId) {
      const result = sqlite
        .prepare(
          `
          DELETE FROM chat_session_turns
          WHERE session_id = ?
        `
        )
        .run(sessionId);

      return Number(result.changes ?? 0);
    },
    clearChatSessionTurns() {
      const result = sqlite
        .prepare(
          `
          DELETE FROM chat_session_turns
        `
        )
        .run();

      return Number(result.changes ?? 0);
    },
    upsertAssistantMemory(record) {
      sqlite
        .prepare(
          `
          INSERT INTO assistant_memories (
            id, scope, memory_key, content, tags_json, score, updated_at
          ) VALUES (
            $id, $scope, $memoryKey, $content, $tagsJson, $score, $updatedAt
          )
          ON CONFLICT(scope, memory_key) DO UPDATE SET
            content = excluded.content,
            tags_json = excluded.tags_json,
            score = excluded.score,
            updated_at = excluded.updated_at
        `
        )
        .run({
          $id: String(record.id),
          $scope: String(record.scope),
          $memoryKey: String(record.memoryKey),
          $content: String(record.content),
          $tagsJson: JSON.stringify(record.tags ?? []),
          $score: Number(record.score ?? 1),
          $updatedAt: String(record.updatedAt ?? nowIso())
        });
    },
    listAssistantMemories(limit = 20) {
      const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 20;
      const rows = sqlite
        .prepare(
          `
          SELECT id, scope, memory_key, content, tags_json, score, updated_at
          FROM assistant_memories
          ORDER BY score DESC, updated_at DESC
          LIMIT ?
        `
        )
        .all(safeLimit) as Array<Record<string, string | number | null>>;

      return rows.map((row) => ({
        id: String(row.id ?? ""),
        scope: String(row.scope ?? "global") as AssistantMemoryRecord["scope"],
        memoryKey: String(row.memory_key ?? ""),
        content: String(row.content ?? ""),
        tags: decodeScopes(typeof row.tags_json === "string" ? row.tags_json : null),
        score: Number(row.score ?? 1),
        updatedAt: String(row.updated_at ?? nowIso())
      }));
    },
    deleteAssistantMemoriesByKeys(memoryKeys) {
      const normalizedKeys = Array.from(
        new Set(
          memoryKeys
            .map((value) => value.trim())
            .filter((value) => value.length > 0)
        )
      );
      if (normalizedKeys.length === 0) {
        return 0;
      }

      const placeholders = normalizedKeys.map(() => "?").join(", ");
      const result = sqlite
        .prepare(
          `
          DELETE FROM assistant_memories
          WHERE memory_key IN (${placeholders})
        `
        )
        .run(...normalizedKeys);

      return Number(result.changes ?? 0);
    },
    clearAssistantMemories() {
      const result = sqlite
        .prepare(
          `
          DELETE FROM assistant_memories
        `
        )
        .run();

      return Number(result.changes ?? 0);
    },
    listPreferences() {
      return sqlite
        .prepare(
          `
          SELECT id, category, value, score, updated_at
          FROM user_preferences
          ORDER BY category ASC, score DESC, updated_at DESC
        `
        )
        .all()
        .map((row) => row as Record<string, string | number>) 
        .map((row) => ({
          id: String(row.id ?? ""),
          category: String(row.category ?? "") as PreferenceRecord["category"],
          value: String(row.value ?? ""),
          score: Number(row.score ?? 0),
          updatedAt: String(row.updated_at ?? nowIso())
        }));
    },
    listLlmAuthSessions() {
      const rows = sqlite
        .prepare(
          `
          SELECT
            id,
            provider,
            auth_type,
            state,
            verification_url,
            code,
            code_verifier,
            redirect_uri,
            mode,
            created_at,
            updated_at,
            expires_at,
            oauth_state
          FROM llm_auth_sessions
          ORDER BY created_at ASC
        `
        )
        .all() as Array<Record<string, string | null>>;

      return rows.map((row) => ({
        id: row.id ?? "",
        provider: row.provider ?? "openai",
        authType: (row.auth_type ?? "codex-oauth") as LlmAuthSessionRecord["authType"],
        state: (row.state ?? "missing") as LlmAuthSessionRecord["state"],
        verificationUrl: row.verification_url ?? undefined,
        code: row.code ?? undefined,
        codeVerifier: row.code_verifier ?? undefined,
        redirectUri: row.redirect_uri ?? undefined,
        mode: (row.mode ?? undefined) as LlmAuthSessionRecord["mode"],
        createdAt: row.created_at ?? nowIso(),
        updatedAt: row.updated_at ?? nowIso(),
        expiresAt: row.expires_at ?? undefined,
        oauthState: row.oauth_state ?? undefined
      }));
    },
    consumeLlmAuthSession(id) {
      const row = sqlite
        .prepare(
          `
          SELECT
            id,
            provider,
            auth_type,
            state,
            verification_url,
            code,
            code_verifier,
            redirect_uri,
            mode,
            created_at,
            updated_at,
            expires_at,
            oauth_state
          FROM llm_auth_sessions
          WHERE id = ?
        `
        )
        .get(id) as Record<string, string | null> | undefined;

      if (!row) {
        return null;
      }

      sqlite.prepare("DELETE FROM llm_auth_sessions WHERE id = ?").run(id);

      return {
        id: row.id ?? "",
        provider: row.provider ?? "openai",
        authType: (row.auth_type ?? "codex-oauth") as LlmAuthSessionRecord["authType"],
        state: (row.state ?? "missing") as LlmAuthSessionRecord["state"],
        verificationUrl: row.verification_url ?? undefined,
        code: row.code ?? undefined,
        codeVerifier: row.code_verifier ?? undefined,
        redirectUri: row.redirect_uri ?? undefined,
        mode: (row.mode ?? undefined) as LlmAuthSessionRecord["mode"],
        createdAt: row.created_at ?? nowIso(),
        updatedAt: row.updated_at ?? nowIso(),
        expiresAt: row.expires_at ?? undefined,
        oauthState: row.oauth_state ?? undefined
      };
    }
  };
}
