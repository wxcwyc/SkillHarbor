import { getVideoOpsJob, updateVideoOpsJob } from "../job-store";
import { readJsonRecordFile, removeJsonRecordFile, videoOpsStorePath, writeJsonRecordFile } from "../persistence";
import type { PortraitSlice, SavePortraitSliceInput } from "./types";

const STORE_PATH = videoOpsStorePath("portrait-slices.json");
const slices = new Map<string, PortraitSlice>();
let loaded = false;

function clone(slice: PortraitSlice) {
  return structuredClone(slice);
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  for (const slice of Object.values(readJsonRecordFile<PortraitSlice>(STORE_PATH))) {
    slices.set(slice.id, clone(slice));
  }
}

function persist() {
  writeJsonRecordFile(STORE_PATH, Object.fromEntries([...slices.entries()].map(([id, slice]) => [id, clone(slice)])));
}

export function replacePortraitSlices(videoPortraitId: string, inputs: SavePortraitSliceInput[]) {
  ensureLoaded();
  const removedIds: string[] = [];
  for (const [id, slice] of slices) {
    if (slice.videoPortraitId === videoPortraitId) {
      removedIds.push(id);
      slices.delete(id);
    }
  }
  const createdAt = new Date().toISOString();
  const stored = inputs.map((input, index): PortraitSlice => ({
    ...structuredClone(input),
    id: `portrait_slice_${videoPortraitId}_${index + 1}`,
    createdAt,
  }));
  for (const slice of stored) slices.set(slice.id, slice);
  persist();
  if (stored[0]) {
    const job = getVideoOpsJob(stored[0].jobId);
    if (job) {
      updateVideoOpsJob(job.id, {
        sliceIds: [...(job.sliceIds ?? []).filter((id) => !removedIds.includes(id)), ...stored.map((slice) => slice.id)],
      });
    }
  }
  return stored.map(clone);
}

export function listPortraitSlices(filter: { jobId?: string; videoPortraitId?: string } = {}) {
  ensureLoaded();
  return [...slices.values()]
    .filter((slice) => !filter.jobId || slice.jobId === filter.jobId)
    .filter((slice) => !filter.videoPortraitId || slice.videoPortraitId === filter.videoPortraitId)
    .sort((left, right) => left.startMs - right.startMs || left.id.localeCompare(right.id))
    .map(clone);
}

export function getPortraitSlice(id: string) {
  ensureLoaded();
  const slice = slices.get(id);
  return slice ? clone(slice) : null;
}

export function updatePortraitSlice(id: string, update: Pick<PortraitSlice, "enabled" | "startMs" | "endMs">) {
  ensureLoaded();
  const existing = slices.get(id);
  if (!existing) return null;
  const updated = { ...existing, ...update };
  slices.set(id, updated);
  persist();
  return clone(updated);
}

export function __resetPortraitSliceStoreForTests() {
  slices.clear();
  loaded = true;
  removeJsonRecordFile(STORE_PATH);
}
