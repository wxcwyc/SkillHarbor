import type { VideoSource } from "./types";

export type ClassifiedVideoUrl = {
  source: VideoSource;
  normalizedUrl: string;
  platformVideoId?: string;
};

export function classifyVideoUrl(input: string): ClassifiedVideoUrl {
  const normalizedUrl = input.trim();
  const unknown = (): ClassifiedVideoUrl => ({ source: "unknown", normalizedUrl });

  let url: URL;
  try {
    url = new URL(normalizedUrl);
  } catch {
    return unknown();
  }

  const hostname = url.hostname.toLowerCase();

  if (isHost(hostname, "youtube.com")) {
    const platformVideoId =
      url.pathname === "/watch" ? url.searchParams.get("v") || undefined : undefined;
    return withOptionalId("youtube", normalizedUrl, platformVideoId);
  }

  if (isHost(hostname, "youtu.be")) {
    const platformVideoId = firstPathSegment(url);
    return withOptionalId("youtube", normalizedUrl, platformVideoId);
  }

  if (isHost(hostname, "bilibili.com") || isHost(hostname, "b23.tv")) {
    return { source: "bilibili", normalizedUrl };
  }

  if (isHost(hostname, "tiktok.com")) {
    return { source: "tiktok", normalizedUrl };
  }

  if (isHost(hostname, "douyin.com")) {
    return { source: "douyin", normalizedUrl };
  }

  if (isHost(hostname, "xiaohongshu.com") || isHost(hostname, "xhslink.com")) {
    return { source: "xiaohongshu", normalizedUrl };
  }

  if (isDirectMediaUrl(url)) {
    return { source: "direct", normalizedUrl };
  }

  return unknown();
}

function isHost(hostname: string, domain: string) {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function firstPathSegment(url: URL) {
  return url.pathname.split("/").find(Boolean);
}

function isDirectMediaUrl(url: URL) {
  return /\.(mp4|webm|mov|m4v|ogg|ogv)$/i.test(url.pathname);
}

function withOptionalId(
  source: VideoSource,
  normalizedUrl: string,
  platformVideoId?: string,
): ClassifiedVideoUrl {
  return platformVideoId ? { source, normalizedUrl, platformVideoId } : { source, normalizedUrl };
}
