import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";

import {
  resolveMaterializedSegmentThumbnail,
  resolveSliceThumbnail,
} from "../../../../src/video/slice-thumbnail";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const segmentId = searchParams.get("segmentId")?.trim();
  const assetId = searchParams.get("assetId")?.trim();
  const timestampMs = Number(searchParams.get("timestampMs"));
  if (!segmentId && (!assetId || !Number.isFinite(timestampMs) || timestampMs < 0)) {
    return NextResponse.json({ error: "Invalid slice thumbnail request" }, { status: 400 });
  }

  const thumbnail = segmentId
    ? await resolveMaterializedSegmentThumbnail(segmentId)
    : await resolveSliceThumbnail(assetId!, timestampMs);
  if (!thumbnail) {
    return NextResponse.json({ error: "Slice thumbnail unavailable" }, { status: 404 });
  }
  if (thumbnail.kind === "remote") {
    return NextResponse.redirect(thumbnail.url, 307);
  }

  try {
    return new Response(await readFile(thumbnail.path), {
      headers: {
        "content-type": "image/jpeg",
        "cache-control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return NextResponse.json({ error: "Slice thumbnail unavailable" }, { status: 404 });
  }
}
