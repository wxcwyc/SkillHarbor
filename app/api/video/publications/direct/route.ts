import { NextResponse } from "next/server";

import {
  sanitizePublication,
  sanitizePublishingJob,
  toPublicationErrorResponse,
  type CreateDirectPublicationCommand,
} from "../../../../../src/video/publishing/publication-service";
import { getPublicationRouteService } from "../../../../../src/video/publishing/publication-route-service";

export const runtime = "nodejs";

function validCommand(value: unknown): CreateDirectPublicationCommand | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  const metadata = body.metadata;
  if (!metadata || typeof metadata !== "object") return null;
  const details = metadata as Record<string, unknown>;
  if (
    typeof body.connectionId !== "string" ||
    !body.connectionId.trim() ||
    typeof body.assetId !== "string" ||
    !body.assetId.trim() ||
    typeof details.title !== "string" ||
    typeof details.description !== "string" ||
    !Array.isArray(details.tags) ||
    !details.tags.every((tag) => typeof tag === "string") ||
    !["private", "unlisted", "public"].includes(String(body.privacyStatus)) ||
    !(
      body.scheduledAt === undefined ||
      body.scheduledAt === null ||
      typeof body.scheduledAt === "string"
    )
  ) {
    return null;
  }
  return {
    connectionId: body.connectionId.trim(),
    assetId: body.assetId.trim(),
    metadata: {
      title: details.title,
      description: details.description,
      tags: details.tags as string[],
    },
    privacyStatus:
      body.privacyStatus as CreateDirectPublicationCommand["privacyStatus"],
    scheduledAt:
      typeof body.scheduledAt === "string" ? body.scheduledAt : null,
  };
}

export async function POST(request: Request) {
  const command = validCommand(await request.json().catch(() => null));
  if (!command) {
    return NextResponse.json(
      {
        code: "INVALID_DIRECT_PUBLICATION_COMMAND",
        error: "Invalid direct publication command",
      },
      { status: 400 },
    );
  }

  try {
    const result = await getPublicationRouteService().createDirect(command);
    return NextResponse.json(
      {
        publication: sanitizePublication(result.publication),
        job: sanitizePublishingJob(result.job),
      },
      { status: result.created ? 201 : 200 },
    );
  } catch (error) {
    const response = toPublicationErrorResponse(error);
    return NextResponse.json(response.body, { status: response.status });
  }
}
