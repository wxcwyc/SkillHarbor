import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json(
    {
      error: "Codex session is no longer supported as a SkillHarbor model connection. Use Codex OAuth instead."
    },
    { status: 410 }
  );
}
