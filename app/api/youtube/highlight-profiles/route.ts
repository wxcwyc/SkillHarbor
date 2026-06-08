import { NextResponse } from "next/server";
import { validateHighlightProfile } from "../../../../src/youtube/highlights/profile-schema";
import { DEFAULT_HIGHLIGHT_PROFILES } from "../../../../src/youtube/highlights/default-profiles";
import {
  listYoutubeHighlightProfileRecords,
  upsertYoutubeHighlightProfileRecord
} from "../../../../src/youtube/store";
import type { YoutubeHighlightProfileRecord } from "../../../../src/youtube/types";

export const runtime = "nodejs";

export async function GET() {
  try {
    const builtIn = DEFAULT_HIGHLIGHT_PROFILES.map((profile) => ({
      id: profile.id,
      profile,
      version: 1,
      active: true,
      source: "built-in" as const,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString()
    }));

    const stored = await listYoutubeHighlightProfileRecords();
    const storedIds = new Set(stored.map((r) => r.id));
    const merged = [
      ...stored.map((r) => ({ ...r, source: "custom" as const })),
      ...builtIn.filter((b) => !storedIds.has(b.id))
    ];

    return NextResponse.json({ profiles: merged });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to list profiles" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as unknown;

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { profile, active = true } = body as { profile?: unknown; active?: boolean };

  const validation = validateHighlightProfile(profile);
  if (!validation.ok) {
    return NextResponse.json(
      { error: "Invalid profile", details: validation.errors },
      { status: 422 }
    );
  }

  try {
    const now = new Date().toISOString();
    const existing = await listYoutubeHighlightProfileRecords();
    const prev = existing.find((r) => r.id === (profile as { id: string }).id);
    const record: YoutubeHighlightProfileRecord = {
      id: (profile as { id: string }).id,
      profile: profile as YoutubeHighlightProfileRecord["profile"],
      version: prev ? prev.version + 1 : 1,
      active,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now
    };

    await upsertYoutubeHighlightProfileRecord(record);
    return NextResponse.json({ profile: record }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to save profile" },
      { status: 500 }
    );
  }
}
