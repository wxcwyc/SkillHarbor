function extractYoutubeVideoIdFromUrl(input: string) {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./i, "");

    if (host === "youtu.be") {
      return parsed.pathname.split("/").filter(Boolean)[0] ?? null;
    }

    if (host === "youtube.com" || host === "m.youtube.com") {
      const watchId = parsed.pathname === "/watch" ? parsed.searchParams.get("v") : null;
      if (watchId) {
        return watchId;
      }

      const match = parsed.pathname.match(/^\/(?:shorts|embed|live)\/([^/?#]+)/i);
      if (match?.[1]) {
        return match[1];
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function getYoutubeWorkspaceHref(url: string) {
  const videoId = extractYoutubeVideoIdFromUrl(url);
  return videoId ? `/youtube/${videoId}` : url;
}
