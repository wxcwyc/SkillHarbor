import { NextResponse } from "next/server";

import { getSharedPublishingDatabase } from "../../../../../../src/video/publishing/shared-database";
import {
  getStrategyInsightApiService,
  strategyInsightErrorResponse,
} from "../../../../../../src/video/publishing/strategy-insights";

export const runtime = "nodejs";

export async function POST(
  _request: Request,
  context: { params: Promise<{ insightId: string }> },
) {
  try {
    const { insightId } = await context.params;
    const insight = await getStrategyInsightApiService({
      database: getSharedPublishingDatabase(),
    }).accept(insightId);
    return NextResponse.json({ insight });
  } catch (error) {
    const response = strategyInsightErrorResponse(error);
    return NextResponse.json(response.body, { status: response.status });
  }
}
