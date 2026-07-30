import { NextResponse } from "next/server";

import {
  sanitizePublication,
  sanitizePublishingJob,
  toPublicationErrorResponse,
} from "../../../../../../src/video/publishing/publication-service";
import { getPublicationRouteService } from "../../../../../../src/video/publishing/publication-route-service";

export const runtime = "nodejs";

type Context = { params: Promise<{ publicationId: string }> };

export async function POST(_request: Request, context: Context) {
  try {
    const { publicationId } = await context.params;
    const result = await getPublicationRouteService().cancel(
      decodeURIComponent(publicationId),
    );
    return NextResponse.json({
      publication: sanitizePublication(result.publication),
      jobs: result.jobs.map(sanitizePublishingJob),
    });
  } catch (error) {
    const response = toPublicationErrorResponse(error);
    return NextResponse.json(response.body, { status: response.status });
  }
}
