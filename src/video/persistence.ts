import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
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
  const lockPath = `${path}.lock`;
  const temporaryPath = `${path}.${process.pid}.${Math.random().toString(36).slice(2, 10)}.tmp`;
  let lock: number | null = null;
  try {
    try {
      lock = openSync(lockPath, "wx");
    } catch (error) {
      try {
        if (Date.now() - statSync(lockPath).mtimeMs > 30_000) unlinkSync(lockPath);
        lock = openSync(lockPath, "wx");
      } catch {
        throw error;
      }
    }
    writeFileSync(temporaryPath, JSON.stringify(data, null, 2), "utf8");
    renameSync(temporaryPath, path);
  } finally {
    if (lock !== null) {
      closeSync(lock);
      try { unlinkSync(lockPath); } catch { /* The lock may have been cleared after a stale recovery. */ }
    }
    try { unlinkSync(temporaryPath); } catch { /* A successful rename removes the temporary path. */ }
  }
}

export function removeJsonRecordFile(path: string) {
  try {
    unlinkSync(path);
  } catch {
    // Missing test stores are fine.
  }
}
