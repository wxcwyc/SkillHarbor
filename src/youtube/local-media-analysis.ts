import {
  analyzeFfprobeMetadata,
  createFfmpegAudioAnalyzer,
  createFfmpegSceneDetector
} from "./highlights/signals/ffmpeg";
import type { FfmpegExecFile, LocalVideoMetadata } from "./highlights/signals/ffmpeg";
import { extractAudioSignals } from "./highlights/signals/audio";
import { extractSceneChangeSignals } from "./highlights/signals/scene-change";
import type { HighlightSignal } from "./highlights/signals/types";

export type LocalMediaUnavailableSource = "metadata" | "audio" | "sceneChange";

export type AnalyzeLocalVideoMediaInput = {
  storagePath: string;
  ffmpegPath?: string;
  ffprobePath?: string;
  execFile?: FfmpegExecFile;
};

export type LocalVideoMediaAnalysis = {
  metadata?: LocalVideoMetadata;
  signals: HighlightSignal[];
  unavailable: LocalMediaUnavailableSource[];
};

export async function analyzeLocalVideoMedia(
  input: AnalyzeLocalVideoMediaInput
): Promise<LocalVideoMediaAnalysis> {
  const unavailable: LocalMediaUnavailableSource[] = [];
  const signals: HighlightSignal[] = [];

  const metadataResult = await analyzeFfprobeMetadata(input.storagePath, {
    ffprobePath: input.ffprobePath,
    execFile: input.execFile
  });
  const metadata = metadataResult.available ? metadataResult.metadata : undefined;
  if (!metadataResult.available) {
    unavailable.push("metadata");
  }

  const audioResult = await extractAudioSignals({
    analyzer: createFfmpegAudioAnalyzer(input.storagePath, {
      ffmpegPath: input.ffmpegPath,
      execFile: input.execFile
    })
  });
  if (audioResult.available) {
    signals.push(...audioResult.signals);
  } else {
    unavailable.push("audio");
  }

  const sceneResult = await extractSceneChangeSignals({
    detector: createFfmpegSceneDetector(input.storagePath, {
      ffmpegPath: input.ffmpegPath,
      execFile: input.execFile
    })
  });
  if (sceneResult.available) {
    signals.push(...sceneResult.signals);
  } else {
    unavailable.push("sceneChange");
  }

  return { metadata, signals, unavailable };
}
