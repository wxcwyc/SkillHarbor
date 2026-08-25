import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const inspectWithYtDlp = vi.hoisted(() => vi.fn());

vi.mock("../../src/video/materialization/yt-dlp-runner", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/video/materialization/yt-dlp-runner")>(),
  inspectWithYtDlp,
}));

import { createMaterializationExecutorDependencies } from "../../src/video/materialization/runtime";
import { MaterializationExecutionError } from "../../src/video/materialization/executor";
import type { MaterializedSegment, ResolvedMedia } from "../../src/video/materialization/types";

const media: ResolvedMedia = {
  source: "youtube",
  sourceUrl: "https://www.youtube.com/watch?v=owned",
  protocol: "progressive",
  durationMs: 60_000,
  videoStreams: [],
  audioStreams: [],
};

const segment: MaterializedSegment = {
  id: "segment-1",
  fingerprint: "fingerprint",
  sourceAssetId: "asset-1",
  sourceRevision: "revision-1",
  sourceStartMs: 10_000,
  sourceEndMs: 20_000,
  quality: "720p",
  normalizationProfile: "mp4-h264-aac-v1",
  resolverVersion: "youtube-yt-dlp-v1",
  status: "queued",
  attempt: 0,
  createdAt: "2026-08-25T00:00:00.000Z",
  updatedAt: "2026-08-25T00:00:00.000Z",
};

describe("materialization runtime", () => {
  it("passes the configured cookie file to YouTube metadata resolution", async () => {
    inspectWithYtDlp.mockResolvedValueOnce({
      duration: 60,
      formats: [{ url: "https://media.example/video", vcodec: "h264", acodec: "none" }],
    });
    const dependencies = createMaterializationExecutorDependencies({
      mediaRoot: join(process.cwd(), ".data", "materialization-runtime-resolver-cookie-test"),
      ytDlpCookiesPath: "/run/secrets/youtube-cookies.txt",
    });
    const resolver = dependencies.registry.getResolver("youtube");

    await resolver?.resolve({
      id: "asset-1",
      source: "youtube",
      originalUrl: "https://www.youtube.com/watch?v=owned",
    });

    expect(inspectWithYtDlp).toHaveBeenCalledWith(
      "https://www.youtube.com/watch?v=owned",
      expect.objectContaining({ cookiesPath: "/run/secrets/youtube-cookies.txt" }),
    );
  });

  it("downloads a padded range and maps the exact source range into local time", async () => {
    const downloadSection = vi.fn().mockResolvedValue({
      inputPath: "/tmp/coarse.mp4",
      inputStartMs: 0,
      inputEndMs: 14_000,
    });
    const dependencies = createMaterializationExecutorDependencies({
      mediaRoot: join(process.cwd(), ".data", "materialization-runtime-test"),
      downloadSection,
    });

    await expect(dependencies.fetchSegment({ media, segment })).resolves.toEqual({
      inputPath: "/tmp/coarse.mp4",
      inputStartMs: 2_000,
      inputEndMs: 12_000,
    });
    expect(downloadSection).toHaveBeenCalledWith(expect.objectContaining({
      startMs: 8_000,
      endMs: 22_000,
      quality: "720p",
      sourceUrl: media.sourceUrl,
    }));
  });

  it("passes the configured cookie file to section downloads", async () => {
    const downloadSection = vi.fn().mockResolvedValue({
      inputPath: "/tmp/coarse.mp4",
      inputStartMs: 0,
      inputEndMs: 14_000,
    });
    const dependencies = createMaterializationExecutorDependencies({
      mediaRoot: join(process.cwd(), ".data", "materialization-runtime-cookie-test"),
      ytDlpCookiesPath: "/run/secrets/youtube-cookies.txt",
      downloadSection,
    });

    await dependencies.fetchSegment({ media, segment });

    expect(downloadSection).toHaveBeenCalledWith(expect.objectContaining({
      cookiesPath: "/run/secrets/youtube-cookies.txt",
    }));
  });

  it("normalizes into the materialized root and deletes only the coarse file", async () => {
    const mediaRoot = join(process.cwd(), ".data", "materialization-runtime-normalize-test");
    const coarsePath = join(mediaRoot, "tmp", "segment-1.coarse.mp4");
    mkdirSync(join(mediaRoot, "tmp"), { recursive: true });
    writeFileSync(coarsePath, "coarse");
    const normalize = vi.fn().mockImplementation(async (input: { outputPath: string }) => {
      writeFileSync(input.outputPath, "ready");
    });
    const dependencies = createMaterializationExecutorDependencies({ mediaRoot, normalize });

    await expect(dependencies.normalizeSegment({
      fetched: { inputPath: coarsePath, inputStartMs: 2_000, inputEndMs: 12_000 },
      segment,
    })).resolves.toBe(join(mediaRoot, "segment-1.mp4"));
    expect(existsSync(coarsePath)).toBe(false);
  });

  it("rejects a normalized duration outside the accepted tolerance", async () => {
    const mediaRoot = join(process.cwd(), ".data", "materialization-runtime-validation-test");
    const storagePath = join(mediaRoot, "segment-1.mp4");
    mkdirSync(mediaRoot, { recursive: true });
    writeFileSync(storagePath, "invalid");
    const dependencies = createMaterializationExecutorDependencies({
      mediaRoot,
      probeSegment: vi.fn().mockResolvedValue({
        durationMs: 9_500,
        sizeBytes: 100,
        hasVideo: true,
        hasAudio: true,
      }),
    });

    await expect(dependencies.validateSegment({ storagePath, segment }))
      .rejects.toEqual(expect.objectContaining<Partial<MaterializationExecutionError>>({
        code: "duration_mismatch",
        retryable: true,
      }));
    expect(existsSync(storagePath)).toBe(false);
  });
});
