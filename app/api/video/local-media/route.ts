import { open, stat } from "node:fs/promises";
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

async function createCancelableFileStream(path: string, start: number, end: number) {
  const file = await open(path, "r");
  let position = start;
  let stopped = false;
  let fileClosed = false;

  async function closeFile() {
    if (fileClosed) return;
    fileClosed = true;
    await file.close().catch(() => undefined);
  }

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (stopped) return;
      const length = Math.min(64 * 1024, end - position + 1);
      if (length <= 0) {
        stopped = true;
        controller.close();
        await closeFile();
        return;
      }
      const buffer = Buffer.allocUnsafe(length);
      try {
        const { bytesRead } = await file.read(buffer, 0, length, position);
        if (stopped) return;
        if (bytesRead === 0) {
          stopped = true;
          controller.close();
          await closeFile();
          return;
        }
        position += bytesRead;
        controller.enqueue(new Uint8Array(buffer.buffer, buffer.byteOffset, bytesRead));
        if (position > end) {
          stopped = true;
          controller.close();
          await closeFile();
        }
      } catch (error) {
        if (stopped) return;
        stopped = true;
        controller.error(error);
        await closeFile();
      }
    },
    async cancel() {
      stopped = true;
      await closeFile();
    },
  });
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
    const stream = await createCancelableFileStream(record.storagePath, start, end);
    const headers = new Headers({
      "content-type": record.mimeType || "application/octet-stream",
      "accept-ranges": "bytes",
      "content-length": String(contentLength),
    });

    if (range) {
      headers.set("content-range", `bytes ${start}-${end}/${fileStat.size}`);
    }

    return new Response(stream, {
      status: range ? 206 : 200,
      headers,
    });
  } catch {
    return NextResponse.json({ error: "Local video file not found" }, { status: 404 });
  }
}
