import { readJsonRecordFile, removeJsonRecordFile, videoOpsStorePath, writeJsonRecordFile } from "../persistence";
import type { VideoPortrait } from "./types";

const STORE_PATH = videoOpsStorePath("video-portraits.json");
const portraits = new Map<string, VideoPortrait>();
let loaded = false;

function clone(portrait: VideoPortrait): VideoPortrait {
  return JSON.parse(JSON.stringify(portrait)) as VideoPortrait;
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  for (const portrait of Object.values(readJsonRecordFile<VideoPortrait>(STORE_PATH))) {
    portraits.set(portrait.id, portrait);
  }
}

function persist() {
  writeJsonRecordFile(STORE_PATH, Object.fromEntries(portraits.entries()));
}

export function saveVideoPortrait(portrait: VideoPortrait) {
  ensureLoaded();
  portraits.set(portrait.id, clone(portrait));
  persist();
  return clone(portrait);
}

export function getVideoPortrait(id: string) {
  ensureLoaded();
  const portrait = portraits.get(id);
  return portrait ? clone(portrait) : null;
}

export function getLatestVideoPortraitForJob(jobId: string) {
  ensureLoaded();
  const portrait = [...portraits.values()]
    .filter((item) => item.jobId === jobId)
    .sort((a, b) => b.version - a.version)[0];
  return portrait ? clone(portrait) : null;
}

export function confirmVideoPortrait(id: string) {
  const portrait = getVideoPortrait(id);
  if (!portrait) return null;
  return saveVideoPortrait({ ...portrait, status: "confirmed", confirmedAt: new Date().toISOString() });
}

export function updateVideoPortrait(id: string, update: Pick<VideoPortrait, "summary">) {
  const portrait = getVideoPortrait(id);
  if (!portrait) return null;
  return saveVideoPortrait({ ...portrait, summary: update.summary.trim() || portrait.summary });
}

export function __resetVideoPortraitStoreForTests() {
  portraits.clear();
  loaded = true;
  removeJsonRecordFile(STORE_PATH);
}
