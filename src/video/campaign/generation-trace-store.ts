import {
  readJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
  writeJsonRecordFile,
} from "../persistence";
import type { CampaignNarrationValidationError } from "./narration";

export type CampaignGenerationTrace = {
  id: string;
  requestId: string;
  jobId: string;
  portraitId: string;
  briefId: string;
  promptVersion: string;
  channel: string;
  operationGoal: string;
  operationStrategy: string;
  model?: string;
  inputSnapshot?: unknown;
  renderedPrompt?: string;
  rawResponse?: string;
  parsedResponse?: unknown;
  validationErrors: CampaignNarrationValidationError[];
  retryCount: number;
  finalStatus: "succeeded" | "rejected" | "failed";
  createdAt: string;
};

const STORE_PATH = videoOpsStorePath("campaign-generation-traces.json");
const traces = new Map<string, CampaignGenerationTrace>();
let loaded = false;

function clone(trace: CampaignGenerationTrace) {
  return structuredClone(trace);
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  for (const trace of Object.values(readJsonRecordFile<CampaignGenerationTrace>(STORE_PATH))) {
    traces.set(trace.id, clone(trace));
  }
}

function persist() {
  writeJsonRecordFile(
    STORE_PATH,
    Object.fromEntries([...traces.entries()].map(([id, trace]) => [id, clone(trace)])),
  );
}

export function recordCampaignGenerationTrace(
  input: Omit<CampaignGenerationTrace, "id" | "createdAt">,
) {
  ensureLoaded();
  const trace: CampaignGenerationTrace = {
    ...structuredClone(input),
    id: `campaign_trace_${Math.random().toString(36).slice(2, 10)}`,
    createdAt: new Date().toISOString(),
  };
  traces.set(trace.id, trace);
  persist();
  return clone(trace);
}

export function listCampaignGenerationTraces(filter: { briefId?: string; requestId?: string } = {}) {
  ensureLoaded();
  return [...traces.values()]
    .filter((trace) => !filter.briefId || trace.briefId === filter.briefId)
    .filter((trace) => !filter.requestId || trace.requestId === filter.requestId)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
    .map(clone);
}

export function __resetCampaignGenerationTraceStoreForTests() {
  traces.clear();
  loaded = true;
  removeJsonRecordFile(STORE_PATH);
}
