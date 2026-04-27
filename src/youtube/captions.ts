import type { YoutubeTranscriptFragmentLike } from "./transcript-normalizer";
import type { YoutubeCaptionTrack, YoutubeTranscriptSource } from "./types";

export type YoutubeCaptionTrackListClient = {
  listTracks(videoId: string): Promise<YoutubeCaptionTrack[]>;
  getTrackSegments(videoId: string, track: YoutubeCaptionTrack): Promise<YoutubeTranscriptFragmentLike[]>;
};

function isEnglishTrack(track: YoutubeCaptionTrack) {
  return /^en(?:-|$)/i.test(track.lang);
}

function isChineseTrack(track: YoutubeCaptionTrack) {
  return /^zh(?:-|$)/i.test(track.lang);
}

function compareTrackPreference(a: YoutubeCaptionTrack, b: YoutubeCaptionTrack) {
  if (a.kind === b.kind) {
    return 0;
  }

  return a.kind === "manual" ? -1 : 1;
}

function choosePreferredTrack(tracks: YoutubeCaptionTrack[]) {
  return [...tracks].sort(compareTrackPreference)[0] ?? null;
}

export function chooseSourceCaptionTrack(tracks: YoutubeCaptionTrack[]) {
  const englishTrack = choosePreferredTrack(tracks.filter(isEnglishTrack));
  if (englishTrack) {
    return englishTrack;
  }

  return choosePreferredTrack(tracks);
}

export function findNativeChineseCaptionTrack(tracks: YoutubeCaptionTrack[], sourceTrack?: YoutubeCaptionTrack | null) {
  if (sourceTrack && isChineseTrack(sourceTrack)) {
    return null;
  }

  return choosePreferredTrack(
    tracks.filter((track) => isChineseTrack(track) && track.lang !== sourceTrack?.lang)
  );
}

export function getTranscriptSourceForCaptionTrack(track: YoutubeCaptionTrack): YoutubeTranscriptSource {
  return track.kind === "manual" ? "youtube-manual" : "youtube-auto";
}
