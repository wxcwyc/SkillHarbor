import type { ResolvedPlatformTranscript } from "./transcript-resolver";

const YOUTUBE_CAPTIONS_API = "https://www.googleapis.com/youtube/v3/captions";

type CaptionItem = {
  id?: string;
  etag?: string;
  snippet?: {
    language?: string;
    trackKind?: string;
  };
};

function parseSbvTimestamp(value: string) {
  const match = value.trim().match(/^(\d+):(\d{2}):(\d{2})[.,](\d{3})$/);
  if (!match) return null;
  return (
    Number(match[1]) * 3_600_000 +
    Number(match[2]) * 60_000 +
    Number(match[3]) * 1_000 +
    Number(match[4])
  );
}

export function parseSbvTranscript(source: string) {
  const segments: Array<{ text: string; startMs: number; endMs: number }> = [];
  for (const block of source.replace(/\r/g, "").split(/\n\s*\n/)) {
    const [timing, ...textLines] = block.split("\n");
    const [rawStart, rawEnd] = timing?.split(",") ?? [];
    const startMs = rawStart ? parseSbvTimestamp(rawStart) : null;
    const endMs = rawEnd ? parseSbvTimestamp(rawEnd) : null;
    const text = textLines.join(" ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    if (startMs !== null && endMs !== null && endMs > startMs && text) {
      segments.push({ text, startMs, endMs });
    }
  }
  return segments;
}

function chooseTrack(items: CaptionItem[]) {
  return [...items]
    .filter((item) => item.id && item.snippet?.language)
    .sort((a, b) => {
      const aAuto = a.snippet?.trackKind?.toUpperCase() === "ASR" ? 1 : 0;
      const bAuto = b.snippet?.trackKind?.toUpperCase() === "ASR" ? 1 : 0;
      return aAuto - bAuto;
    })[0];
}

export function createYoutubeOfficialTranscriptResolver(options: {
  getAccessToken?: () => string | undefined;
  fetchImpl?: typeof fetch;
} = {}) {
  const getAccessToken = options.getAccessToken ?? (() => process.env.SKILLHARBOR_YOUTUBE_OAUTH_ACCESS_TOKEN);
  const fetchImpl = options.fetchImpl ?? fetch;

  return async (videoId: string): Promise<ResolvedPlatformTranscript | null> => {
    const accessToken = getAccessToken()?.trim();
    if (!accessToken) return null;
    const headers = { Authorization: `Bearer ${accessToken}` };
    const listUrl = new URL(YOUTUBE_CAPTIONS_API);
    listUrl.searchParams.set("part", "id,snippet");
    listUrl.searchParams.set("videoId", videoId);
    const listResponse = await fetchImpl(listUrl.toString(), { headers });
    if (listResponse.status === 401 || listResponse.status === 403 || listResponse.status === 404) return null;
    if (!listResponse.ok) throw new Error(`YouTube captions.list failed with ${listResponse.status}`);

    const payload = await listResponse.json() as { items?: CaptionItem[] };
    const track = chooseTrack(payload.items ?? []);
    if (!track?.id) return null;
    const downloadUrl = new URL(`${YOUTUBE_CAPTIONS_API}/${encodeURIComponent(track.id)}`);
    downloadUrl.searchParams.set("tfmt", "sbv");
    const downloadResponse = await fetchImpl(downloadUrl.toString(), { headers });
    if (downloadResponse.status === 401 || downloadResponse.status === 403 || downloadResponse.status === 404) return null;
    if (!downloadResponse.ok) throw new Error(`YouTube captions.download failed with ${downloadResponse.status}`);
    const segments = parseSbvTranscript(await downloadResponse.text());
    if (segments.length === 0) return null;

    return {
      provider: "youtube-official-oauth",
      version: track.etag ?? track.id,
      language: track.snippet?.language,
      trackKind: track.snippet?.trackKind?.toUpperCase() === "ASR" ? "auto" : "manual",
      segments,
    };
  };
}

export const resolveYoutubeOfficialTranscript = createYoutubeOfficialTranscriptResolver();
