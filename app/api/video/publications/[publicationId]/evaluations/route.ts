import { NextResponse } from "next/server";

import { getSharedPublishingDatabase } from "../../../../../../src/video/publishing/shared-database";
import type {
  PerformanceWindow,
  StrategyEvaluation,
} from "../../../../../../src/video/publishing/types";

export const runtime = "nodejs";

type Context = { params: Promise<{ publicationId: string }> };

const WINDOWS: PerformanceWindow[] = ["24h", "72h", "7d"];

function publicEvaluation(value: StrategyEvaluation): StrategyEvaluation {
  return structuredClone(value);
}

export async function GET(_request: Request, context: Context) {
  const { publicationId: encodedPublicationId } = await context.params;
  const publicationId = decodeURIComponent(encodedPublicationId);
  const database = getSharedPublishingDatabase();
  if (!database.publications.get(publicationId)) {
    return NextResponse.json(
      { code: "PUBLICATION_NOT_FOUND", error: "Publication not found" },
      { status: 404 },
    );
  }
  const evaluations = WINDOWS.map((window) =>
    database.evaluations.getByPublicationWindow(publicationId, window),
  ).filter((value): value is StrategyEvaluation => value !== null);
  return NextResponse.json({
    publicationId,
    evaluations: evaluations.map(publicEvaluation),
  });
}
