import { NextResponse } from "next/server";

import { getSharedPublishingDatabase } from "../../../../../../src/video/publishing/shared-database";
import {
  createYouTubeOAuthService,
  toYouTubeOAuthErrorResponse,
} from "../../../../../../src/video/publishing/youtube-oauth";

export const runtime = "nodejs";

function createService() {
  return createYouTubeOAuthService({
    db: getSharedPublishingDatabase(),
    fetch,
    clientId: process.env.YOUTUBE_CLIENT_ID,
    clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
    redirectUri: process.env.YOUTUBE_REDIRECT_URI,
  });
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ connectionId: string }> },
) {
  try {
    const { connectionId } = await context.params;
    return NextResponse.json({
      connection: await createService().refreshConnection(
        decodeURIComponent(connectionId),
      ),
    });
  } catch (error) {
    const { status, body } = toYouTubeOAuthErrorResponse(error);
    return NextResponse.json(body, { status });
  }
}
