"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { extractYoutubeVideoId } from "../../youtube/youtube-url";

export function UrlInputForm() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit() {
    setError(null);
    const videoId = extractYoutubeVideoId(url);
    if (!videoId) {
      setError("Invalid YouTube URL");
      return;
    }
    router.push(`/youtube/${videoId}`);
  }

  return (
    <div>
      <input
        type="text"
        aria-label="YouTube URL"
        placeholder="Paste a YouTube URL…"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
      />
      <button onClick={handleSubmit} disabled={url.trim() === ""}>
        Analyze
      </button>
      {error && <p>{error}</p>}
    </div>
  );
}
