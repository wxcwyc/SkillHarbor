import { NextResponse } from "next/server";

import { getSharedPublishingDatabase } from "../../../../src/video/publishing/shared-database";
import {
  createYouTubeOAuthService,
  toYouTubeOAuthErrorResponse,
} from "../../../../src/video/publishing/youtube-oauth";

export const runtime = "nodejs";

export async function GET(_request: Request) {
  try {
    const service = createYouTubeOAuthService({
      db: getSharedPublishingDatabase(),
      fetch,
      clientId: process.env.YOUTUBE_CLIENT_ID,
      clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
      redirectUri: process.env.YOUTUBE_REDIRECT_URI,
    });
    return NextResponse.json({
      connections: service.listConnections(),
    });
  } catch (error) {
    const { status, body } = toYouTubeOAuthErrorResponse(error);
    return NextResponse.json(body, { status });
  }
}
