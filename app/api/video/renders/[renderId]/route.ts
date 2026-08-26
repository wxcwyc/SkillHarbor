import { existsSync } from "node:fs";
import { NextResponse } from "next/server";

import { getRenderArtifact, getRenderJob } from "../../../../../src/video/render/store";
import { cancelRenderJob, retryRenderJob } from "../../../../../src/video/render/service";

export const runtime = "nodejs";
type Context = { params: Promise<{ renderId: string }> };

export async function GET(_request: Request, context: Context) {
  const { renderId } = await context.params;
  const job = getRenderJob(renderId);
  if (!job) return NextResponse.json({ error: "Render job not found" }, { status: 404 });
  const publicArtifact = (storedArtifact: NonNullable<ReturnType<typeof getRenderArtifact>>) => ({
    id: storedArtifact.id,
    kind: storedArtifact.kind,
    renderId: storedArtifact.renderId,
    outputPlanId: storedArtifact.outputPlanId,
    outputPlanRevision: storedArtifact.outputPlanRevision,
    mimeType: storedArtifact.mimeType,
    sizeBytes: storedArtifact.sizeBytes,
    durationMs: storedArtifact.durationMs,
    width: storedArtifact.width,
    height: storedArtifact.height,
    createdAt: storedArtifact.createdAt,
    downloadUrl: `/api/video/artifacts/${encodeURIComponent(storedArtifact.id)}`,
  });
  const artifacts = (job.artifactIds ?? (job.artifactId ? [job.artifactId] : []))
    .map(getRenderArtifact)
    .filter((item): item is NonNullable<typeof item> => Boolean(item?.storagePath && existsSync(item.storagePath)))
    .map(publicArtifact);
  const artifact = artifacts.find((item) => item.id === job.artifactId) ?? null;
  return NextResponse.json({ job, artifact, artifacts });
}

export async function PATCH(request: Request, context: Context) {
  const { renderId } = await context.params;
  const body = await request.json().catch(() => null) as { action?: "cancel" | "retry" } | null;
  try {
    const job = body?.action === "cancel" ? cancelRenderJob(renderId) : body?.action === "retry" ? retryRenderJob(renderId) : null;
    if (!body?.action || !["cancel", "retry"].includes(body.action)) return NextResponse.json({ error: "action must be cancel or retry" }, { status: 400 });
    return job ? NextResponse.json({ job }, { status: body.action === "retry" ? 202 : 200 }) : NextResponse.json({ error: "Render job not found" }, { status: 404 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Render action failed" }, { status: 409 });
  }
}
