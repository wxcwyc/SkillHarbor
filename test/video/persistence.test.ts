import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, test } from "vitest";

import { mutateJsonRecordFile, readJsonRecordFile, resolveVideoOpsDataDir, writeJsonRecordFile } from "../../src/video/persistence";

let directory = "";
afterEach(async () => { if (directory) await rm(directory, { recursive: true, force: true }); });

describe("video persistence", () => {
  test("mutates records from the latest on-disk snapshot", async () => {
    directory = await mkdtemp(join(tmpdir(), "skillharbor-persistence-mutate-"));
    const path = join(directory, "records.json");
    writeJsonRecordFile(path, { api: { value: 1 } });

    const result = mutateJsonRecordFile(path, (records) => ({
      records: { ...records, worker: { value: 2 } },
      result: "saved",
    }));

    expect(result).toBe("saved");
    expect(readJsonRecordFile(path)).toEqual({ api: { value: 1 }, worker: { value: 2 } });
  });

  test("isolates Vitest workers from the production video data directory", () => {
    expect(resolveVideoOpsDataDir({
      env: { VITEST_WORKER_ID: "7" },
      cwd: "/workspace/skillharbor",
    })).toBe("/workspace/skillharbor/.data/videoops.vitest-7");
  });

  test("preserves an explicit video data directory override", () => {
    expect(resolveVideoOpsDataDir({
      env: {
        VITEST_WORKER_ID: "7",
        SKILLHARBOR_VIDEOOPS_DATA_DIR: "/srv/skillharbor/videoops",
      },
      cwd: "/workspace/skillharbor",
    })).toBe("/srv/skillharbor/videoops");
  });

  test("atomically replaces JSON records without leaving lock or temporary files", async () => {
    directory = await mkdtemp(join(tmpdir(), "skillharbor-persistence-"));
    const path = join(directory, "records.json");
    writeJsonRecordFile(path, { first: { value: 1 } });
    writeJsonRecordFile(path, { second: { value: 2 } });
    expect(existsSync(path)).toBe(true);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ second: { value: 2 } });
    expect(readdirSync(directory)).toEqual(["records.json"]);
  });

  test("does not remove a lock owned by another writer", async () => {
    directory = await mkdtemp(join(tmpdir(), "skillharbor-persistence-lock-"));
    const path = join(directory, "records.json");
    await writeFile(`${path}.lock`, "owner", "utf8");
    expect(() => writeJsonRecordFile(path, { blocked: { value: 1 } })).toThrow();
    expect(readFileSync(`${path}.lock`, "utf8")).toBe("owner");
  });
});
