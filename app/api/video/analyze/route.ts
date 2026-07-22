import { NextResponse } from "next/server";

import {
  AnalysisCoordinatorError,
  analysisCoordinator,
} from "../../../../src/video/analysis/coordinator";
import type { AnalysisDepth } from "../../../../src/video/analysis/policy";

export const runtime = "nodejs";

type AnalyzeRequestBody = {
  assetId?: unknown;
  force?: unknown;
  depth?: unknown;
  jobId?: unknown;
  researchMode?: unknown;
  requireLlm?: unknown;
};

function isAnalysisDepth(value: unknown): value is AnalysisDepth {
  return value === "standard" || value === "deep";
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as AnalyzeRequestBody | null;

  if (typeof body?.assetId !== "string" || !body.assetId.trim()) {
    return NextResponse.json({ error: "Missing assetId" }, { status: 400 });
  }
  if (body.depth !== undefined && !isAnalysisDepth(body.depth)) {
    return NextResponse.json({ error: "Invalid analysis depth" }, { status: 400 });
  }
  if (body.force !== undefined && typeof body.force !== "boolean") {
    return NextResponse.json({ error: "Invalid force flag" }, { status: 400 });
  }
  if (body.jobId !== undefined && (typeof body.jobId !== "string" || !body.jobId.trim())) {
    return NextResponse.json({ error: "Invalid jobId" }, { status: 400 });
  }
  if (body.researchMode !== undefined && body.researchMode !== "auto" && body.researchMode !== "off") {
    return NextResponse.json({ error: "Invalid researchMode" }, { status: 400 });
  }
  if (body.requireLlm !== undefined && typeof body.requireLlm !== "boolean") {
    return NextResponse.json({ error: "Invalid requireLlm flag" }, { status: 400 });
  }

  try {
    const result = await analysisCoordinator.analyze({
      assetId: body.assetId.trim(),
      depth: body.depth,
      force: body.force,
      jobId: typeof body.jobId === "string" ? body.jobId.trim() : undefined,
      researchMode: body.researchMode as "auto" | "off" | undefined,
      requireLlm: body.requireLlm,
    });
    return NextResponse.json(result);
  } catch (error) {
    const status = error instanceof AnalysisCoordinatorError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to analyze video" },
      { status },
    );
  }
}
