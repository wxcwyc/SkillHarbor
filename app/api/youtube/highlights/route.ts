import { NextResponse } from "next/server";

import { generateYoutubeHighlights, ingestYoutubeUrl } from "../../../../src/youtube/api";
import { getYoutubeVideoRecord, listYoutubeHighlightRecords } from "../../../../src/youtube/store";

export const runtime = "nodejs";

function normalizeVideoId(value: string) {
  const trimmed = value.trim();
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return trimmed;
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const videoIdParam = searchParams.get("videoId");
  const videoId = videoIdParam ? normalizeVideoId(videoIdParam) : "";

  if (!videoId) {
    return NextResponse.json({ error: "Missing videoId" }, { status: 400 });
  }

  try {
    const records = await listYoutubeHighlightRecords(videoId);
    // Return a summary per saved session (keywords + item count + timestamp) so the UI
    // can populate the dropdown without sending full clip data on every poll.
    const sessions = records.map((r) => ({
      id: r.id,
      keywords: r.keywords ?? "",
      itemCount: r.items.length,
      generationSource: r.generationSource,
      updatedAt: r.updatedAt,
      items: r.items
    }));
    return NextResponse.json({ sessions });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to list highlights" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const payload = (await request.json().catch(() => null)) as {
    videoId?: string;
    force?: boolean;
    keywords?: string;
  } | null;
  const videoId = payload?.videoId ? normalizeVideoId(payload.videoId) : "";

  if (!videoId) {
    return NextResponse.json({ error: "Missing videoId" }, { status: 400 });
  }

  const force = payload?.force === true;
  const keywords = payload?.keywords?.trim() || undefined;

  try {
    // Auto-ingest if not yet in DB (fetches caption tracks via YouTube API or Supadata).
    const record = await getYoutubeVideoRecord(videoId);
    console.log(`[高光接口] videoId=${videoId} DB记录=${record ? `transcriptStatus=${record.transcriptStatus}` : "无"} keywords=${keywords ?? "无"} force=${force}`);
    if (!videoId.startsWith("local:") && (!record || record.transcriptStatus !== "ready")) {
      console.log(`[高光接口] 触发 ingest，尝试获取字幕/Supadata转录`);
      await ingestYoutubeUrl(`https://www.youtube.com/watch?v=${videoId}`).catch((err: unknown) => {
        console.log(`[高光接口] ingest 失败（将降级到视觉分析）: ${err instanceof Error ? err.message : String(err)}`);
      });
    }

    const result = await generateYoutubeHighlights({ videoId, force, keywords });
    // Normalise to { clips } so the editor can consume it directly.
    return NextResponse.json({ ...result, clips: result.items });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown highlight failure" },
      { status: 500 }
    );
  }
}
