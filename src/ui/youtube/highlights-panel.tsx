"use client";

import React, { useState } from "react";

import type { YoutubeHighlightRecord } from "../../youtube/types";

type HighlightsPanelProps = {
  buttonLabel: string;
  onLoad: () => Promise<YoutubeHighlightRecord | null>;
  onSeek?: (startSec: number, highlightId: string) => void;
  onRecord?: (record: YoutubeHighlightRecord) => void;
};

export function HighlightsPanel({ buttonLabel, onLoad, onSeek, onRecord }: HighlightsPanelProps) {
  const [record, setRecord] = useState<YoutubeHighlightRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLoad() {
    setLoading(true);
    setError(null);
    try {
      const nextRecord = await onLoad();
      setRecord(nextRecord);
      if (nextRecord) {
        onRecord?.(nextRecord);
      }
      if (!nextRecord?.items.length) {
        setError("没有生成可用高光。");
      }
    } catch (highlightError) {
      setError(highlightError instanceof Error ? highlightError.message : "高光生成失败。");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="youtube-highlights-panel">
      <p>按需生成，优先使用 AI；AI 不可用时会使用本地字幕评分作为备选。</p>
      {record ? (
        <p className="youtube-highlight-meta">
          来源：
          {record.generationSource === "llm" ? "AI" : "本地备选"}
          {" · "}
          模型：
          {record.model}
          {" · "}
          {record.items.length} 条
        </p>
      ) : null}
      <div className="youtube-action-row">
        <button type="button" className="youtube-action-button active" onClick={handleLoad} disabled={loading}>
          {loading ? "生成中..." : buttonLabel}
        </button>
      </div>
      {error ? <p className="youtube-inline-status error" role="alert">{error}</p> : null}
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
                <span className="youtube-highlight-time">
                  {Math.floor(item.startMs / 1000)}s - {Math.floor(item.endMs / 1000)}s
                </span>
                <strong>{item.title}</strong>
                <span>{item.quote}</span>
                {typeof item.confidence === "number" ? (
                  <span className="youtube-highlight-confidence">
                    置信度 {Math.round(item.confidence * 100)}%
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
