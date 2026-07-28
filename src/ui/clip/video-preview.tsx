"use client";

import React from "react";

type VideoPreviewProps = {
  src: string;
  label: string;
  title: string;
  hint?: string;
  videoRef?: React.RefObject<HTMLVideoElement | null>;
  onTimeUpdate?: (currentMs: number) => void;
  onPause?: () => void;
};

export function VideoPreview({ src, label, title, hint, videoRef, onTimeUpdate, onPause }: VideoPreviewProps) {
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
        ref={videoRef}
        src={src}
        onLoadedMetadata={(event) => onTimeUpdate?.(Math.round(event.currentTarget.currentTime * 1000))}
        onTimeUpdate={(event) => onTimeUpdate?.(Math.round(event.currentTarget.currentTime * 1000))}
        onPause={onPause}
      />
      {hint ? <p>{hint}</p> : null}
    </div>
  );
}
