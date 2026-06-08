import { NextResponse } from "next/server";

import { ingestVideoUrl } from "../../../../src/video/ingest";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const payload = (await request.json().catch(() => null)) as { url?: string } | null;
  const url = payload?.url?.trim();

  if (!url) {
    return NextResponse.json({ error: "Missing url" }, { status: 400 });
  }

  const asset = await ingestVideoUrl(url);
  return NextResponse.json({ asset });
}
