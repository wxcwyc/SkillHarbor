import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";

import { getRenderArtifact, getRenderJob, updateRenderJob } from "../../../../../src/video/render/store";

export const runtime = "nodejs";
type Context = { params: Promise<{ artifactId: string }> };

function parseRange(value: string | null, size: number) {
  if (!value?.startsWith("bytes=")) return null;
  const [startValue, endValue] = value.slice(6).split("-");
  const start = startValue ? Number(startValue) : 0;
  const end = endValue ? Number(endValue) : size - 1;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) return null;
  return { start, end: Math.min(end, size - 1) };
}

export async function GET(request: Request, context: Context) {
  const { artifactId } = await context.params;
  const artifact = getRenderArtifact(artifactId);
  const job = artifact ? getRenderJob(artifact.renderId) : null;
  const artifactIds = job?.artifactIds ?? (job?.artifactId ? [job.artifactId] : []);
  if (!artifact || !job || job.status !== "completed" || !artifactIds.includes(artifact.id)) {
    return NextResponse.json({ error: "Artifact not found" }, { status: 404 });
  }
  try {
    const file = await stat(artifact.storagePath);
    const range = parseRange(request.headers.get("range"), file.size);
    if (range && range.start >= file.size) return new Response(null, { status: 416, headers: { "content-range": `bytes */${file.size}` } });
    const start = range?.start ?? 0;
    const end = range?.end ?? file.size - 1;
    const extension = artifact.kind === "subtitle" ? "srt" : artifact.kind === "voiceover" ? (artifact.mimeType === "audio/wav" ? "wav" : "mp3") : artifact.kind === "delivery" ? "json" : "mp4";
    const headers = new Headers({ "content-type": artifact.mimeType, "accept-ranges": "bytes", "content-length": String(end - start + 1), "content-disposition": `attachment; filename="${artifact.outputPlanId}.${extension}"` });
    if (range) headers.set("content-range", `bytes ${start}-${end}/${file.size}`);
    const stream = createReadStream(artifact.storagePath, { start, end });
    return new Response(Readable.toWeb(stream) as ReadableStream, { status: range ? 206 : 200, headers });
  } catch {
    updateRenderJob(job.id, { status: "failed", stage: "failed", retryable: true, error: "media_missing" });
    return NextResponse.json({ error: "Artifact file is missing" }, { status: 410 });
  }
}
