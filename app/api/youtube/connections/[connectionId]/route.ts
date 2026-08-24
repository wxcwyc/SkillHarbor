import { NextResponse } from "next/server";

import { getSharedPublishingDatabase } from "../../../../../src/video/publishing/shared-database";
import {
  createYouTubeOAuthService,
  toYouTubeOAuthErrorResponse,
} from "../../../../../src/video/publishing/youtube-oauth";

export const runtime = "nodejs";

const PRIVACY_STATUSES = new Set(["private", "unlisted", "public"]);
const SCHEDULE_MODES = new Set(["immediate", "future"]);

function isConnectionPolicy(
  value: unknown,
): value is {
  defaultPrivacyStatus: "private" | "unlisted" | "public";
  defaultScheduleMode: "immediate" | "future";
} {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (
    keys.length !== 2 ||
    !keys.includes("defaultPrivacyStatus") ||
    !keys.includes("defaultScheduleMode")
  ) {
    return false;
  }
  return (
    typeof record.defaultPrivacyStatus === "string" &&
    PRIVACY_STATUSES.has(record.defaultPrivacyStatus) &&
    typeof record.defaultScheduleMode === "string" &&
    SCHEDULE_MODES.has(record.defaultScheduleMode)
  );
}

function invalidPolicyResponse() {
  return NextResponse.json(
    {
      code: "YOUTUBE_CONNECTION_POLICY_INVALID",
      error: "YouTube connection policy is invalid",
    },
    { status: 400 },
  );
}

function createService() {
  return createYouTubeOAuthService({
    db: getSharedPublishingDatabase(),
    fetch,
    clientId: process.env.YOUTUBE_CLIENT_ID,
    clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
    redirectUri: process.env.YOUTUBE_REDIRECT_URI,
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ connectionId: string }> },
) {
  try {
    const payload = await request.json().catch(() => null);
    if (!isConnectionPolicy(payload)) {
      return invalidPolicyResponse();
    }
    const { connectionId } = await context.params;
    return NextResponse.json({
      connection: createService().updateConnectionPolicy({
        connectionId: decodeURIComponent(connectionId),
        defaultPrivacyStatus: payload.defaultPrivacyStatus,
        defaultScheduleMode: payload.defaultScheduleMode,
      }),
    });
  } catch (error) {
    const { status, body } = toYouTubeOAuthErrorResponse(error);
    return NextResponse.json(body, { status });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ connectionId: string }> },
) {
  try {
    const { connectionId } = await context.params;
    const service = createService();
    const revoked = await service.revokeConnection(decodeURIComponent(connectionId));
    return NextResponse.json({
      connection: service
        .listConnections()
        .find((connection) => connection.id === revoked.connection.id),
    });
  } catch (error) {
    const { status, body } = toYouTubeOAuthErrorResponse(error);
    return NextResponse.json(body, { status });
  }
}
