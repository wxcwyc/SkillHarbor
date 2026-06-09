"use client";

import React from "react";

type VideoPreviewProps = {
  src: string;
  label: string;
  title: string;
  hint?: string;
};

export function VideoPreview({ src, label, title, hint }: VideoPreviewProps) {
  return (
    <div className="video-preview-shell">
      <div className="video-preview-header">
        <span>{label}</span>
        <strong>{title}</strong>
      </div>
      <video
        aria-label={label}
        className="video-preview-player"
        controls
        preload="metadata"
        src={src}
      />
      {hint ? <p>{hint}</p> : null}
    </div>
  );
}
