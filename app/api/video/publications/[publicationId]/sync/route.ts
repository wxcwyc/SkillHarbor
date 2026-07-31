import { NextResponse } from "next/server";

import {
  PERFORMANCE_WINDOWS,
  toPerformanceErrorResponse,
} from "../../../../../../src/video/publishing/performance-service";
import { getPerformanceRouteService } from "../../../../../../src/video/publishing/performance-route-service";
import {
  sanitizePublishingJob,
} from "../../../../../../src/video/publishing/publication-service";
import type { PerformanceWindow } from "../../../../../../src/video/publishing/types";

export const runtime = "nodejs";

type Context = { params: Promise<{ publicationId: string }> };

function command(value: unknown): { window: PerformanceWindow } | null {
  if (!value || typeof value !== "object") return null;
  const window = (value as Record<string, unknown>).window;
  return PERFORMANCE_WINDOWS.includes(window as PerformanceWindow)
    ? { window: window as PerformanceWindow }
    : null;
}

export async function POST(request: Request, context: Context) {
  const input = command(await request.json().catch(() => null));
  if (!input) {
    return NextResponse.json(
      {
        code: "PERFORMANCE_SYNC_COMMAND_INVALID",
        error: "Performance sync command is invalid",
      },
      { status: 400 },
    );
  }
  try {
    const { publicationId } = await context.params;
    const job = getPerformanceRouteService().enqueueManualSync(
      decodeURIComponent(publicationId),
      input.window,
    );
    return NextResponse.json(
      { job: sanitizePublishingJob(job) },
      { status: 202 },
    );
  } catch (error) {
    const response = toPerformanceErrorResponse(error);
    return NextResponse.json(response.body, { status: response.status });
  }
}
