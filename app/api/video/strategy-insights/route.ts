import { NextResponse } from "next/server";

import { getSharedPublishingDatabase } from "../../../../src/video/publishing/shared-database";
import {
  getStrategyInsightApiService,
  strategyInsightErrorResponse,
  type StrategyInsightFilters,
} from "../../../../src/video/publishing/strategy-insights";
import type { StrategyInsightStatus } from "../../../../src/video/publishing/types";

export const runtime = "nodejs";

const STATUSES = new Set<StrategyInsightStatus>([
  "proposed",
  "accepted",
  "rejected",
  "superseded",
]);

function filtersFromRequest(
  request: Request,
): StrategyInsightFilters | null {
  const params = new URL(request.url).searchParams;
  const status = params.get("status")?.trim() || undefined;
  if (status && !STATUSES.has(status as StrategyInsightStatus)) {
    return null;
  }
  const filter = (name: string) => params.get(name)?.trim() || undefined;
  return {
    ...(status ? { status: status as StrategyInsightStatus } : {}),
    ...(filter("connectionId")
      ? { connectionId: filter("connectionId") }
      : {}),
    ...(filter("objective") ? { objective: filter("objective") } : {}),
    ...(filter("contentType")
      ? { contentType: filter("contentType") }
      : {}),
    ...(filter("entityName") ? { entityName: filter("entityName") } : {}),
    ...(filter("format") ? { format: filter("format") } : {}),
  };
}

export async function GET(request: Request) {
  const filters = filtersFromRequest(request);
  if (!filters) {
    return NextResponse.json(
      {
        code: "INVALID_INSIGHT_FILTERS",
        error: "Invalid strategy insight filters",
      },
      { status: 400 },
    );
  }
  try {
    const service = getStrategyInsightApiService({
      database: getSharedPublishingDatabase(),
    });
    return NextResponse.json({ insights: await service.list(filters) });
  } catch (error) {
    const response = strategyInsightErrorResponse(error);
    return NextResponse.json(response.body, { status: response.status });
  }
}
