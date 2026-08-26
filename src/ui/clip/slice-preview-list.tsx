"use client";

import React, { type ReactNode } from "react";

import { creativeFocusLabel } from "../../video/brief/presentation";

export type MaterializedSlicePreview = {
  segmentId: string;
  playbackUrl: string;
  thumbnailUrl: string;
  sourceStartMs: number;
  sourceEndMs: number;
  durationMs: number;
};

export type SlicePreviewItem = {
  id: string;
  sourceAssetId: string;
  startMs: number;
  endMs: number;
  role: string;
  semanticSummary: string;
  valueDimensions?: string[];
  suggestedUses?: string[];
  enabled?: boolean;
  thumbnailUrl?: string;
  materializationStatusLabel?: string;
  materializedPreview?: MaterializedSlicePreview;
};

function formatTime(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function SlicePreviewList(props: {
  items: SlicePreviewItem[];
  selectedId?: string;
  className?: string;
  itemClassName?: (item: SlicePreviewItem) => string;
  onSelect?: (item: SlicePreviewItem) => void;
  renderActions?: (item: SlicePreviewItem) => ReactNode;
}) {
  return (
    <div className={`videoops-slice-preview-list ${props.className ?? ""}`.trim()}>
      {props.items.map((item) => {
        const current = item.id === props.selectedId;
        const tags = [...new Set([...(item.suggestedUses ?? []), ...(item.valueDimensions ?? [])])]
          .filter(Boolean)
          .slice(0, 3);
        return (
          <article
            key={item.id}
            className={`${props.itemClassName?.(item) ?? ""}${current ? " is-current" : ""}`.trim()}
          >
            <button
              type="button"
              className="videoops-slice-preview-trigger videoops-slice-select"
              aria-label={`${item.semanticSummary} ${formatTime(item.startMs)}-${formatTime(item.endMs)}`}
              aria-current={current || undefined}
              onClick={() => props.onSelect?.(item)}
            >
              <span className="videoops-slice-preview-media">
                <img
                  alt=""
                  loading="lazy"
                  src={item.thumbnailUrl ?? `/api/video/slice-thumbnail?assetId=${encodeURIComponent(item.sourceAssetId)}&timestampMs=${item.startMs}`}
                  onError={(event) => { event.currentTarget.hidden = true; }}
                />
                <span>{formatTime(item.startMs)}-{formatTime(item.endMs)}</span>
                {item.materializationStatusLabel ? (
                  <span className="videoops-slice-materialization-status">
                    {item.materializationStatusLabel}
                  </span>
                ) : null}
              </span>
              <span className="videoops-slice-preview-copy">
                <span>{creativeFocusLabel(item.role)}</span>
                <strong>{item.semanticSummary}</strong>
                {tags.length > 0 ? (
                  <span className="videoops-slice-preview-tags">
                    {tags.map((tag) => <span key={tag}>{creativeFocusLabel(tag)}</span>)}
                  </span>
                ) : null}
              </span>
            </button>
            {props.renderActions?.(item)}
          </article>
        );
      })}
    </div>
  );
}
