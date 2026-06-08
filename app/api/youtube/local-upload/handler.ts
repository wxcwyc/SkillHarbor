import { writeFile, mkdir } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { NextResponse } from "next/server";

import { ingestLocalVideo } from "../../../../src/youtube/local-ingest";
import type { IngestLocalVideoFn } from "../../../../src/youtube/local-ingest";
import { analyzeLocalVideoMedia } from "../../../../src/youtube/local-media-analysis";
import type { LocalVideoMediaAnalysis } from "../../../../src/youtube/local-media-analysis";

const UPLOAD_DIR = join(tmpdir(), "skillharbor-uploads");

type FileSaver = (path: string, file: Blob) => Promise<void>;
type MediaAnalyzer = (input: { storagePath: string }) => Promise<LocalVideoMediaAnalysis>;

export async function handleUpload(
  formData: FormData,
  deps?: { ingest?: IngestLocalVideoFn; saveFile?: FileSaver; analyzeMedia?: MediaAnalyzer }
): Promise<Response> {
  const file = formData.get("file");
  if (!(file instanceof Blob)) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }

  const mimeType = file.type || "application/octet-stream";
  if (!mimeType.startsWith("video/")) {
    return NextResponse.json(
      { error: `Unsupported file type: ${mimeType}. Only video files are accepted.` },
      { status: 422 }
    );
  }

  const filename = file instanceof File ? file.name : `upload-${Date.now()}.bin`;
  const sizeBytes = file.size;

  try {
    const saver = deps?.saveFile ?? defaultSaveFile;
    const ingest = deps?.ingest ?? ingestLocalVideo;
    const analyzeMedia = deps?.analyzeMedia ?? analyzeLocalVideoMedia;
    const storagePath = join(UPLOAD_DIR, `${Date.now()}-${filename}`);
    await saver(storagePath, file);

    const media = await analyzeMedia({ storagePath });
    const result = await ingest({
      originalFilename: filename,
      mimeType,
      sizeBytes,
      storagePath,
      durationMs: media.metadata?.durationMs
    });
    return NextResponse.json({ videoId: result.videoId });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Upload failed" },
      { status: 500 }
    );
  }
}

async function defaultSaveFile(storagePath: string, file: Blob): Promise<void> {
  await mkdir(UPLOAD_DIR, { recursive: true });
  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(storagePath, buffer);
}
