import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createMaterializationExecutorDependencies } from "../../src/video/materialization/runtime";
import type { MaterializedSegment, ResolvedMedia } from "../../src/video/materialization/types";

const run = promisify(execFile);
let workDir = "";
let sourcePath = "";

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "skillharbor-materialization-"));
  sourcePath = join(workDir, "source.mp4");
  await run("ffmpeg", [
    "-f", "lavfi", "-i", "testsrc2=s=320x180:r=24:d=8",
    "-f", "lavfi", "-i", "sine=frequency=440:duration=8",
    "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
    "-y", sourcePath,
  ]);
}, 20_000);

afterAll(async () => {
  if (workDir) await rm(workDir, { recursive: true, force: true });
});

describe("materialization runtime FFmpeg integration", () => {
  it("creates three independently probeable exact local MP4 segments", async () => {
    const mediaRoot = join(workDir, "materialized");
    const dependencies = createMaterializationExecutorDependencies({
      mediaRoot,
      downloadSection: async (input) => {
        const inputPath = input.outputTemplate.replace("%(ext)s", "mp4");
        await run("ffmpeg", [
          "-ss", String(input.startMs / 1_000),
          "-i", sourcePath,
          "-t", String((input.endMs - input.startMs) / 1_000),
          "-c:v", "libx264", "-c:a", "aac", "-y", inputPath,
        ]);
        return {
          inputPath,
          inputStartMs: 0,
          inputEndMs: input.endMs - input.startMs,
        };
      },
    });
    const media: ResolvedMedia = {
      source: "youtube",
      sourceUrl: "https://www.youtube.com/watch?v=owned",
      protocol: "progressive",
      durationMs: 8_000,
      videoStreams: [],
      audioStreams: [],
    };
    const ranges = [[500, 1_700], [2_000, 3_500], [5_000, 6_800]] as const;

    const results = [];
    for (const [index, [sourceStartMs, sourceEndMs]] of ranges.entries()) {
      const segment: MaterializedSegment = {
        id: `segment-${index}`,
        fingerprint: `fingerprint-${index}`,
        sourceAssetId: "asset-1",
        sourceRevision: "revision-1",
        sourceStartMs,
        sourceEndMs,
        quality: "720p",
        normalizationProfile: "mp4-h264-aac-v1",
        resolverVersion: "youtube-yt-dlp-v1",
        status: "queued",
        attempt: 0,
        createdAt: "2026-08-25T00:00:00.000Z",
        updatedAt: "2026-08-25T00:00:00.000Z",
      };
      const fetched = await dependencies.fetchSegment({ media, segment });
      const storagePath = await dependencies.normalizeSegment({ fetched, segment });
      results.push(await dependencies.validateSegment({ storagePath, segment }));
    }

    expect(results).toHaveLength(3);
    results.forEach((result, index) => {
      const expected = ranges[index]![1] - ranges[index]![0];
      expect(Math.abs(result.durationMs - expected)).toBeLessThanOrEqual(250);
      expect(result.sizeBytes).toBeGreaterThan(0);
    });
  }, 30_000);
});
