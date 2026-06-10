import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const VIDEOOPS_DATA_DIR =
  process.env.SKILLHARBOR_VIDEOOPS_DATA_DIR?.trim() || join(process.cwd(), ".data", "videoops");

export function videoOpsStorePath(filename: string) {
  return join(VIDEOOPS_DATA_DIR, filename);
}

export function readJsonRecordFile<T>(path: string): Record<string, T> {
  try {
    if (!existsSync(path)) {
      return {};
    }
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Record<string, T>;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function writeJsonRecordFile<T>(path: string, data: Record<string, T>) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2), "utf8");
}

export function removeJsonRecordFile(path: string) {
  try {
    unlinkSync(path);
  } catch {
    // Missing test stores are fine.
  }
}
