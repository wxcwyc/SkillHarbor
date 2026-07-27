"use client";

import React from "react";

export type OutputPreviewItem = {
  id: string;
  label: string;
  title: string;
  targetPlatform: string;
  durationMs: number;
  clipCount: number;
  sourceAssetId: string;
  thumbnailMs: number;
};

function durationLabel(durationMs: number) {
  return `${Math.max(0, Math.round(durationMs / 1000))} 秒`;
}

export function OutputPreviewStrip(props: {
  items: OutputPreviewItem[];
  activeId?: string | null;
  playing?: boolean;
  onSelect: (id: string) => void;
}) {
  if (!props.items.length) return null;

  return (
    <section className="videoops-output-preview" aria-label="成片方案预览">
      <header>
        <div>
          <strong>成片方案</strong>
          <span>点击缩略图立即预览</span>
        </div>
        <b>{props.items.length} 个输出</b>
      </header>
      <div className="videoops-output-preview-list">
        {props.items.map((item) => {
          const active = item.id === props.activeId;
          return (
            <button
              key={item.id}
              type="button"
              className={active ? "is-active" : ""}
              aria-label={`预览方案 ${item.title}`}
              aria-current={active || undefined}
              onClick={() => props.onSelect(item.id)}
            >
              <span className="videoops-output-preview-media">
                <img
                  alt={`${item.title}缩略图`}
                  loading="lazy"
                  src={`/api/video/slice-thumbnail?assetId=${encodeURIComponent(item.sourceAssetId)}&timestampMs=${item.thumbnailMs}`}
                  onError={(event) => { event.currentTarget.hidden = true; }}
                />
                <span>{active && props.playing ? "正在播放" : item.label}</span>
              </span>
              <span className="videoops-output-preview-copy">
                <strong>{item.title}</strong>
                <span>{item.targetPlatform}</span>
                <small>{durationLabel(item.durationMs)} · {item.clipCount} 个片段</small>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
