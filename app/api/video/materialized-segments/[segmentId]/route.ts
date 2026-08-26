import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";

import { getMaterializedSegment } from "../../../../../src/video/materialization/store";
import { VIDEOOPS_DATA_DIR } from "../../../../../src/video/persistence";

export const runtime = "nodejs";

type Context = { params: Promise<{ segmentId: string }> };

function isChildPath(candidate: string, root: string) {
  const child = relative(root, candidate);
  return Boolean(child) && !child.startsWith("..") && !isAbsolute(child);
}

function parseRange(value: string | null, size: number) {
  if (!value) return { kind: "full" as const };
  if (!value.startsWith("bytes=") || value.includes(",")) return { kind: "invalid" as const };
  const match = /^(\d*)-(\d*)$/.exec(value.slice(6));
  if (!match || (!match[1] && !match[2])) return { kind: "invalid" as const };

  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isInteger(suffixLength) || suffixLength <= 0) return { kind: "invalid" as const };
    return {
      kind: "partial" as const,
      start: Math.max(0, size - suffixLength),
      end: size - 1,
    };
  }

  const start = Number(match[1]);
  const requestedEnd = match[2] ? Number(match[2]) : size - 1;
  if (
    !Number.isInteger(start)
    || !Number.isInteger(requestedEnd)
    || start < 0
    || start >= size
    || requestedEnd < start
  ) {
    return { kind: "invalid" as const };
  }
  return { kind: "partial" as const, start, end: Math.min(requestedEnd, size - 1) };
}

export async function GET(request: Request, context: Context) {
  const { segmentId } = await context.params;
  const segment = await getMaterializedSegment(segmentId);
  if (segment?.status !== "ready" || !segment.storagePath) {
    return NextResponse.json({ error: "Materialized segment not found" }, { status: 404 });
  }

  try {
    const [rootPath, storagePath] = await Promise.all([
      realpath(join(VIDEOOPS_DATA_DIR, "media", "materialized")),
      realpath(segment.storagePath),
    ]);
    if (!isChildPath(storagePath, rootPath)) {
      return NextResponse.json({ error: "Materialized segment not found" }, { status: 404 });
    }

    const file = await stat(storagePath);
    if (!file.isFile() || file.size <= 0) {
      return NextResponse.json({ error: "Materialized segment not found" }, { status: 404 });
    }

    const range = parseRange(request.headers.get("range"), file.size);
    if (range.kind === "invalid") {
      return new Response(null, {
        status: 416,
        headers: { "content-range": `bytes */${file.size}` },
      });
    }
    const start = range.kind === "partial" ? range.start : 0;
    const end = range.kind === "partial" ? range.end : file.size - 1;
    const headers = new Headers({
      "content-type": "video/mp4",
      "accept-ranges": "bytes",
      "content-length": String(end - start + 1),
      "content-disposition": `inline; filename="${segment.id}.mp4"`,
      "cache-control": "private, max-age=3600",
    });
    if (range.kind === "partial") {
      headers.set("content-range", `bytes ${start}-${end}/${file.size}`);
    }
    const stream = createReadStream(storagePath, { start, end });
    return new Response(Readable.toWeb(stream) as ReadableStream, {
      status: range.kind === "partial" ? 206 : 200,
      headers,
    });
  } catch {
    return NextResponse.json({ error: "Materialized segment not found" }, { status: 404 });
  }
}
