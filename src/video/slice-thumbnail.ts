import { createHash } from "node:crypto";
import { execFile as nodeExecFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { resolveFfmpegBinaries, type FfmpegExecFile } from "../youtube/highlights/signals/ffmpeg";
import { getVideoAsset } from "./asset-store";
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
  const cacheDir = options.cacheDir ?? join(VIDEOOPS_DATA_DIR, "thumbnails");
  const key = createHash("sha1")
    .update(`${asset.id}:${asset.updatedAt}:${boundedTimestampMs}`)
    .digest("hex");
  const outputPath = join(cacheDir, `${key}.jpg`);
  if (existsSync(outputPath)) return { kind: "file", path: outputPath };

  const current = pending.get(outputPath);
  if (current) return current;

  const work = (async (): Promise<SliceThumbnail | null> => {
    const ffmpeg = options.ffmpegPath ?? resolveFfmpegBinaries().ffmpeg;
    if (!ffmpeg) return remoteThumbnail(asset.thumbnailUrl);
    try {
      await mkdir(cacheDir, { recursive: true });
      await (options.execFile ?? execFileAsync)(ffmpeg, [
        "-v", "error",
        "-ss", (boundedTimestampMs / 1000).toFixed(3),
        "-i", asset.storagePath!,
        "-frames:v", "1",
        "-vf", "scale=480:-2",
        "-q:v", "4",
        "-y", outputPath,
      ]);
      return existsSync(outputPath)
        ? { kind: "file", path: outputPath }
        : remoteThumbnail(asset.thumbnailUrl);
    } catch {
      return remoteThumbnail(asset.thumbnailUrl);
    }
  })();

  pending.set(outputPath, work);
  try {
    return await work;
  } finally {
    pending.delete(outputPath);
  }
}
