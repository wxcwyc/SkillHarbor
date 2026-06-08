import { NextResponse } from "next/server";

import { analyzeVideoAsset } from "../../../../src/video/analyze";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    assetId?: string;
    transcriptText?: string;
    ocrText?: string[];
    visualSummary?: string;
  } | null;

  if (!body?.assetId) {
    return NextResponse.json({ error: "Missing assetId" }, { status: 400 });
  }

  try {
    const bundle = await analyzeVideoAsset(body.assetId, {
      transcriptText: body.transcriptText,
      ocrText: body.ocrText,
      visualSummary: body.visualSummary,
    });
    return NextResponse.json({ bundle });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to analyze video" },
      { status: 500 }
    );
  }
}
