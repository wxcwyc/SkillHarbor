import {
  generateYoutubeHighlights as generateYoutubeHighlightsFromApi,
  getYoutubeDetailSummary as getYoutubeDetailSummaryFromApi,
  getYoutubeTranscript,
  getYoutubeTranscriptStatus,
  ingestYoutubeUrl as ingestYoutubeUrlFromApi
} from "./api";

export async function getYoutubeDetailSummary(videoId: string) {
  return getYoutubeDetailSummaryFromApi({
    url: `https://www.youtube.com/watch?v=${videoId}`
  });
}

export async function getYoutubeHighlights(videoId: string) {
  return generateYoutubeHighlightsFromApi({ videoId });
}

export async function ingestYoutubeVideo(videoId: string) {
  return ingestYoutubeUrlFromApi(`https://www.youtube.com/watch?v=${videoId}`);
}

export { getYoutubeTranscriptStatus, getYoutubeTranscript };
