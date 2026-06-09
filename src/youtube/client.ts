import type {
  YoutubeAnalysisSearchPayload,
  YoutubeAnalysisSnapshot,
  YoutubeHighlightRecord,
  YoutubeTranscriptRecord,
  YoutubeTranscriptStatusPayload,
  YoutubeTranslationSegment
} from "./types";
import type { YoutubeAnalysisJobRecord } from "./jobs";
import type { YoutubeCompositionPlan } from "./highlights/composer-types";

type JsonErrorPayload = {
  error?: string;
};

export type YoutubeTranslatedSegmentsPayload = {
  videoId: string;
  sourceLang: string;
  targetLang: string;
  transcriptVersion: string;
  segments: YoutubeTranslationSegment[];
};

async function readJsonOrThrow<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => null)) as (T & JsonErrorPayload) | null;

  if (!response.ok) {
    throw new Error(
      payload && typeof payload.error === "string" ? payload.error : `Request failed with ${response.status}`
    );
  }

  return payload as T;
}

export async function getYoutubeDetailSummary(videoId: string) {
  const params = new URLSearchParams({ videoId });
  const response = await fetch(`/api/youtube/summary?${params.toString()}`);
  const payload = await readJsonOrThrow<{ summary: string | null }>(response);
  return payload.summary;
}

export async function getYoutubeAnalysisSnapshot(videoId: string) {
  const params = new URLSearchParams({ videoId });
  const response = await fetch(`/api/youtube/analysis?${params.toString()}`);
  return readJsonOrThrow<YoutubeAnalysisSnapshot>(response);
}

export async function searchYoutubeAnalysis(videoId: string, query: string) {
  const params = new URLSearchParams({ videoId, q: query });
  const response = await fetch(`/api/youtube/analysis/search?${params.toString()}`);
  return readJsonOrThrow<YoutubeAnalysisSearchPayload>(response);
}

export async function createYoutubeAnalysisJob(input: {
  videoId: string;
  stage: "transcript" | "summary" | "translation" | "highlights" | "all";
}) {
  const response = await fetch("/api/youtube/analysis/jobs", {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(input)
  });

  return readJsonOrThrow<YoutubeAnalysisJobRecord>(response);
}

export async function getYoutubeAnalysisJob(id: string) {
  const params = new URLSearchParams({ id });
  const response = await fetch(`/api/youtube/analysis/jobs?${params.toString()}`);
  return readJsonOrThrow<YoutubeAnalysisJobRecord>(response);
}

export async function getYoutubeTranscriptStatus(videoId: string) {
  const params = new URLSearchParams({ videoId });
  const response = await fetch(`/api/youtube/transcript/status?${params.toString()}`);
  return readJsonOrThrow<YoutubeTranscriptStatusPayload>(response);
}

export async function getYoutubeTranscript(videoId: string, lang: string) {
  const params = new URLSearchParams({ videoId, lang });
  const response = await fetch(`/api/youtube/transcript?${params.toString()}`);
  const payload = await readJsonOrThrow<{ transcript: YoutubeTranscriptRecord }>(response);
  return payload.transcript;
}

export async function getYoutubeHighlights(videoId: string) {
  const response = await fetch("/api/youtube/highlights", {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({ videoId })
  });

  return readJsonOrThrow<YoutubeHighlightRecord | null>(response);
}

export async function saveYoutubeCompositionPlan(plan: YoutubeCompositionPlan) {
  const response = await fetch("/api/youtube/highlights/compose", {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(plan)
  });

  return readJsonOrThrow<{ id: string; version: number }>(response);
}

export async function getYoutubeWorkspaceTranscript(videoId: string, lang: string) {
  const params = new URLSearchParams({ videoId, lang });
  const response = await fetch(`/api/youtube/transcript?${params.toString()}`);
  const payload = await readJsonOrThrow<{ transcript: YoutubeTranscriptRecord }>(response);
  return payload.transcript;
}

export async function translateYoutubeSegments(input: {
  videoId: string;
  sourceLang: string;
  targetLang: string;
  transcriptVersion: string;
  segmentIndexes: number[];
}) {
  const response = await fetch("/api/youtube/translate", {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(input)
  });

  return readJsonOrThrow<YoutubeTranslatedSegmentsPayload>(response);
}

export async function ingestYoutubeVideo(videoId: string) {
  const response = await fetch("/api/youtube/ingest", {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      url: `https://www.youtube.com/watch?v=${videoId}`
    })
  });

  return readJsonOrThrow<YoutubeTranscriptStatusPayload>(response);
}
