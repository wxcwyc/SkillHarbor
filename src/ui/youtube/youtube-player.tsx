"use client";

import React from "react";

type YoutubePlayerProps = {
  videoId: string;
  startAtSec?: number;
  autoplay?: boolean;
};

export function YoutubePlayer({ videoId, startAtSec = 0, autoplay = false }: YoutubePlayerProps) {
  const src = `https://www.youtube.com/embed/${videoId}?rel=0&modestbranding=1&start=${Math.max(0, Math.floor(startAtSec))}${autoplay ? "&autoplay=1" : ""}`;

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
