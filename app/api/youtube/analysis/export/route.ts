import { NextResponse } from "next/server";

import { getYoutubeAnalysisSnapshot } from "../../../../../src/youtube/api";
import {
  renderYoutubeAnalysisExport,
  type YoutubeAnalysisExportFormat
} from "../../../../../src/youtube/analysis-export";

export const runtime = "nodejs";

function parseFormat(value: string | null): YoutubeAnalysisExportFormat | null {
  if (!value || value === "json") {
    return "json";
  }

  if (value === "markdown" || value === "md") {
    return "markdown";
  }

  return null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const videoId = url.searchParams.get("videoId")?.trim();
  const format = parseFormat(url.searchParams.get("format")?.trim() ?? null);

  if (!videoId) {
    return NextResponse.json({ error: "Missing videoId" }, { status: 400 });
  }

  if (!format) {
    return NextResponse.json({ error: "Invalid format" }, { status: 400 });
  }

  const snapshot = await getYoutubeAnalysisSnapshot(videoId);
  const body = renderYoutubeAnalysisExport(snapshot, format);
  const filename = `youtube-${videoId}-analysis.${format === "markdown" ? "md" : "json"}`;

  return new Response(body, {
    headers: {
      "content-disposition": `attachment; filename="${filename}"`,
      "content-type": format === "markdown" ? "text/markdown; charset=utf-8" : "application/json"
    }
  });
}
