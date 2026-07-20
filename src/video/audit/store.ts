import { readJsonRecordFile, removeJsonRecordFile, videoOpsStorePath, writeJsonRecordFile } from "../persistence";

export type VideoAuditEvent = {
  id: string;
  action: string;
  status: "succeeded" | "failed" | "degraded" | "user_action";
  jobId?: string;
  assetId?: string;
  analysisId?: string;
  outputPlanId?: string;
  renderId?: string;
  provider?: string;
  fallback?: string;
  metadata: Record<string, unknown>;
  createdAt: string;
};

const STORE_PATH = videoOpsStorePath("audit-events.json");
const events = new Map<string, VideoAuditEvent>();
let loaded = false;
const SENSITIVE_KEY = /(api.?key|token|secret|authorization|credential|password)/i;

function sanitize(value: unknown, key = "", depth = 0): unknown {
  if (SENSITIVE_KEY.test(key)) return "[redacted]";
  if (depth > 5) return "[truncated]";
  if (typeof value === "string") return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitize(item, key, depth + 1));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).slice(0, 50).map(([childKey, child]) => [childKey, sanitize(child, childKey, depth + 1)]));
  return value;
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  for (const event of Object.values(readJsonRecordFile<VideoAuditEvent>(STORE_PATH))) events.set(event.id, structuredClone(event));
}

function persist() { writeJsonRecordFile(STORE_PATH, Object.fromEntries(events)); }

export function recordVideoAuditEvent(input: Omit<VideoAuditEvent, "id" | "metadata" | "createdAt"> & { metadata?: Record<string, unknown> }) {
  ensureLoaded();
  const event: VideoAuditEvent = {
    id: `video_audit_${Math.random().toString(36).slice(2, 10)}`,
    ...input,
    metadata: sanitize(input.metadata ?? {}) as Record<string, unknown>,
    createdAt: new Date().toISOString(),
  };
  events.set(event.id, event);
  persist();
  return structuredClone(event);
}

export function listVideoAuditEvents(filter: { jobId?: string; assetId?: string; renderId?: string } = {}) {
  ensureLoaded();
  return [...events.values()]
    .filter((event) => !filter.jobId || event.jobId === filter.jobId)
    .filter((event) => !filter.assetId || event.assetId === filter.assetId)
    .filter((event) => !filter.renderId || event.renderId === filter.renderId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((event) => structuredClone(event));
}

export function recordVideoAuditEventSafe(input: Parameters<typeof recordVideoAuditEvent>[0]) {
  try { return recordVideoAuditEvent(input); } catch { return null; }
}

export function __resetVideoAuditStoreForTests() { events.clear(); loaded = true; removeJsonRecordFile(STORE_PATH); }
