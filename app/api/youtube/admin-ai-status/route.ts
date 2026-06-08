import { NextResponse } from "next/server";

import { getSharedDatabase } from "../../../../src/db/shared";
import { buildYoutubeAdminAiStatus } from "../../../../src/youtube/admin-ai-status";

export async function GET() {
  return NextResponse.json(await buildYoutubeAdminAiStatus({ db: getSharedDatabase() }));
}
