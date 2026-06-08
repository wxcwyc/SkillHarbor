import type { YoutubeAnalysisSnapshot } from "./types";

export type YoutubeAnalysisExportFormat = "json" | "markdown";

function formatTime(ms: number | undefined) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) {
    return "--:--";
  }

  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function safeText(value: string | undefined | null) {
  return value?.replace(/\s+/g, " ").trim() || "";
}

export function renderYoutubeAnalysisMarkdown(snapshot: YoutubeAnalysisSnapshot) {
  const lines: string[] = [];
  const title = safeText(snapshot.video?.title) || snapshot.videoId;

  lines.push(`# ${title}`);
  lines.push("");
  lines.push(`- Video ID: ${snapshot.videoId}`);
  if (snapshot.video?.url) {
    lines.push(`- URL: ${snapshot.video.url}`);
  }
  if (snapshot.video?.channelTitle) {
    lines.push(`- Channel: ${snapshot.video.channelTitle}`);
  }
  lines.push(`- Transcript: ${snapshot.stageDetails.transcript.status}`);
  lines.push(`- Summary: ${snapshot.stageDetails.summary.status}`);
  lines.push(`- Translation: ${snapshot.stageDetails.translation.status}`);
  lines.push(`- Highlights: ${snapshot.stageDetails.highlights.status}`);
  lines.push("");

  if (snapshot.summary?.text) {
    lines.push("## Summary");
    lines.push("");
    lines.push(snapshot.summary.text);
    lines.push("");
  }

  if (snapshot.highlights.length > 0) {
    lines.push("## Highlights");
    lines.push("");
    for (const record of snapshot.highlights) {
      for (const item of record.items) {
        lines.push(
          `- ${formatTime(item.startMs)}-${formatTime(item.endMs)} ${safeText(item.title)}`
        );
        if (item.quote) {
          lines.push(`  ${safeText(item.quote)}`);
        }
      }
    }
    lines.push("");
  }

  if (snapshot.translations.length > 0) {
    lines.push("## Translations");
    lines.push("");
    for (const record of snapshot.translations) {
      lines.push(`### ${record.sourceLang} -> ${record.targetLang}`);
      lines.push("");
      for (const segment of record.segments) {
        lines.push(`- ${formatTime(segment.startMs)} ${safeText(segment.text)}`);
      }
      lines.push("");
    }
  }

  if (snapshot.sourceTranscript?.segments.length) {
    lines.push("## Transcript");
    lines.push("");
    for (const segment of snapshot.sourceTranscript.segments) {
      lines.push(`- ${formatTime(segment.startMs)} ${safeText(segment.text)}`);
    }
    lines.push("");
  }

  return lines.join("\n").trimEnd() + "\n";
}

export function renderYoutubeAnalysisJson(snapshot: YoutubeAnalysisSnapshot) {
  return JSON.stringify(snapshot, null, 2) + "\n";
}

export function renderYoutubeAnalysisExport(
  snapshot: YoutubeAnalysisSnapshot,
  format: YoutubeAnalysisExportFormat
) {
  return format === "markdown"
    ? renderYoutubeAnalysisMarkdown(snapshot)
    : renderYoutubeAnalysisJson(snapshot);
}
