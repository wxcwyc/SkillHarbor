import type {
  ChatRuntimeEventKind,
  ChatRuntimeRunStatus
} from "../chat/runtime/types";

export type SourceType = "skill" | "project" | "video" | "agent" | "automation";

export type SourceRecord = {
  id: string;
  key: string;
  name: string;
  type: SourceType;
  url?: string;
};

export type TopicRecord = {
  id: string;
  key: string;
  name: string;
};

export type QueryRecord = {
  id: string;
  text: string;
  topicKey: string;
  createdAt: string;
};

export type ItemRecord = {
  id: string;
  sourceKey: string;
  topicKey: string;
  title: string;
  url: string;
  createdAt: string;
};

export type AgentRunRecord = {
  id: string;
  queryId: string;
  topicKey: string;
  agentType: string;
  status: "queued" | "running" | "completed";
  createdAt: string;
};

export type ChatRuntimeRunRecord = {
  id: string;
  sessionId: string;
  turnMode: "chat" | "action";
  action?: string;
  requiresConfirmation: boolean;
  status: ChatRuntimeRunStatus;
  resultJson?: string;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  endedAt?: string;
  error?: string;
};

export type ChatRuntimeEventRecord = {
  id: string;
  runId: string;
  kind: ChatRuntimeEventKind;
  createdAt: string;
  message?: string;
  payloadJson?: string;
};

export type ChatSessionTurnRecord = {
  id: string;
  sessionId: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
};

export type SkillCandidateRecord = {
  id: string;
  itemId: string;
  title: string;
  createdAt: string;
};

export type AssistantMemoryRecord = {
  id: string;
  scope: "global";
  memoryKey: string;
  content: string;
  tags: string[];
  score: number;
  updatedAt: string;
};

export type PreferenceRecord = {
  id: string;
  category: "city" | "cuisine" | "budget" | "transport" | "shopping";
  value: string;
  score: number;
  updatedAt: string;
};

export type LlmConnectionRecord = {
  id: string;
  provider: string;
  authType: "codex-session" | "codex-oauth" | "api-key";
  accountLabel: string;
  state: "connected" | "expired" | "reauth_required" | "missing";
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
  scopes: string[];
  createdAt: string;
  updatedAt: string;
  lastError?: string;
};

export type LlmAuthSessionRecord = {
  id: string;
  provider: string;
  authType: "codex-session" | "codex-oauth" | "api-key";
  state: "connected" | "expired" | "reauth_required" | "missing";
  verificationUrl?: string;
  code?: string;
  codeVerifier?: string;
  redirectUri?: string;
  mode?: "local-callback" | "manual-paste";
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
  oauthState?: string;
};
