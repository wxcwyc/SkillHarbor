import { NextResponse } from "next/server";

import {
  toPerformanceErrorResponse,
} from "../../../../../../src/video/publishing/performance-service";
import { getPerformanceRouteService } from "../../../../../../src/video/publishing/performance-route-service";
import type { PerformanceSnapshot } from "../../../../../../src/video/publishing/types";

export const runtime = "nodejs";

type Context = { params: Promise<{ publicationId: string }> };

function publicSnapshot(snapshot: PerformanceSnapshot) {
  return {
    id: snapshot.id,
    publicationId: snapshot.publicationId,
    window: snapshot.window,
    capturedAt: snapshot.capturedAt,
    dataThroughDate: snapshot.dataThroughDate,
    status: snapshot.status,
    metrics: structuredClone(snapshot.metrics),
  };
}

export async function GET(_request: Request, context: Context) {
  try {
    const { publicationId } = await context.params;
    const result = getPerformanceRouteService().get(
      decodeURIComponent(publicationId),
    );
    return NextResponse.json({
      publicationId: result.publicationId,
      snapshots: result.snapshots.map(publicSnapshot),
    });
  } catch (error) {
    const response = toPerformanceErrorResponse(error);
    return NextResponse.json(response.body, { status: response.status });
  }
}
