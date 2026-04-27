"use client";

import React, { useState } from "react";

import type { YoutubeHighlightRecord } from "../../youtube/types";

type HighlightsPanelProps = {
  buttonLabel: string;
  onLoad: () => Promise<YoutubeHighlightRecord | null>;
  onSeek?: (startSec: number, highlightId: string) => void;
};

export function HighlightsPanel({ buttonLabel, onLoad, onSeek }: HighlightsPanelProps) {
  const [record, setRecord] = useState<YoutubeHighlightRecord | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleLoad() {
    setLoading(true);
    try {
      setRecord(await onLoad());
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="youtube-highlights-panel">
      <p>默认不在首屏自动生成，避免不必要的 token 消耗。</p>
      <div className="youtube-action-row">
        <button type="button" className="youtube-action-button active" onClick={handleLoad} disabled={loading}>
          {loading ? "生成中..." : buttonLabel}
        </button>
      </div>
      {record?.items?.length ? (
        <ol className="youtube-highlight-list">
          {record.items.map((item) => (
            <li key={item.id} className="youtube-highlight-item">
              <button
                type="button"
                className="youtube-highlight-button"
                aria-label={`跳转到高光 ${item.title}`}
                onClick={() => onSeek?.(Math.floor(item.startMs / 1000), item.id)}
              >
                <span className="meta-chip">{Math.floor(item.startMs / 1000)}s</span>
                <span>{item.title}</span>
              </button>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
