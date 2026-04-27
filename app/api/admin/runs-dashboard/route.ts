import { NextResponse } from "next/server";
import { loadRunsDashboardStatsSafe } from "../../../../src/admin/runs-dashboard";

export const runtime = "nodejs";

export async function GET() {
  const payload = await loadRunsDashboardStatsSafe();

  if (!payload.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: payload.error,
        stats: payload.stats
      },
      { status: 503 }
    );
  }

  return NextResponse.json({
    ok: true,
    stats: payload.stats
  });
}
