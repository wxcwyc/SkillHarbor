import { NextResponse } from "next/server";

import { getRenderArtifact, getRenderJob } from "../../../../../src/video/render/store";

export const runtime = "nodejs";
type Context = { params: Promise<{ renderId: string }> };

export async function GET(_request: Request, context: Context) {
  const { renderId } = await context.params;
  const job = getRenderJob(renderId);
  if (!job) return NextResponse.json({ error: "Render job not found" }, { status: 404 });
  const storedArtifact = job.artifactId ? getRenderArtifact(job.artifactId) : null;
  const artifact = storedArtifact ? {
    id: storedArtifact.id,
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
  } : null;
  return NextResponse.json({ job, artifact });
}
