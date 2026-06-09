import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";

import { getLocalVideoRecord } from "../../../../src/youtube/local-ingest";

export const runtime = "nodejs";

function parseRange(range: string | null, size: number) {
  if (!range?.startsWith("bytes=")) {
    return null;
  }

  const [startRaw, endRaw] = range.slice("bytes=".length).split("-");
  const start = startRaw ? Number(startRaw) : 0;
  const end = endRaw ? Number(endRaw) : size - 1;

  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0) {
    return null;
  }

  if (endRaw && end < start) {
    return null;
  }

  return {
    start,
    end: Math.min(end, size - 1),
  };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const videoId = searchParams.get("videoId")?.trim();

  if (!videoId) {
    return NextResponse.json({ error: "Missing videoId" }, { status: 400 });
  }

  const record = getLocalVideoRecord(videoId);
  if (!record) {
    return NextResponse.json({ error: "Local video not found" }, { status: 404 });
  }

  try {
    const fileStat = await stat(record.storagePath);
    const range = parseRange(request.headers.get("range"), fileStat.size);
    if (range && range.start >= fileStat.size) {
      return new Response(null, {
        status: 416,
        headers: {
          "content-range": `bytes */${fileStat.size}`,
        },
      });
    }
    const start = range?.start ?? 0;
    const end = range?.end ?? fileStat.size - 1;
    const contentLength = end - start + 1;
    const stream = createReadStream(record.storagePath, { start, end });
    const headers = new Headers({
      "content-type": record.mimeType || "application/octet-stream",
      "accept-ranges": "bytes",
      "content-length": String(contentLength),
    });

    if (range) {
      headers.set("content-range", `bytes ${start}-${end}/${fileStat.size}`);
    }

    return new Response(Readable.toWeb(stream) as ReadableStream, {
      status: range ? 206 : 200,
      headers,
    });
  } catch {
    return NextResponse.json({ error: "Local video file not found" }, { status: 404 });
  }
}
