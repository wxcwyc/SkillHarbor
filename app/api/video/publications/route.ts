import { NextResponse } from "next/server";

import {
  sanitizePublication,
  sanitizePublishingJob,
  toPublicationErrorResponse,
  type CreatePublicationCommand,
} from "../../../../src/video/publishing/publication-service";
import { getPublicationRouteService } from "../../../../src/video/publishing/publication-route-service";

export const runtime = "nodejs";

function safeResult(value: {
  publication: Parameters<typeof sanitizePublication>[0];
  job: Parameters<typeof sanitizePublishingJob>[0];
  created?: boolean;
}) {
  return {
    publication: sanitizePublication(value.publication),
    job: sanitizePublishingJob(value.job),
  };
}

function validCommand(
  value: unknown,
): CreatePublicationCommand | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  if (
    typeof body.connectionId !== "string" ||
    !body.connectionId.trim() ||
    typeof body.outputPlanId !== "string" ||
    !body.outputPlanId.trim() ||
    !Number.isInteger(body.expectedRevision) ||
    typeof body.renderArtifactId !== "string" ||
    !body.renderArtifactId.trim() ||
    typeof body.privacyStatus !== "string" ||
    !["private", "unlisted", "public"].includes(body.privacyStatus) ||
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
    outputPlanId: body.outputPlanId.trim(),
    expectedRevision: body.expectedRevision as number,
    renderArtifactId: body.renderArtifactId.trim(),
    privacyStatus: body.privacyStatus as CreatePublicationCommand["privacyStatus"],
    scheduledAt:
      typeof body.scheduledAt === "string" ? body.scheduledAt : null,
  };
}

export async function GET(_request: Request) {
  try {
    const records = await getPublicationRouteService().list();
    return NextResponse.json({
      publications: records.map((record) => ({
        publication: sanitizePublication(record.publication),
        jobs: record.jobs.map(sanitizePublishingJob),
      })),
    });
  } catch (error) {
    const response = toPublicationErrorResponse(error);
    return NextResponse.json(response.body, { status: response.status });
  }
}

export async function POST(request: Request) {
  const command = validCommand(await request.json().catch(() => null));
  if (!command) {
    return NextResponse.json(
      {
        code: "INVALID_PUBLICATION_COMMAND",
        error: "Invalid publication command",
      },
      { status: 400 },
    );
  }
  try {
    const result = await getPublicationRouteService().create(command);
    return NextResponse.json(safeResult(result), {
      status: result.created ? 201 : 200,
    });
  } catch (error) {
    const response = toPublicationErrorResponse(error);
    return NextResponse.json(response.body, { status: response.status });
  }
}
