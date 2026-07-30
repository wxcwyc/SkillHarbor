import { NextResponse } from "next/server";

import { getSharedPublishingDatabase } from "../../../../../src/video/publishing/shared-database";
import {
  createYouTubeOAuthService,
  toYouTubeOAuthErrorResponse,
} from "../../../../../src/video/publishing/youtube-oauth";

export const runtime = "nodejs";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ connectionId: string }> },
) {
  try {
    const { connectionId } = await context.params;
    const service = createYouTubeOAuthService({
      db: getSharedPublishingDatabase(),
      fetch,
      clientId: process.env.YOUTUBE_CLIENT_ID,
      clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
      redirectUri: process.env.YOUTUBE_REDIRECT_URI,
    });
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
