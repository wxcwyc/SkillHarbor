import { execFile as nodeExecFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import type { OcrRegion } from "./ocr-change";
import type { ExtractedVisualFrame, FrameOcrResult } from "./visual";

type TesseractExecFile = (
  file: string,
  args: string[],
) => Promise<{ stdout: string; stderr: string }>;

type TesseractFrameOcrOptions = {
  executablePath?: string;
  language?: string;
  execFile?: TesseractExecFile;
};

const execFileAsync = promisify(nodeExecFile) as unknown as TesseractExecFile;

function boundedRatio(value: number, maximum: number) {
  if (maximum <= 0) return 0;
  return Math.min(1, Math.max(0, value / maximum));
}

export function parseTesseractTsv(
  tsv: string,
  timestampMs: number,
): (FrameOcrResult & { regions: OcrRegion[] }) | null {
  const [headerLine, ...lines] = tsv.trim().split(/\r?\n/);
  if (!headerLine) return null;
  const headers = headerLine.split("\t");
  const column = (name: string) => headers.indexOf(name);
  const indexes = {
    left: column("left"),
    top: column("top"),
    width: column("width"),
    height: column("height"),
    confidence: column("conf"),
    text: column("text"),
  };
  if (Object.values(indexes).some((index) => index < 0)) return null;

  const words = lines.flatMap((line) => {
    const values = line.split("\t");
    const text = values[indexes.text]?.trim() ?? "";
    const confidence = Number(values[indexes.confidence]);
    const left = Number(values[indexes.left]);
    const top = Number(values[indexes.top]);
    const width = Number(values[indexes.width]);
    const height = Number(values[indexes.height]);
    if (!text || ![confidence, left, top, width, height].every(Number.isFinite) || confidence < 0) return [];
    return [{ text, confidence, left, top, width, height }];
  });
  if (words.length === 0) return null;

  const canvasWidth = Math.max(...words.map((word) => word.left + word.width), 1);
  const canvasHeight = Math.max(...words.map((word) => word.top + word.height), 1);
  const regions = words.map((word): OcrRegion => ({
    x: boundedRatio(word.left, canvasWidth),
    y: boundedRatio(word.top, canvasHeight),
    width: boundedRatio(word.width, canvasWidth),
    height: boundedRatio(word.height, canvasHeight),
  }));
  const confidence = words.reduce((total, word) => total + word.confidence, 0) / words.length / 100;
  return {
    timestampMs,
    text: words.map((word) => word.text).join(" "),
    confidence: Math.min(1, Math.max(0, confidence)),
    regions,
  };
}

function isUnavailableError(error: unknown) {
  if (!error || typeof error !== "object" || !("code" in error)) return false;
  return ["ENOENT", "EACCES", "EPERM"].includes(String(error.code));
}

export function createTesseractFrameOcr(options: TesseractFrameOcrOptions = {}) {
  const executablePath = options.executablePath?.trim();
  return async (frames: ExtractedVisualFrame[]): Promise<FrameOcrResult[]> => {
    if (!executablePath || frames.length === 0) return [];
    const workDir = await mkdtemp(join(tmpdir(), "skillharbor-ocr-"));
    try {
      const results: FrameOcrResult[] = [];
      for (const [index, frame] of frames.entries()) {
        const imagePath = join(workDir, `frame-${index}.jpg`);
        await writeFile(imagePath, Buffer.from(await frame.image.arrayBuffer()));
        let stdout: string;
        try {
          ({ stdout } = await (options.execFile ?? execFileAsync)(executablePath, [
            imagePath,
            "stdout",
            "-l",
            options.language ?? "eng",
            "tsv",
          ]));
        } catch (error) {
          if (isUnavailableError(error)) return [];
          continue;
        }
        const parsed = parseTesseractTsv(stdout, frame.timestampMs);
        if (parsed) results.push(parsed);
      }
      return results;
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  };
}
