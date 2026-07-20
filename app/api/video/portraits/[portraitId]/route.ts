import { NextResponse } from "next/server";
import { updateVideoOpsJob } from "../../../../../src/video/job-store";
import { confirmVideoPortrait, getVideoPortrait, updateVideoPortrait } from "../../../../../src/video/portrait/store";

export const runtime = "nodejs";

export async function PATCH(request: Request, { params }: { params: Promise<{ portraitId: string }> }) {
  const body = await request.json().catch(() => null) as { action?: string; summary?: string } | null;
  const { portraitId } = await params;
  const existing = getVideoPortrait(decodeURIComponent(portraitId));
  if (!existing) return NextResponse.json({ error: "Portrait not found" }, { status: 404 });
  if (body?.action !== "confirm") return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  if (typeof body.summary === "string") updateVideoPortrait(existing.id, { summary: body.summary });
  const portrait = confirmVideoPortrait(existing.id);
  updateVideoOpsJob(existing.jobId, { status: "portrait_confirmed" });
  return NextResponse.json({ portrait });
}
