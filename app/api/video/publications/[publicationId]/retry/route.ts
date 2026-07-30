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
    const result = await getPublicationRouteService().retry(
      decodeURIComponent(publicationId),
    );
    return NextResponse.json(
      {
        publication: sanitizePublication(result.publication),
        job: sanitizePublishingJob(result.job),
      },
      { status: 202 },
    );
  } catch (error) {
    const response = toPublicationErrorResponse(error);
    return NextResponse.json(response.body, { status: response.status });
  }
}
