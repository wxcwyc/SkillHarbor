import type { VideoAnalysisBundle } from "./types";
import { readJsonRecordFile, videoOpsStorePath, writeJsonRecordFile } from "./persistence";

const STORE_PATH = videoOpsStorePath("analysis-bundles.json");

export function saveVideoAnalysisBundle(bundle: VideoAnalysisBundle) {
  const records = readJsonRecordFile<VideoAnalysisBundle>(STORE_PATH);
  records[bundle.assetId] = bundle;
  writeJsonRecordFile(STORE_PATH, records);
  return bundle;
}

export function getVideoAnalysisBundle(assetId: string) {
  return readJsonRecordFile<VideoAnalysisBundle>(STORE_PATH)[assetId] ?? null;
}
