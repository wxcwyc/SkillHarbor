import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

type ResolveVideoOpsDataDirOptions = {
  env?: Record<string, string | undefined>;
  cwd?: string;
};

export function resolveVideoOpsDataDir(options: ResolveVideoOpsDataDirOptions = {}) {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const explicitPath = env.SKILLHARBOR_VIDEOOPS_DATA_DIR?.trim();
  if (explicitPath) return explicitPath;

  const vitestWorkerId = env.VITEST_WORKER_ID ?? env.VITEST_POOL_ID;
  return join(cwd, ".data", vitestWorkerId ? `videoops.vitest-${vitestWorkerId}` : "videoops");
}

export const VIDEOOPS_DATA_DIR = resolveVideoOpsDataDir();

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

export function mutateJsonRecordFile<T, R>(
  path: string,
  mutate: (records: Record<string, T>) => { records: Record<string, T>; result: R },
): R {
  mkdirSync(dirname(path), { recursive: true });
  const lockPath = `${path}.lock`;
  const deadline = Date.now() + 5_000;
  const temporaryPath = `${path}.${process.pid}.${Math.random().toString(36).slice(2, 10)}.tmp`;
  const waitState = new Int32Array(new SharedArrayBuffer(4));
  let lock: number | null = null;
  try {
    while (lock === null) {
      try {
        lock = openSync(lockPath, "wx");
      } catch (error) {
        try {
          if (Date.now() - statSync(lockPath).mtimeMs > 30_000) {
            unlinkSync(lockPath);
            continue;
          }
        } catch {
          // The lock may disappear between open and stat; retry until the deadline.
        }
        if (Date.now() >= deadline) throw error;
        Atomics.wait(waitState, 0, 0, 10);
      }
    }

    const current = readJsonRecordFile<T>(path);
    const updated = mutate(current);
    writeFileSync(temporaryPath, JSON.stringify(updated.records, null, 2), "utf8");
    renameSync(temporaryPath, path);
    return updated.result;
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
