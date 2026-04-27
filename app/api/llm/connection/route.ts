import { NextResponse } from "next/server";

import { getSharedDatabase } from "../../../../src/db/shared";
import { listConnectionsOverview } from "../../../../src/llm/auth/connection-overview";

export async function GET() {
  return NextResponse.json({
    connections: await listConnectionsOverview(getSharedDatabase())
  });
}
