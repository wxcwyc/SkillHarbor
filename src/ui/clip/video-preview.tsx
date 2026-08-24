"use client";

import React from "react";

type VideoPreviewProps = {
  src: string;
  label: string;
  title: string;
  hint?: string;
  videoRef?: React.RefObject<HTMLVideoElement | null>;
  standbyVideoRef?: React.RefObject<HTMLVideoElement | null>;
  activeVideoSlot?: 0 | 1;
  onTimeUpdate?: (currentMs: number) => void;
  onPause?: () => void;
};

export function VideoPreview({
  src,
  label,
  title,
  hint,
  videoRef,
  standbyVideoRef,
  activeVideoSlot = 0,
  onTimeUpdate,
  onPause,
}: VideoPreviewProps) {
  const players = [
    { ref: videoRef, slot: 0 as const },
    { ref: standbyVideoRef, slot: 1 as const },
  ];
  return (
    <div className="video-preview-shell">
      <div className="video-preview-header">
        <span>{label}</span>
        <strong>{title}</strong>
      </div>
      <div className="video-preview-player-stack">
        {players.map(({ ref, slot }) => (
          <video
            key={slot}
            aria-label={slot === activeVideoSlot ? label : `${label}缓冲`}
            aria-hidden={slot !== activeVideoSlot}
            className={`video-preview-player${slot === activeVideoSlot ? " is-active" : ""}`}
            controls={slot === activeVideoSlot}
            muted={slot !== activeVideoSlot}
            preload="auto"
            ref={ref}
            src={src}
            tabIndex={slot === activeVideoSlot ? 0 : -1}
            onLoadedMetadata={slot === activeVideoSlot
              ? (event) => onTimeUpdate?.(Math.round(event.currentTarget.currentTime * 1000))
              : undefined}
            onTimeUpdate={slot === activeVideoSlot
              ? (event) => onTimeUpdate?.(Math.round(event.currentTarget.currentTime * 1000))
              : undefined}
            onPause={slot === activeVideoSlot ? onPause : undefined}
          />
        ))}
      </div>
      {hint ? <p>{hint}</p> : null}
    </div>
  );
}
