import { execFile as execFileCallback } from "node:child_process";
import { existsSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { promisify } from "node:util";

import type { MaterializationQuality } from "./types";

const execFileAsync = promisify(execFileCallback);
const DEFAULT_MAX_BYTES = 512 * 1024 * 1024;
const MAX_SECTION_DURATION_MS = 10 * 60 * 1000;

type RunCommand = (
  file: string,
  args: string[],
  options: { timeout: number; maxBuffer: number; windowsHide: boolean },
) => Promise<{ stdout: string; stderr: string }>;

type InspectMetadata = {
  duration?: number | null;
  formats?: Array<{
    url?: string;
    protocol?: string;
    vcodec?: string;
    acodec?: string;
    width?: number;
    height?: number;
    tbr?: number;
    abr?: number;
  }>;
};

type SectionInput = {
  sourceUrl: string;
  outputTemplate: string;
  allowedOutputDir?: string;
  startMs: number;
  endMs: number;
  quality: MaterializationQuality;
  maxBytes?: number;
  binaryPath?: string;
};

function seconds(milliseconds: number) {
  return String(milliseconds / 1_000);
}

function assertSectionRange(startMs: number, endMs: number) {
  if (
    !Number.isFinite(startMs)
    || !Number.isFinite(endMs)
    || startMs < 0
    || endMs <= startMs
    || endMs - startMs > MAX_SECTION_DURATION_MS
  ) {
    throw new Error("invalid_download_section_range");
  }
}

function assertChildPath(path: string, allowedOutputDir: string) {
  const pathFromRoot = relative(resolve(allowedOutputDir), resolve(path));
  if (!pathFromRoot || pathFromRoot.startsWith("..") || isAbsolute(pathFromRoot)) {
    throw new Error("invalid_download_output_path");
  }
}

function cleanupGeneratedOutputs(outputTemplate: string, allowedOutputDir: string) {
  const outputDirectory = dirname(resolve(outputTemplate));
  const prefix = basename(outputTemplate).split("%(", 1)[0];
  if (!prefix || (resolve(outputDirectory) !== resolve(allowedOutputDir)
    && !isChildPath(outputDirectory, allowedOutputDir))) return;
  let names: string[];
  try { names = readdirSync(outputDirectory); } catch { return; }
  for (const name of names) {
    if (!name.startsWith(prefix)) continue;
    const path = join(outputDirectory, name);
    try { unlinkSync(path); } catch { /* Ignore files already removed by the extractor. */ }
  }
}

function isChildPath(path: string, root: string) {
  const fromRoot = relative(resolve(root), resolve(path));
  return Boolean(fromRoot) && !fromRoot.startsWith("..") && !isAbsolute(fromRoot);
}

export function buildYtDlpInspectCommand(input: { sourceUrl: string; binaryPath?: string }) {
  return {
    file: input.binaryPath ?? "yt-dlp",
    args: [
      "--ignore-config",
      "--no-playlist",
      "--skip-download",
      "--dump-single-json",
      "--no-warnings",
      input.sourceUrl,
    ],
  };
}

export async function inspectWithYtDlp(
  sourceUrl: string,
  options: { binaryPath?: string; run?: RunCommand; timeoutMs?: number } = {},
) {
  const command = buildYtDlpInspectCommand({ sourceUrl, binaryPath: options.binaryPath });
  const result = await (options.run ?? execFileAsync)(command.file, command.args, {
    timeout: options.timeoutMs ?? 30_000,
    maxBuffer: 4_000_000,
    windowsHide: true,
  });
  try {
    return JSON.parse(result.stdout) as InspectMetadata;
  } catch (cause) {
    throw new Error("yt_dlp_invalid_metadata", { cause });
  }
}

export function buildYtDlpSectionCommand(input: SectionInput) {
  assertSectionRange(input.startMs, input.endMs);
  const height = input.quality === "1080p" ? 1080 : 720;
  return {
    file: input.binaryPath ?? "yt-dlp",
    args: [
      "--ignore-config",
      "--no-playlist",
      "--no-warnings",
      "--no-progress",
      "--force-overwrites",
      "--download-sections", `*${seconds(input.startMs)}-${seconds(input.endMs)}`,
      "--force-keyframes-at-cuts",
      "--format", `bv*[height<=${height}]+ba/b[height<=${height}]`,
      "--merge-output-format", "mp4",
      "--max-filesize", String(input.maxBytes ?? DEFAULT_MAX_BYTES),
      "--output", input.outputTemplate,
      "--print", "after_move:filepath",
      input.sourceUrl,
    ],
  };
}

export async function checkYtDlpHealth(options: {
  binaryPath?: string;
  run?: RunCommand;
} = {}) {
  const file = options.binaryPath ?? "yt-dlp";
  try {
    const result = await (options.run ?? execFileAsync)(file, ["--ignore-config", "--version"], {
      timeout: 10_000,
      maxBuffer: 100_000,
      windowsHide: true,
    });
    const version = result.stdout.trim().split(/\r?\n/)[0];
    if (!version) throw new Error("yt_dlp_version_unavailable");
    return { available: true as const, version };
  } catch (cause) {
    throw new Error("yt_dlp_unavailable", { cause });
  }
}

export async function downloadSectionWithYtDlp(
  input: SectionInput,
  options: { run?: RunCommand; timeoutMs?: number } = {},
) {
  const allowedOutputDir = input.allowedOutputDir ?? resolve(input.outputTemplate, "..");
  assertChildPath(input.outputTemplate, allowedOutputDir);
  const command = buildYtDlpSectionCommand(input);
  try {
    const result = await (options.run ?? execFileAsync)(command.file, command.args, {
      timeout: options.timeoutMs ?? 300_000,
      maxBuffer: 1_000_000,
      windowsHide: true,
    });
    const reportedPath = result.stdout.trim().split(/\r?\n/).filter(Boolean).at(-1);
    if (!reportedPath) throw new Error("download_output_missing");
    assertChildPath(reportedPath, allowedOutputDir);
    if (!existsSync(reportedPath)) throw new Error("download_output_missing");

    const maxBytes = input.maxBytes ?? DEFAULT_MAX_BYTES;
    if (statSync(reportedPath).size > maxBytes) throw new Error("download_output_too_large");
    return {
      inputPath: reportedPath,
      inputStartMs: 0,
      inputEndMs: input.endMs - input.startMs,
    };
  } catch (error) {
    cleanupGeneratedOutputs(input.outputTemplate, allowedOutputDir);
    throw error;
  }
}
