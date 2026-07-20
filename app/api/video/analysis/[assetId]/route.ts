import { NextResponse } from "next/server";
import { getVideoAnalysisBundle } from "../../../../../src/video/analysis-store";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ assetId: string }> }) {
  const { assetId } = await params;
  const bundle = getVideoAnalysisBundle(decodeURIComponent(assetId));
  if (!bundle) return NextResponse.json({ error: "Analysis not found" }, { status: 404 });
  return NextResponse.json({ bundle });
}
