import { NextResponse } from "next/server";

import { getSharedDatabase } from "../../../../src/db/shared";
import { probeYoutubeAdminAiCapability } from "../../../../src/youtube/admin-ai-status";

export async function POST() {
  return NextResponse.json(await probeYoutubeAdminAiCapability({ db: getSharedDatabase() }));
}
