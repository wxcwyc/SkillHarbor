import { NextResponse } from "next/server";

import { buildDomainKey, parseReuseScope } from "../../../../src/video/archive";
import { ingestVideoUrl } from "../../../../src/video/ingest";
import { createVideoOpsJob } from "../../../../src/video/job-store";
import type { VideoContentType } from "../../../../src/video/types";

export const runtime = "nodejs";

const CONTENT_TYPES: VideoContentType[] = [
  "game",
  "short_drama",
  "knowledge",
  "seeding",
  "local_life",
  "tutorial",
  "product_review",
  "interview",
  "vlog",
  "unknown",
];

function parseContentType(value: unknown): VideoContentType | undefined {
  return typeof value === "string" && CONTENT_TYPES.includes(value as VideoContentType)
    ? (value as VideoContentType)
    : undefined;
}

function parseTags(value: unknown) {
  if (typeof value !== "string") return undefined;
  const tags = value.split(/[，,、\n]/).map((tag) => tag.trim()).filter(Boolean);
  return tags.length > 0 ? tags : undefined;
}

export async function POST(request: Request) {
  const payload = (await request.json().catch(() => null)) as {
    url?: string;
    contentType?: string;
    domainLabel?: string;
    reuseScope?: string;
    tags?: string;
  } | null;
  const url = payload?.url?.trim();

  if (!url) {
    return NextResponse.json({ error: "Missing url" }, { status: 400 });
  }

  const contentType = parseContentType(payload?.contentType);
  const domainLabel = payload?.domainLabel?.trim() || undefined;
  const domainKey = buildDomainKey(contentType, domainLabel);
  const reuseScope = parseReuseScope(payload?.reuseScope) ?? (domainKey ? "domain" : "asset");
  const asset = await ingestVideoUrl(url, {
    contentType,
    domainKey,
    domainLabel,
    reuseScope,
    tags: parseTags(payload?.tags),
  });
  const job = createVideoOpsJob({
    sourceAssetIds: [asset.id],
    objective: "growth",
    targetPlatform: "douyin",
    contentType: asset.contentType ?? "unknown",
    status: "pending",
  });
  return NextResponse.json({ asset, job });
}
