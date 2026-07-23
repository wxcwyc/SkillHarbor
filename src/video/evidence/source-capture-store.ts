import { createHash } from "node:crypto";

import {
  readJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
  writeJsonRecordFile,
} from "../persistence";

const STORE_PATH = videoOpsStorePath("source-captures.json");
const RAW_TEXT_LIMIT = 50_000;
const captures = new Map<string, SourceCapture>();
let loaded = false;

export type SourceCapture = {
  id: string;
  jobId?: string;
  assetId?: string;
  analysisBundleId?: string;
  evidenceId: string;
  adapter: string;
  sourceUrl: string;
  finalUrl: string;
  sourceTitle: string;
  rawText: string;
  contentHash: string;
  capturedAt: string;
  createdAt: string;
};

export type CreateSourceCaptureInput = Omit<SourceCapture, "id" | "contentHash" | "createdAt">;

function clone(capture: SourceCapture) {
  return structuredClone(capture);
}

function required(value: string, field: string) {
  const normalized = value.trim();
  if (!normalized) throw new Error(`${field} is required`);
  return normalized;
}

function optional(value: string | undefined) {
  const normalized = value?.trim();
  return normalized || undefined;
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  for (const capture of Object.values(readJsonRecordFile<SourceCapture>(STORE_PATH))) {
    if (!capture?.id) continue;
    captures.set(capture.id, clone(capture));
  }
}

function persist() {
  writeJsonRecordFile(
    STORE_PATH,
    Object.fromEntries([...captures.entries()].map(([id, capture]) => [id, clone(capture)])),
  );
}

export function createSourceCapture(input: CreateSourceCaptureInput) {
  ensureLoaded();
  if (!input.rawText.trim()) throw new Error("rawText is required");
  const jobId = optional(input.jobId);
  const assetId = optional(input.assetId);
  const analysisBundleId = optional(input.analysisBundleId);
  if (!jobId && !assetId && !analysisBundleId) {
    throw new Error("source capture association is required");
  }
  const rawText = input.rawText.slice(0, RAW_TEXT_LIMIT);
  const capture: SourceCapture = {
    id: `source_capture_${Math.random().toString(36).slice(2, 10)}`,
    jobId,
    assetId,
    analysisBundleId,
    evidenceId: required(input.evidenceId, "evidenceId"),
    adapter: required(input.adapter, "adapter"),
    sourceUrl: required(input.sourceUrl, "sourceUrl"),
    finalUrl: required(input.finalUrl, "finalUrl"),
    sourceTitle: required(input.sourceTitle, "sourceTitle"),
    rawText,
    contentHash: `sha256:${createHash("sha256").update(rawText).digest("hex")}`,
    capturedAt: required(input.capturedAt, "capturedAt"),
    createdAt: new Date().toISOString(),
  };
  captures.set(capture.id, capture);
  persist();
  return clone(capture);
}

export function getSourceCapture(id: string) {
  ensureLoaded();
  const capture = captures.get(id);
  return capture ? clone(capture) : null;
}

export function __resetSourceCaptureStoreForTests() {
  captures.clear();
  loaded = true;
  removeJsonRecordFile(STORE_PATH);
}
