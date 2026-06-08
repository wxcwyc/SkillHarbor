import {
  getYoutubeAnalysisSnapshot,
  getYoutubeDetailSummary as getYoutubeDetailSummaryFromApi,
  getYoutubeTranscript as getYoutubeTranscriptFromApi,
  getYoutubeTranscriptStatus as getYoutubeTranscriptStatusFromApi,
  ingestYoutubeUrl
} from "./api";
import type {
  YoutubeAnalysisSnapshot,
  YoutubeHighlightRecord,
  YoutubeTranscriptRecord,
  YoutubeTranscriptStatusPayload
} from "./types";

export type YoutubeVideoPageLanguageOption = {
  lang: string;
  label: string;
  kind: "source" | "native" | "translation";
};

export type YoutubeVideoPageModel = {
  videoId: string;
  summary: string | null;
  analysisSnapshot: YoutubeAnalysisSnapshot | null;
  status: YoutubeTranscriptStatusPayload;
  transcript: YoutubeTranscriptRecord | null;
  languageOptions: YoutubeVideoPageLanguageOption[];
  highlightButtonLabel: string;
};

export type YoutubeVideoPageClient = {
  getYoutubeDetailSummary(videoId: string): Promise<string | null>;
  getYoutubeAnalysisSnapshot(videoId: string): Promise<YoutubeAnalysisSnapshot>;
  getYoutubeTranscriptStatus(videoId: string): Promise<YoutubeTranscriptStatusPayload>;
  getYoutubeTranscript(videoId: string, lang: string): Promise<YoutubeTranscriptRecord | null>;
  getYoutubeHighlights(videoId: string): Promise<YoutubeHighlightRecord | null>;
  ingestYoutubeVideo(videoId: string): Promise<YoutubeTranscriptStatusPayload>;
};

function isChineseLang(lang: string | undefined) {
  return typeof lang === "string" && /^zh(?:-|$)/i.test(lang);
}

function formatLanguageLabel(lang: string, kind: YoutubeVideoPageLanguageOption["kind"]) {
  if (/^en(?:-|$)/i.test(lang)) {
    return "English";
  }

  if (isChineseLang(lang)) {
    return kind === "translation" ? "中文（翻译）" : "中文";
  }

  return kind === "translation" ? `${lang}（翻译）` : lang;
}

function buildLanguageOptions(status: YoutubeTranscriptStatusPayload) {
  if (!status.transcriptReady || !status.sourceLang) {
    return [] as YoutubeVideoPageLanguageOption[];
  }

  const options: YoutubeVideoPageLanguageOption[] = [
    {
      lang: status.sourceLang,
      label: formatLanguageLabel(status.sourceLang, "source"),
      kind: "source"
    }
  ];

  for (const lang of status.nativeTargetLangs ?? []) {
    options.push({
      lang,
      label: formatLanguageLabel(lang, "native"),
      kind: "native"
    });
  }

  if (
    !isChineseLang(status.sourceLang) &&
    !(status.nativeTargetLangs ?? []).some((lang) => isChineseLang(lang))
  ) {
    options.push({
      lang: "zh-CN",
      label: formatLanguageLabel("zh-CN", "translation"),
      kind: "translation"
    });
  }

  return options;
}

export async function loadYoutubeVideoPageModel(
  videoId: string,
  client: YoutubeVideoPageClient = {
    getYoutubeDetailSummary: async (id: string) =>
      getYoutubeDetailSummaryFromApi({
        url: `https://www.youtube.com/watch?v=${id}`
      }),
    getYoutubeAnalysisSnapshot,
    getYoutubeTranscriptStatus: getYoutubeTranscriptStatusFromApi,
    getYoutubeTranscript: getYoutubeTranscriptFromApi,
    getYoutubeHighlights: async (_videoId: string) => null as YoutubeHighlightRecord | null,
    ingestYoutubeVideo: async (id: string) =>
      ingestYoutubeUrl(`https://www.youtube.com/watch?v=${id}`)
  }
): Promise<YoutubeVideoPageModel> {
  const initialStatus = await client.getYoutubeTranscriptStatus(videoId);

  const resolvedStatus =
    initialStatus.transcriptReady ||
    initialStatus.transcriptStatus === "processing" ||
    (initialStatus.transcriptStatus === "failed" && !initialStatus.canRetryTranscriptIngest)
      ? initialStatus
      : await client.ingestYoutubeVideo(videoId);

  const [summary, transcript, analysisSnapshot] = await Promise.all([
    client.getYoutubeDetailSummary(videoId),
    resolvedStatus.transcriptReady && resolvedStatus.sourceLang
      ? client.getYoutubeTranscript(videoId, resolvedStatus.sourceLang)
      : Promise.resolve(null),
    client.getYoutubeAnalysisSnapshot(videoId).catch(() => null)
  ]);

  return {
    videoId,
    summary,
    analysisSnapshot,
    status: resolvedStatus,
    transcript,
    languageOptions: buildLanguageOptions(resolvedStatus),
    highlightButtonLabel: "生成高光"
  };
}
