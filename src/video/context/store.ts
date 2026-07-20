import { readJsonRecordFile, removeJsonRecordFile, videoOpsStorePath, writeJsonRecordFile } from "../persistence";
import type { VideoJobContext, VideoJobContextInput } from "./types";

const STORE_PATH = videoOpsStorePath("job-contexts.json");

function clone(context: VideoJobContext): VideoJobContext {
  return { ...context, trustedUrls: [...context.trustedUrls] };
}

export function getVideoJobContext(jobId: string) {
  const context = readJsonRecordFile<VideoJobContext>(STORE_PATH)[jobId];
  return context ? clone(context) : null;
}

export function saveVideoJobContext(input: VideoJobContextInput) {
  const records = readJsonRecordFile<VideoJobContext>(STORE_PATH);
  const context: VideoJobContext = {
    ...input,
    entityLabel: input.entityLabel.trim(),
    backgroundText: input.backgroundText.trim(),
    trustedText: input.trustedText.trim(),
    trustedUrls: [...new Set(input.trustedUrls.map((url) => url.trim()).filter(Boolean))],
    updatedAt: new Date().toISOString(),
  };
  records[input.jobId] = context;
  writeJsonRecordFile(STORE_PATH, records);
  return clone(context);
}

export function __resetVideoJobContextStoreForTests() {
  removeJsonRecordFile(STORE_PATH);
}
