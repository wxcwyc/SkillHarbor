import { NextResponse } from "next/server";

import { createCreativeBrief, refreshCreativeBriefStaleness } from "../../../../src/video/brief/service";
import { listCreativeBriefs } from "../../../../src/video/brief/store";
import type { CreateCreativeBriefRequest } from "../../../../src/video/brief/types";
import { VIDEO_SOURCES, type VideoObjective, type VideoSource } from "../../../../src/video/types";

export const runtime = "nodejs";

const OBJECTIVES = new Set<VideoObjective>(["growth", "conversion", "seeding", "education", "entertainment", "brand"]);

function string(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function strings(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim())
    : undefined;
}

export async function GET(request: Request) {
  const jobId = string(new URL(request.url).searchParams.get("jobId"));
  if (!jobId) return NextResponse.json({ error: "jobId is required" }, { status: 400 });
  const briefs = listCreativeBriefs({ jobId }).map((brief) => refreshCreativeBriefStaleness(brief.id) ?? brief);
  return NextResponse.json({ briefs });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const jobId = string(body?.jobId);
  const videoPortraitId = string(body?.videoPortraitId);
  const objective = string(body?.objective) as VideoObjective | undefined;
  const platforms = strings(body?.targetPlatforms);
  if (!jobId || !videoPortraitId || !objective || !OBJECTIVES.has(objective) || !platforms?.length) {
    return NextResponse.json({ error: "jobId, videoPortraitId, objective and targetPlatforms are required" }, { status: 400 });
  }
  if (platforms.some((platform) => !VIDEO_SOURCES.includes(platform as VideoSource))) {
    return NextResponse.json({ error: "Unsupported target platform" }, { status: 400 });
  }
  try {
    const brief = createCreativeBrief({
      jobId,
      videoPortraitId,
      objective,
      targetPlatforms: platforms as VideoSource[],
      outputCount: body?.outputCount as CreateCreativeBriefRequest["outputCount"],
      durationRangeMs: body?.durationRangeMs as CreateCreativeBriefRequest["durationRangeMs"],
      audience: string(body?.audience),
      focusPoints: strings(body?.focusPoints),
      reuseMode: body?.reuseMode as CreateCreativeBriefRequest["reuseMode"],
      maxCrossOutputOverlap: typeof body?.maxCrossOutputOverlap === "number" ? body.maxCrossOutputOverlap : undefined,
      requiredExpressions: strings(body?.requiredExpressions),
      forbiddenExpressions: strings(body?.forbiddenExpressions),
      tone: string(body?.tone),
      cta: string(body?.cta),
    });
    return NextResponse.json({ brief }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: "brief_creation_failed", message: error instanceof Error ? error.message : "Creative brief creation failed" }, { status: 422 });
  }
}
