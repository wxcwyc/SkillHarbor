import { createHash } from "node:crypto";
import { execFile as nodeExecFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, realpath } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import { promisify } from "node:util";

import { resolveFfmpegBinaries, type FfmpegExecFile } from "../youtube/highlights/signals/ffmpeg";
import { getVideoAsset } from "./asset-store";
import { getMaterializedSegment } from "./materialization/store";
import { VIDEOOPS_DATA_DIR } from "./persistence";

export type SliceThumbnail =
  | { kind: "file"; path: string }
  | { kind: "remote"; url: string };

type Options = {
  cacheDir?: string;
  ffmpegPath?: string;
  execFile?: FfmpegExecFile;
};

const execFileAsync = promisify(nodeExecFile) as unknown as FfmpegExecFile;
const pending = new Map<string, Promise<SliceThumbnail | null>>();

function isChildPath(candidate: string, root: string) {
  const child = relative(root, candidate);
  return Boolean(child) && !child.startsWith("..") && !isAbsolute(child);
}

function remoteThumbnail(url: string | undefined): SliceThumbnail | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? { kind: "remote", url: parsed.toString() }
      : null;
  } catch {
    return null;
  }
}

async function extractLocalThumbnail(input: {
  sourcePath: string;
  timestampMs: number;
  cacheKey: string;
  fallback: SliceThumbnail | null;
  options: Options;
}) {
  const cacheDir = input.options.cacheDir ?? join(VIDEOOPS_DATA_DIR, "thumbnails");
  const key = createHash("sha1").update(input.cacheKey).digest("hex");
  const outputPath = join(cacheDir, `${key}.jpg`);
  if (existsSync(outputPath)) return { kind: "file" as const, path: outputPath };

  const current = pending.get(outputPath);
  if (current) return current;

  const work = (async (): Promise<SliceThumbnail | null> => {
    const ffmpeg = input.options.ffmpegPath ?? resolveFfmpegBinaries().ffmpeg;
    if (!ffmpeg) return input.fallback;
    try {
      await mkdir(cacheDir, { recursive: true });
      await (input.options.execFile ?? execFileAsync)(ffmpeg, [
        "-v", "error",
        "-ss", (input.timestampMs / 1000).toFixed(3),
        "-i", input.sourcePath,
        "-frames:v", "1",
        "-vf", "scale=480:-2",
        "-q:v", "4",
        "-y", outputPath,
      ]);
      return existsSync(outputPath)
        ? { kind: "file", path: outputPath }
        : input.fallback;
    } catch {
      return input.fallback;
    }
  })();

  pending.set(outputPath, work);
  try {
    return await work;
  } finally {
    pending.delete(outputPath);
  }
}

export async function resolveSliceThumbnail(
  assetId: string,
  timestampMs: number,
  options: Options = {},
): Promise<SliceThumbnail | null> {
  const asset = getVideoAsset(assetId);
  if (!asset || !Number.isFinite(timestampMs) || timestampMs < 0) return null;
  if (!asset.storagePath || !existsSync(asset.storagePath)) {
    return remoteThumbnail(asset.thumbnailUrl);
  }

  const boundedTimestampMs = Math.min(
    Math.max(0, Math.round(timestampMs)),
    Math.max(0, (asset.durationMs ?? timestampMs + 1) - 1),
  );
  return extractLocalThumbnail({
    sourcePath: asset.storagePath,
    timestampMs: boundedTimestampMs,
    cacheKey: `${asset.id}:${asset.updatedAt}:${boundedTimestampMs}`,
    fallback: remoteThumbnail(asset.thumbnailUrl),
    options,
  });
}

export async function resolveMaterializedSegmentThumbnail(
  segmentId: string,
  options: Options = {},
): Promise<SliceThumbnail | null> {
  const segment = await getMaterializedSegment(segmentId);
  const fallback = remoteThumbnail(segment ? getVideoAsset(segment.sourceAssetId)?.thumbnailUrl : undefined);
  if (segment?.status !== "ready" || !segment.storagePath) return fallback;

  try {
    const [rootPath, storagePath] = await Promise.all([
      realpath(join(VIDEOOPS_DATA_DIR, "media", "materialized")),
      realpath(segment.storagePath),
    ]);
    if (!isChildPath(storagePath, rootPath)) return fallback;
    const timestampMs = Math.min(100, Math.max(0, (segment.durationMs ?? 101) - 1));
    return extractLocalThumbnail({
      sourcePath: storagePath,
      timestampMs,
      cacheKey: `${segment.id}:${segment.updatedAt}:${timestampMs}`,
      fallback,
      options,
    });
  } catch {
    return fallback;
  }
}
