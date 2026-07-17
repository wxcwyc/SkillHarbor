import { NextResponse } from "next/server";

import { confirmVideoPortrait, getVideoPortrait, updateVideoPortrait } from "../../../../../src/video/portrait/store";
import { refreshVideoPortraitStaleness } from "../../../../../src/video/portrait/staleness";
import type { UpdateVideoPortraitInput } from "../../../../../src/video/portrait/types";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ portraitId: string }> },
) {
  const { portraitId } = await context.params;
  const portrait = refreshVideoPortraitStaleness(decodeURIComponent(portraitId));
  if (!portrait) return NextResponse.json({ error: "Video portrait not found" }, { status: 404 });
  return NextResponse.json({ portrait });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ portraitId: string }> },
) {
  const { portraitId } = await context.params;
  const id = decodeURIComponent(portraitId);
  const existing = refreshVideoPortraitStaleness(id) ?? getVideoPortrait(id);
  if (!existing) return NextResponse.json({ error: "Video portrait not found" }, { status: 404 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid portrait update" }, { status: 400 });
  try {
    if (body.action === "confirm") {
      const confirmedBy = typeof body.confirmedBy === "string" ? body.confirmedBy.trim() : undefined;
      const portrait = confirmVideoPortrait(id, confirmedBy);
      return NextResponse.json({ portrait });
    }
    const update: UpdateVideoPortraitInput = {};
    if (typeof body.summary === "string" && body.summary.trim()) update.summary = body.summary.trim();
    if (Array.isArray(body.structure)) update.structure = body.structure.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
    if (Array.isArray(body.integrityConstraints)) update.integrityConstraints = body.integrityConstraints.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
    if (Object.keys(update).length === 0) return NextResponse.json({ error: "No supported portrait fields" }, { status: 400 });
    return NextResponse.json({ portrait: updateVideoPortrait(id, update) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Portrait update failed" }, { status: 409 });
  }
}
