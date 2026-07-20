import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, test } from "vitest";

import { writeJsonRecordFile } from "../../src/video/persistence";

let directory = "";
afterEach(async () => { if (directory) await rm(directory, { recursive: true, force: true }); });

describe("video persistence", () => {
  test("atomically replaces JSON records without leaving lock or temporary files", async () => {
    directory = await mkdtemp(join(tmpdir(), "skillharbor-persistence-"));
    const path = join(directory, "records.json");
    writeJsonRecordFile(path, { first: { value: 1 } });
    writeJsonRecordFile(path, { second: { value: 2 } });
    expect(existsSync(path)).toBe(true);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ second: { value: 2 } });
    expect(readdirSync(directory)).toEqual(["records.json"]);
  });
});
