import { NextResponse } from "next/server";

import { getStoredVideoAnalysisBundle } from "../../../../../src/video/analysis-store";
import { getVideoAsset } from "../../../../../src/video/asset-store";
import { confirmVideoPortrait, getVideoPortrait, updateVideoPortrait } from "../../../../../src/video/portrait/store";
import { refreshVideoPortraitStaleness } from "../../../../../src/video/portrait/staleness";
import type { UpdateVideoPortraitInput } from "../../../../../src/video/portrait/types";

export const runtime = "nodejs";

class PortraitPatchError extends Error {}

function asRecord(value: unknown) {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function assertOnlyKeys(value: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(value).some((key) => !allowed.includes(key))) {
    throw new PortraitPatchError("Portrait update contains unsupported or immutable fields");
  }
}

function nonEmptyString(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) throw new PortraitPatchError(`${field} is required`);
  return value.trim();
}

function optionalStrings(value: unknown, field: string) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item.trim())) {
    throw new PortraitPatchError(`${field} must contain non-empty strings`);
  }
  return [...new Set(value.map((item) => (item as string).trim()))];
}

function timelineUnitUpdate(existing: NonNullable<ReturnType<typeof getVideoPortrait>>, value: unknown) {
  const patch = asRecord(value);
  if (!patch) throw new PortraitPatchError("timelineUnit must be an object");
  assertOnlyKeys(patch, ["id", "startMs", "endMs", "role", "summary", "valueDimensions", "riskFlags"]);
  const id = nonEmptyString(patch.id, "timelineUnit.id");
  const current = existing.timelineUnits.find((unit) => unit.id === id);
  if (!current) throw new PortraitPatchError("Unknown timeline unit");
  const startMs = patch.startMs === undefined ? current.startMs : patch.startMs;
  const endMs = patch.endMs === undefined ? current.endMs : patch.endMs;
  if (typeof startMs !== "number" || !Number.isFinite(startMs) || typeof endMs !== "number" || !Number.isFinite(endMs)) {
    throw new PortraitPatchError("Timeline unit boundaries must be finite numbers");
  }
  const durationMs = getVideoAsset(current.sourceAssetId)?.durationMs;
  if (startMs < 0 || endMs <= startMs || durationMs === undefined || endMs > durationMs) {
    throw new PortraitPatchError("Timeline unit boundaries are outside the source video");
  }
  const analysis = getStoredVideoAnalysisBundle(current.analysisBundleId);
  const sourceSegments = analysis?.semanticSegments.filter((segment) => current.semanticSegmentIds.includes(segment.id)) ?? [];
  if (sourceSegments.length === 0 || !sourceSegments.some((segment) => segment.startMs < endMs && segment.endMs > startMs)) {
    throw new PortraitPatchError("Timeline unit boundaries no longer overlap their semantic evidence");
  }
  return existing.timelineUnits.map((unit) => unit.id === id ? {
    ...unit,
    startMs: Math.round(startMs),
    endMs: Math.round(endMs),
    role: patch.role === undefined ? unit.role : nonEmptyString(patch.role, "timelineUnit.role").slice(0, 80),
    summary: patch.summary === undefined ? unit.summary : nonEmptyString(patch.summary, "timelineUnit.summary").slice(0, 500),
    valueDimensions: optionalStrings(patch.valueDimensions, "timelineUnit.valueDimensions") ?? unit.valueDimensions,
    riskFlags: optionalStrings(patch.riskFlags, "timelineUnit.riskFlags") ?? unit.riskFlags,
  } : unit);
}

function clipOpportunityUpdate(existing: NonNullable<ReturnType<typeof getVideoPortrait>>, value: unknown) {
  const patch = asRecord(value);
  if (!patch) throw new PortraitPatchError("clipOpportunity must be an object");
  assertOnlyKeys(patch, ["id", "timelineUnitIds", "role", "reason", "score"]);
  const id = nonEmptyString(patch.id, "clipOpportunity.id");
  const current = existing.clipOpportunities.find((opportunity) => opportunity.id === id);
  if (!current) throw new PortraitPatchError("Unknown clip opportunity");
  const timelineUnitIds = optionalStrings(patch.timelineUnitIds, "clipOpportunity.timelineUnitIds") ?? current.timelineUnitIds;
  const knownUnits = new Set(existing.timelineUnits.map((unit) => unit.id));
  if (timelineUnitIds.length === 0 || timelineUnitIds.some((unitId) => !knownUnits.has(unitId))) {
    throw new PortraitPatchError("Clip opportunity references an unknown timeline unit");
  }
  const score = patch.score === undefined ? current.score : patch.score;
  if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 1) {
    throw new PortraitPatchError("Clip opportunity score must be between 0 and 1");
  }
  return existing.clipOpportunities.map((opportunity) => opportunity.id === id ? {
    ...opportunity,
    timelineUnitIds,
    role: patch.role === undefined ? opportunity.role : nonEmptyString(patch.role, "clipOpportunity.role").slice(0, 80),
    reason: patch.reason === undefined ? opportunity.reason : nonEmptyString(patch.reason, "clipOpportunity.reason").slice(0, 240),
    score,
  } : opportunity);
}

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
      assertOnlyKeys(body, ["action", "confirmedBy"]);
      const confirmedBy = typeof body.confirmedBy === "string" ? body.confirmedBy.trim() : undefined;
      const portrait = confirmVideoPortrait(id, confirmedBy);
      return NextResponse.json({ portrait });
    }
    assertOnlyKeys(body, ["summary", "structure", "integrityConstraints", "timelineUnit", "clipOpportunity"]);
    const update: UpdateVideoPortraitInput = {};
    if (typeof body.summary === "string" && body.summary.trim()) update.summary = body.summary.trim();
    if (Array.isArray(body.structure)) update.structure = body.structure.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
    if (Array.isArray(body.integrityConstraints)) update.integrityConstraints = body.integrityConstraints.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
    if (body.timelineUnit !== undefined) update.timelineUnits = timelineUnitUpdate(existing, body.timelineUnit);
    if (body.clipOpportunity !== undefined) update.clipOpportunities = clipOpportunityUpdate(existing, body.clipOpportunity);
    if (Object.keys(update).length === 0) return NextResponse.json({ error: "No supported portrait fields" }, { status: 400 });
    return NextResponse.json({ portrait: updateVideoPortrait(id, update) });
  } catch (error) {
    if (error instanceof PortraitPatchError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "Portrait update failed" }, { status: 409 });
  }
}
