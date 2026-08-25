import type { MediaProtocol, OnlineMediaResolver, ResolvedStream } from "../types";
import { inspectWithYtDlp } from "../yt-dlp-runner";

type YouTubeFormat = {
  url?: string;
  protocol?: string;
  vcodec?: string;
  acodec?: string;
  width?: number;
  height?: number;
  tbr?: number;
  abr?: number;
};

type YouTubeMetadata = {
  duration?: number | null;
  formats?: YouTubeFormat[];
};

function assertYouTubeUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("invalid_youtube_url");
  }
  const hostname = url.hostname.toLowerCase();
  const allowedHost = hostname === "youtu.be"
    || hostname === "youtube.com"
    || hostname.endsWith(".youtube.com")
    || hostname === "youtube-nocookie.com"
    || hostname.endsWith(".youtube-nocookie.com");
  if (url.protocol !== "https:" || !allowedHost) throw new Error("invalid_youtube_url");
}

function protocolOf(format: YouTubeFormat): MediaProtocol {
  if (format.protocol?.includes("m3u8")) return "hls";
  if (format.protocol?.includes("dash")) return "dash";
  return "progressive";
}

function streamOf(format: YouTubeFormat): ResolvedStream | null {
  if (!format.url) return null;
  return {
    url: format.url,
    codec: format.vcodec !== "none" ? format.vcodec : format.acodec,
    width: format.width,
    height: format.height,
    bitrate: format.tbr ?? format.abr,
  };
}

export function createYouTubeMediaResolver(options: {
  inspect?: (sourceUrl: string) => Promise<YouTubeMetadata>;
} = {}): OnlineMediaResolver {
  const inspect = options.inspect ?? inspectWithYtDlp;
  return {
    source: "youtube",
    version: "youtube-yt-dlp-v1",
    async resolve(asset) {
      assertYouTubeUrl(asset.originalUrl);
      const metadata = await inspect(asset.originalUrl);
      if (!Number.isFinite(metadata.duration) || Number(metadata.duration) <= 0) {
        throw new Error("youtube_duration_unavailable");
      }
      const formats = metadata.formats ?? [];
      const videoStreams = formats
        .filter((format) => format.vcodec !== undefined && format.vcodec !== "none")
        .map(streamOf)
        .filter((stream): stream is ResolvedStream => stream !== null);
      const audioStreams = formats
        .filter((format) => format.acodec !== undefined && format.acodec !== "none")
        .map(streamOf)
        .filter((stream): stream is ResolvedStream => stream !== null);
      const protocol = formats.find((format) => format.url)
        ? protocolOf(formats.find((format) => format.url)!)
        : "progressive";
      return {
        source: "youtube",
        sourceUrl: asset.originalUrl,
        protocol,
        durationMs: Math.round(Number(metadata.duration) * 1000),
        videoStreams,
        audioStreams,
      };
    },
  };
}
