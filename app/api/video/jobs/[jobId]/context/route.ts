import { NextResponse } from "next/server";
import { getVideoJobContext, saveVideoJobContext } from "../../../../../../src/video/context/store";
import { getVideoOpsJob } from "../../../../../../src/video/job-store";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ jobId: string }> };

function validTrustedUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export async function GET(_request: Request, { params }: RouteContext) {
  const { jobId } = await params;
  const id = decodeURIComponent(jobId);
  if (!getVideoOpsJob(id)) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  return NextResponse.json({ context: getVideoJobContext(id) });
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const { jobId } = await params;
  const id = decodeURIComponent(jobId);
  if (!getVideoOpsJob(id)) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  const body = await request.json().catch(() => null) as Partial<{
    entityLabel: string;
    backgroundText: string;
    trustedText: string;
    trustedUrls: string[];
  }> | null;
  const trustedUrls = Array.isArray(body?.trustedUrls) ? body.trustedUrls.filter((url): url is string => typeof url === "string" && Boolean(url.trim())) : [];
  if (trustedUrls.some((url) => !validTrustedUrl(url))) {
    return NextResponse.json({ error: "Trusted URLs must use http or https" }, { status: 400 });
  }
  const existing = getVideoJobContext(id);
  const context = saveVideoJobContext({
    jobId: id,
    entityLabel: typeof body?.entityLabel === "string" ? body.entityLabel : existing?.entityLabel ?? "",
    backgroundText: typeof body?.backgroundText === "string" ? body.backgroundText : existing?.backgroundText ?? "",
    trustedText: typeof body?.trustedText === "string" ? body.trustedText : existing?.trustedText ?? "",
    trustedUrls: body?.trustedUrls ? trustedUrls : existing?.trustedUrls ?? [],
  });
  return NextResponse.json({ context });
}
