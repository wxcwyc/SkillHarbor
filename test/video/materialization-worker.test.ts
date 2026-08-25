import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  acquireMaterializationWorkerLock,
  recoverInterruptedMaterializationJobs,
  runMaterializationWorkerOnce,
} from "../../src/video/materialization/worker";

describe("materialization worker", () => {
  it("prevents a second worker from recovering or consuming jobs", () => {
    const lockPath = join(mkdtempSync(join(tmpdir(), "materialization-worker-lock-")), "worker.lock");
    const releaseFirst = acquireMaterializationWorkerLock({
      lockPath,
      pid: 101,
      isProcessAlive: (pid) => pid === 101,
    });

    expect(() => acquireMaterializationWorkerLock({
      lockPath,
      pid: 202,
      isProcessAlive: (pid) => pid === 101,
    })).toThrow("materialization_worker_already_running");

    releaseFirst();
    const releaseSecond = acquireMaterializationWorkerLock({ lockPath, pid: 202 });
    releaseSecond();
  });

  it("executes the oldest queued job", async () => {
    const runJob = vi.fn().mockResolvedValue(undefined);
    const result = await runMaterializationWorkerOnce({
      listJobs: vi.fn().mockResolvedValue([
        { id: "new", status: "queued", createdAt: "2026-08-25T00:01:00.000Z" },
        { id: "old", status: "queued", createdAt: "2026-08-25T00:00:00.000Z" },
      ]),
      runJob,
    });

    expect(result).toBe(true);
    expect(runJob).toHaveBeenCalledWith("old");
  });

  it("returns idle without invoking the executor", async () => {
    const runJob = vi.fn();
    await expect(runMaterializationWorkerOnce({
      listJobs: vi.fn().mockResolvedValue([]),
      runJob,
    })).resolves.toBe(false);
    expect(runJob).not.toHaveBeenCalled();
  });

  it("requeues jobs interrupted by a previous worker process", async () => {
    const updateJob = vi.fn().mockResolvedValue(undefined);
    await expect(recoverInterruptedMaterializationJobs({
      listJobs: vi.fn().mockResolvedValue([
        { id: "interrupted", status: "running", createdAt: "2026-08-25T00:00:00.000Z" },
        { id: "complete", status: "ready", createdAt: "2026-08-25T00:01:00.000Z" },
      ]),
      updateJob,
    })).resolves.toBe(1);
    expect(updateJob).toHaveBeenCalledWith("interrupted", { status: "queued" });
  });
});
