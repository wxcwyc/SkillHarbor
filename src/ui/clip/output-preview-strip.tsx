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
  thumbnailUrl?: string;
  videoUrl?: string;
};

function durationLabel(durationMs: number) {
  return `${Math.max(0, Math.round(durationMs / 1000))} 秒`;
}

export function OutputPreviewStrip(props: {
  items: OutputPreviewItem[];
  activeId?: string | null;
  playing?: boolean;
  mode?: "plans" | "renders";
  onSelect: (id: string) => void;
}) {
  if (!props.items.length) return null;
  const renderMode = props.mode === "renders";

  return (
    <section className="videoops-output-preview" aria-label={renderMode ? "已生成成片" : "成片方案预览"}>
      <header>
        <div>
          <strong>{renderMode ? "已生成成片" : "成片方案"}</strong>
          <span>{renderMode ? "每个方案仅保留最新成片" : "点击缩略图立即预览"}</span>
        </div>
        <b>{props.items.length} 个{renderMode ? "成片" : "输出"}</b>
      </header>
      <div className="videoops-output-preview-list">
        {props.items.map((item) => {
          const active = item.id === props.activeId;
          return (
            <button
              key={item.id}
              type="button"
              className={active ? "is-active" : ""}
              aria-label={`${renderMode ? "预览最终成片" : "预览方案"} ${item.title}`}
              aria-current={active || undefined}
              onClick={() => props.onSelect(item.id)}
            >
              <span className="videoops-output-preview-media">
                <img
                  alt={`${item.title}缩略图`}
                  loading="lazy"
                  src={item.thumbnailUrl ?? `/api/video/slice-thumbnail?assetId=${encodeURIComponent(item.sourceAssetId)}&timestampMs=${item.thumbnailMs}`}
                  onError={(event) => { event.currentTarget.hidden = true; }}
                />
                <span>{renderMode ? "已生成" : active && props.playing ? "正在播放" : item.label}</span>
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
