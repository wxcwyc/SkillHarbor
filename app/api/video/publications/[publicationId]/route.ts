import { NextResponse } from "next/server";

import {
  sanitizePublication,
  sanitizePublishingJob,
  toPublicationErrorResponse,
} from "../../../../../src/video/publishing/publication-service";
import { getPublicationRouteService } from "../../../../../src/video/publishing/publication-route-service";

export const runtime = "nodejs";

type Context = { params: Promise<{ publicationId: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const { publicationId } = await context.params;
    const result = await getPublicationRouteService().get(
      decodeURIComponent(publicationId),
    );
    if (!result) {
      return NextResponse.json(
        { code: "PUBLICATION_NOT_FOUND", error: "Publication not found" },
        { status: 404 },
      );
    }
    return NextResponse.json({
      publication: sanitizePublication(result.publication),
      jobs: result.jobs.map(sanitizePublishingJob),
    });
  } catch (error) {
    const response = toPublicationErrorResponse(error);
    return NextResponse.json(response.body, { status: response.status });
  }
}
