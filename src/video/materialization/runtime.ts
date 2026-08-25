import { execFile as execFileCallback } from "node:child_process";
import { mkdirSync, statSync, unlinkSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { promisify } from "node:util";

import { getVideoAsset } from "../asset-store";
import { videoOpsStorePath } from "../persistence";
import {
  MaterializationExecutionError,
  type ExecutorDependencies,
} from "./executor";
import { normalizeMaterializedSegment } from "./ffmpeg";
import { createOnlineMediaResolverRegistry } from "./registry";
import { createYouTubeMediaResolver } from "./resolvers/youtube";
import type { MaterializationQuality } from "./types";
import type { MaterializationLogEvent } from "./logging";
import { downloadSectionWithYtDlp, inspectWithYtDlp } from "./yt-dlp-runner";

const execFileAsync = promisify(execFileCallback);
const RANGE_PADDING_MS = 2_000;
const DURATION_TOLERANCE_MS = 250;

type DownloadSection = (input: {
  sourceUrl: string;
  outputTemplate: string;
  allowedOutputDir: string;
  startMs: number;
  endMs: number;
  quality: MaterializationQuality;
  binaryPath?: string;
  cookiesPath?: string;
}) => Promise<{ inputPath: string; inputStartMs: number; inputEndMs: number }>;

type ProbeResult = {
  durationMs: number;
  sizeBytes: number;
  hasVideo: boolean;
  hasAudio: boolean;
};

function isChildPath(path: string, root: string) {
  const fromRoot = relative(resolve(root), resolve(path));
  return Boolean(fromRoot) && !fromRoot.startsWith("..") && !isAbsolute(fromRoot);
}

async function defaultProbeSegment(storagePath: string): Promise<ProbeResult> {
  const [file, result] = await Promise.all([
    Promise.resolve(statSync(storagePath)),
    execFileAsync("ffprobe", [
      "-v", "error",
      "-show_entries", "format=duration:stream=codec_type",
      "-of", "json",
      storagePath,
    ]),
  ]);
  const parsed = JSON.parse(result.stdout) as {
    format?: { duration?: string };
    streams?: Array<{ codec_type?: string }>;
  };
  return {
    durationMs: Math.round(Number(parsed.format?.duration ?? 0) * 1_000),
    sizeBytes: file.size,
    hasVideo: parsed.streams?.some((stream) => stream.codec_type === "video") ?? false,
    hasAudio: parsed.streams?.some((stream) => stream.codec_type === "audio") ?? false,
  };
}

export function createMaterializationExecutorDependencies(options: {
  mediaRoot?: string;
  ytDlpPath?: string;
  ytDlpCookiesPath?: string;
  downloadSection?: DownloadSection;
  normalize?: typeof normalizeMaterializedSegment;
  probeSegment?: (storagePath: string) => Promise<ProbeResult>;
  onEvent?: (event: MaterializationLogEvent) => void;
} = {}): ExecutorDependencies {
  const mediaRoot = options.mediaRoot ?? videoOpsStorePath("media/materialized");
  const temporaryRoot = join(mediaRoot, "tmp");
  const ytDlpPath = options.ytDlpPath ?? (process.env.YT_DLP_PATH?.trim() || undefined);
  const ytDlpCookiesPath = options.ytDlpCookiesPath
    ?? (process.env.YT_DLP_COOKIES_PATH?.trim() || undefined);
  const downloadSection = options.downloadSection ?? ((input) => downloadSectionWithYtDlp(input));
  const normalize = options.normalize ?? normalizeMaterializedSegment;
  const probeSegment = options.probeSegment ?? defaultProbeSegment;
  mkdirSync(temporaryRoot, { recursive: true });

  return {
    registry: createDefaultOnlineMediaResolverRegistry({ ytDlpPath, ytDlpCookiesPath }),
    onEvent: options.onEvent,
    getAsset(id) {
      const asset = getVideoAsset(id);
      if (!asset || asset.inputType !== "url" || !asset.originalUrl) return null;
      return { id: asset.id, source: asset.source, originalUrl: asset.originalUrl };
    },
    async fetchSegment({ media, segment }) {
      const paddedStartMs = Math.max(0, segment.sourceStartMs - RANGE_PADDING_MS);
      const paddedEndMs = Math.min(media.durationMs, segment.sourceEndMs + RANGE_PADDING_MS);
      const fetched = await downloadSection({
        sourceUrl: media.sourceUrl,
        outputTemplate: join(temporaryRoot, `${segment.id}.coarse.%(ext)s`),
        allowedOutputDir: temporaryRoot,
        startMs: paddedStartMs,
        endMs: paddedEndMs,
        quality: segment.quality,
        binaryPath: ytDlpPath,
        cookiesPath: ytDlpCookiesPath,
      });
      return {
        inputPath: fetched.inputPath,
        inputStartMs: segment.sourceStartMs - paddedStartMs,
        inputEndMs: segment.sourceEndMs - paddedStartMs,
      };
    },
    async normalizeSegment({ fetched, segment }) {
      const outputPath = join(mediaRoot, `${segment.id}.mp4`);
      try {
        await normalize({
          inputPath: fetched.inputPath,
          outputPath,
          inputStartMs: fetched.inputStartMs,
          inputEndMs: fetched.inputEndMs,
          allowedOutputDir: mediaRoot,
        });
        return outputPath;
      } catch (error) {
        if (isChildPath(outputPath, mediaRoot)) {
          try { unlinkSync(outputPath); } catch { /* FFmpeg may have failed before creating output. */ }
        }
        throw error;
      } finally {
        if (isChildPath(fetched.inputPath, temporaryRoot)) {
          try { unlinkSync(fetched.inputPath); } catch { /* The temporary download may not exist after failure. */ }
        }
      }
    },
    async validateSegment({ storagePath, segment }) {
      try {
        const result = await probeSegment(storagePath);
        if (!result.hasVideo) throw new MaterializationExecutionError("video_stream_missing", false);
        if (!result.hasAudio) throw new MaterializationExecutionError("audio_stream_missing", false);
        const expectedDurationMs = segment.sourceEndMs - segment.sourceStartMs;
        if (Math.abs(result.durationMs - expectedDurationMs) > DURATION_TOLERANCE_MS) {
          throw new MaterializationExecutionError("duration_mismatch", true);
        }
        return { durationMs: result.durationMs, sizeBytes: result.sizeBytes };
      } catch (error) {
        if (isChildPath(storagePath, mediaRoot)) {
          try { unlinkSync(storagePath); } catch { /* Invalid output may already be gone. */ }
        }
        throw error;
      }
    },
  };
}

export function createDefaultOnlineMediaResolverRegistry(options: {
  ytDlpPath?: string;
  ytDlpCookiesPath?: string;
} = {}) {
  return createOnlineMediaResolverRegistry([
    createYouTubeMediaResolver({
      inspect: (sourceUrl) => inspectWithYtDlp(sourceUrl, {
        binaryPath: options.ytDlpPath,
        cookiesPath: options.ytDlpCookiesPath,
      }),
    }),
  ]);
}
