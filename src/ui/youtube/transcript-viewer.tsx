"use client";

import React from "react";

import type { YoutubeTranscriptRecord } from "../../youtube/types";

type TranscriptViewerProps = {
  transcript: YoutubeTranscriptRecord;
  activeSegmentIndex?: number;
  onSeek?: (startSec: number, segmentIndex: number) => void;
};

export function TranscriptViewer({ transcript, activeSegmentIndex, onSeek }: TranscriptViewerProps) {
  return (
    <ol className="youtube-transcript-list">
      {transcript.segments.map((segment) => {
        const isActive = segment.index === activeSegmentIndex;
        return (
          <li key={`${segment.index}:${segment.startMs}`} className="youtube-transcript-item">
            <button
              type="button"
              aria-label={`跳转到字幕 ${segment.index + 1}`}
              className={isActive ? "youtube-transcript-button active" : "youtube-transcript-button"}
              onClick={() => onSeek?.(Math.floor(segment.startMs / 1000), segment.index)}
            >
              <span className="meta-chip">#{segment.index + 1}</span>
              <span>{segment.text}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
