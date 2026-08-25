import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { videoOpsStorePath } from "../persistence";
import { runMaterializationJob, type ExecutorDependencies } from "./executor";
import { listMaterializationJobs, updateMaterializationJob } from "./store";

type WorkerJob = { id: string; status: string; createdAt: string };

function processIsAlive(pid: number) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return Boolean(error && typeof error === "object" && "code" in error && error.code === "EPERM");
  }
}

export function acquireMaterializationWorkerLock(options: {
  lockPath?: string;
  pid?: number;
  isProcessAlive?: (pid: number) => boolean;
} = {}) {
  const lockPath = options.lockPath ?? videoOpsStorePath("materialization-worker.lock");
  const pid = options.pid ?? process.pid;
  const isAlive = options.isProcessAlive ?? processIsAlive;
  const token = randomUUID();
  mkdirSync(dirname(lockPath), { recursive: true });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      writeFileSync(lockPath, JSON.stringify({ pid, token }), { encoding: "utf8", flag: "wx" });
      return () => {
        try {
          const current = JSON.parse(readFileSync(lockPath, "utf8")) as { token?: unknown };
          if (current.token === token) unlinkSync(lockPath);
        } catch {
          // A stale lock may already have been replaced or removed.
        }
      };
    } catch (error) {
      if (!error || typeof error !== "object" || !("code" in error) || error.code !== "EEXIST") throw error;
      let ownerPid = 0;
      try {
        const current = JSON.parse(readFileSync(lockPath, "utf8")) as { pid?: unknown };
        ownerPid = typeof current.pid === "number" ? current.pid : 0;
      } catch {
        ownerPid = 0;
      }
      if (isAlive(ownerPid)) throw new Error("materialization_worker_already_running");
      try { unlinkSync(lockPath); } catch { /* Another contender may have replaced the stale lock. */ }
    }
  }

  throw new Error("materialization_worker_lock_unavailable");
}

export async function recoverInterruptedMaterializationJobs(options: {
  listJobs?: () => Promise<WorkerJob[]>;
  updateJob?: (jobId: string, update: { status: "queued" }) => Promise<unknown>;
} = {}) {
  const jobs = await (options.listJobs ?? (() => listMaterializationJobs()))();
  const interrupted = jobs.filter((job) => job.status === "running");
  const updateJob = options.updateJob ?? ((jobId, update) => updateMaterializationJob(jobId, update));
  for (const job of interrupted) await updateJob(job.id, { status: "queued" });
  return interrupted.length;
}

export async function runMaterializationWorkerOnce(options: {
  listJobs?: () => Promise<WorkerJob[]>;
  runJob?: (jobId: string) => Promise<unknown>;
  dependencies?: ExecutorDependencies;
}) {
  const jobs = await (options.listJobs ?? (() => listMaterializationJobs({ status: "queued" })))();
  const job = jobs
    .filter((candidate) => candidate.status === "queued")
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))[0];
  if (!job) return false;
  const runJob = options.runJob ?? ((jobId: string) => {
    if (!options.dependencies) throw new Error("materialization_dependencies_required");
    return runMaterializationJob(jobId, options.dependencies);
  });
  await runJob(job.id);
  return true;
}
