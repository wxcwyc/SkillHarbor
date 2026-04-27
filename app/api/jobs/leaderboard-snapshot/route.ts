import { NextResponse } from "next/server";

import { captureLeaderboardSnapshot } from "../../../../src/jobs/leaderboard-snapshots";
import { getLlmDailyBudgetStatus } from "../../../../src/llm/token-budget";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const requestUrl = new URL(request.url);
    const prefetchMode = requestUrl.searchParams.get("prefetch") === "sync" ? "sync" : "background";
    const snapshot = await captureLeaderboardSnapshot({
      prefetchMode
    });

    return NextResponse.json({
      ok: true,
      capturedAt: snapshot.capturedAt,
      prefetch: {
        mode: prefetchMode,
        status: prefetchMode === "sync" ? "completed" : "queued"
      },
      llmTokenBudget: getLlmDailyBudgetStatus(),
      github: {
        daily: snapshot.github.daily.length,
        weekly: snapshot.github.weekly.length,
        monthly: snapshot.github.monthly.length
      },
      youtube: {
        hot: snapshot.youtube.hot.length
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown snapshot error";

    return NextResponse.json(
      {
        ok: false,
        error: message
      },
      { status: 500 }
    );
  }
}
