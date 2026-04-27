"use client";

import React from "react";

type YoutubePlayerProps = {
  videoId: string;
  startAtSec?: number;
};

export function YoutubePlayer({ videoId, startAtSec = 0 }: YoutubePlayerProps) {
  const src = `https://www.youtube.com/embed/${videoId}?rel=0&modestbranding=1&start=${Math.max(0, Math.floor(startAtSec))}`;

  return (
    <div className="youtube-player-shell">
      <iframe
        title="YouTube player"
        className="youtube-player-frame"
        src={src}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
      />
    </div>
  );
}
