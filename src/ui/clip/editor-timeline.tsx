"use client";

import React, { useCallback, useRef } from "react";
import type { NarrationItem, OutputSubtitle } from "../../video/output-plan/types";

export type TimelineClip = {
  id: string;
  title: string;
  startMs: number;
  endMs: number;
  score: number;
  color: string;
  enabled: boolean;
};

export type BgmTrack = {
  url: string;
  startMs: number;
  endMs: number;
};

type Props = {
  durationMs: number;
  currentMs: number;
  clips: TimelineClip[];
  bgm?: BgmTrack | null;
  subtitles?: OutputSubtitle[];
  narration?: NarrationItem[];
  selectedClipId?: string | null;
  zoom?: number;
  playing?: boolean;
  canSplit?: boolean;
  canDelete?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  onZoomChange?: (zoom: number) => void;
  onTogglePlayback?: () => void;
  onSplitClip?: () => void;
  onDeleteClip?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onMoveClip?: (clipId: string, direction: -1 | 1) => void;
  onReorderClip?: (clipId: string, targetId: string) => void;
  onSeek: (ms: number) => void;
  onSelectClip: (clip: TimelineClip) => void;
  onUpdateClip?: (clipId: string, update: { startMs?: number; endMs?: number }) => void;
  onCommitClip?: (
    clipId: string,
    update: { startMs?: number; endMs?: number },
    previous: { startMs: number; endMs: number },
  ) => void;
  onUpdateBgm?: (update: { startMs?: number; endMs?: number }) => void;
};

const TRACK_H = 48;
const HEADER_W = 104;
const RULER_H = 28;

const TRACK_LABELS = ["视频", "解说字幕", "AI 配音", "BGM"];

function voiceoverTrackState(status?: NonNullable<NarrationItem["voiceover"]>["status"]) {
  if (status === "ready") return { label: "已生成", background: "rgba(111,168,78,0.72)" };
  if (status === "generating") return { label: "生成中", background: "rgba(61,158,201,0.72)" };
  if (status === "failed") return { label: "生成失败", background: "rgba(201,81,109,0.74)" };
  if (status === "degraded") return { label: "服务不可用", background: "rgba(212,168,67,0.76)" };
  return { label: "等待生成", background: "rgba(122,134,146,0.72)" };
}

function formatRulerTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return m > 0 ? `${m}:${sec.toString().padStart(2, "0")}` : `${sec}s`;
}

function buildDensityHeatmap(clips: TimelineClip[], durationMs: number, buckets = 120): number[] {
  if (!durationMs) return Array(buckets).fill(0);
  const bucketMs = durationMs / buckets;
  const density = Array(buckets).fill(0);
  clips.forEach((c) => {
    const s = Math.floor(c.startMs / bucketMs);
    const e = Math.min(Math.floor(c.endMs / bucketMs), buckets - 1);
    for (let i = s; i <= e; i++) density[i]++;
  });
  const max = Math.max(...density, 1);
  return density.map((d) => d / max);
}

export function EditorTimeline({
  durationMs,
  currentMs,
  clips,
  bgm,
  subtitles = [],
  narration = [],
  selectedClipId,
  zoom = 1,
  playing = false,
  canSplit = false,
  canDelete = false,
  canUndo = false,
  canRedo = false,
  onZoomChange,
  onTogglePlayback,
  onSplitClip,
  onDeleteClip,
  onUndo,
  onRedo,
  onMoveClip,
  onReorderClip,
  onSeek,
  onSelectClip,
  onUpdateClip,
  onCommitClip,
  onUpdateBgm
}: Props) {
  const railRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  const handleRailClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!railRef.current || !durationMs) return;
      const rect = railRef.current.getBoundingClientRect();
      const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      onSeek(Math.round(pct * durationMs));
    },
    [durationMs, onSeek]
  );

  const density = buildDensityHeatmap(clips, durationMs);

  const pct = (ms: number) => `${((ms / durationMs) * 100).toFixed(3)}%`;

  const msFromClientX = useCallback((clientX: number) => {
    if (!trackRef.current || !durationMs) return 0;
    const rect = trackRef.current.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(pct * durationMs);
  }, [durationMs]);

  const startTrim = useCallback((
    event: React.PointerEvent<HTMLButtonElement>,
    clip: TimelineClip,
    edge: "start" | "end"
  ) => {
    if (!onUpdateClip || !durationMs) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    onSelectClip(clip);
    let latestUpdate: { startMs?: number; endMs?: number } | null = null;

    const handleMove = (moveEvent: PointerEvent) => {
      const nextMs = msFromClientX(moveEvent.clientX);
      latestUpdate = edge === "start"
        ? { startMs: Math.min(nextMs, clip.endMs - 500) }
        : { endMs: Math.max(nextMs, clip.startMs + 500) };
      onUpdateClip(clip.id, latestUpdate);
    };
    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      if (latestUpdate) {
        onCommitClip?.(clip.id, latestUpdate, { startMs: clip.startMs, endMs: clip.endMs });
      }
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  }, [durationMs, msFromClientX, onCommitClip, onSelectClip, onUpdateClip]);

  const startBgmTrim = useCallback((
    event: React.PointerEvent<HTMLButtonElement>,
    edge: "start" | "end"
  ) => {
    if (!onUpdateBgm || !bgm || !durationMs) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);

    const handleMove = (moveEvent: PointerEvent) => {
      const nextMs = msFromClientX(moveEvent.clientX);
      if (edge === "start") {
        onUpdateBgm({ startMs: Math.min(nextMs, bgm.endMs - 500) });
      } else {
        onUpdateBgm({ endMs: Math.max(nextMs, bgm.startMs + 500) });
      }
    };
    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  }, [bgm, durationMs, msFromClientX, onUpdateBgm]);

  // Build ruler ticks
  const rulerTicks: { ms: number; label: string }[] = [];
  if (durationMs > 0) {
    const totalSec = durationMs / 1000;
    const tickInterval = totalSec <= 60 ? 10 : totalSec <= 300 ? 30 : totalSec <= 900 ? 60 : 120;
    for (let s = 0; s <= totalSec; s += tickInterval) {
      rulerTicks.push({ ms: s * 1000, label: formatRulerTime(s * 1000) });
    }
  }

  const playheadPct = durationMs > 0 ? (currentMs / durationMs) * 100 : 0;
  const canvasWidth = Math.max(Math.ceil(720 * zoom), Math.ceil((durationMs / 1000) * 12 * zoom));
  const captionItems = narration.length
    ? narration
    : subtitles.map((subtitle) => ({
      ...subtitle,
      evidenceIds: [],
    }));
  const selectedIndex = clips.findIndex((clip) => clip.id === selectedClipId);

  return (
    <section className="videoops-pro-timeline" role="region" aria-label="专业时间轴">
      <div className="videoops-timeline-toolbar" role="toolbar" aria-label="时间轴编辑工具">
        <div className="videoops-timeline-transport">
          <button type="button" aria-label={playing ? "暂停成片" : "播放成片"} disabled={!onTogglePlayback} onClick={onTogglePlayback}>
            {playing ? "Ⅱ" : "▶"}
          </button>
          <output>{formatRulerTime(currentMs)} / {formatRulerTime(durationMs)}</output>
        </div>
        <div className="videoops-timeline-edit-actions">
          <button type="button" aria-label="撤销编辑" disabled={!canUndo || !onUndo} onClick={onUndo}>↶</button>
          <button type="button" aria-label="重做编辑" disabled={!canRedo || !onRedo} onClick={onRedo}>↷</button>
          <span />
          <button type="button" aria-label="片段前移" disabled={selectedIndex <= 0 || !onMoveClip || !selectedClipId} onClick={() => selectedClipId && onMoveClip?.(selectedClipId, -1)}>←</button>
          <button type="button" aria-label="片段后移" disabled={selectedIndex < 0 || selectedIndex >= clips.length - 1 || !onMoveClip || !selectedClipId} onClick={() => selectedClipId && onMoveClip?.(selectedClipId, 1)}>→</button>
          <button type="button" aria-label="切割片段" disabled={!canSplit || !onSplitClip} onClick={onSplitClip}>切割</button>
          <button type="button" aria-label="删除片段" disabled={!canDelete || !onDeleteClip} onClick={onDeleteClip}>删除</button>
        </div>
        <div className="videoops-timeline-zoom">
          <button type="button" aria-label="缩小时间轴" disabled={!onZoomChange || zoom <= 0.5} onClick={() => onZoomChange?.(Math.max(0.5, Number((zoom * 0.8).toFixed(2))))}>−</button>
          <span>{Math.round(zoom * 100)}%</span>
          <button type="button" aria-label="放大时间轴" disabled={!onZoomChange || zoom >= 4} onClick={() => onZoomChange?.(Math.min(4, Number((zoom * 1.25).toFixed(2))))}>+</button>
        </div>
      </div>

      <div style={s.root}>
        <div style={s.labelCol}>
          <div style={s.rulerCorner}>轨道</div>
          {TRACK_LABELS.map((label) => (
            <div key={label} data-track-label style={s.trackLabel}>{label}</div>
          ))}
        </div>

        <div style={s.timelineViewport}>
          <div style={{ ...s.railArea, width: canvasWidth, minWidth: "100%" }}>
            <div style={s.ruler} ref={railRef} onClick={handleRailClick}>
              {rulerTicks.map((tick) => (
                <div key={tick.ms} style={{ ...s.rulerTick, left: pct(tick.ms) }}>
                  <span style={s.rulerLabel}>{tick.label}</span>
                </div>
              ))}
            </div>

            {durationMs > 0 && (
              <div
                style={{
                  ...s.playhead,
                  left: `${playheadPct}%`,
                  height: RULER_H + TRACK_H * TRACK_LABELS.length
                }}
              >
                <div style={s.playheadHead} />
              </div>
            )}

            <div style={s.track} onClick={handleRailClick} ref={trackRef} data-testid="clip-timeline-track">
              <div style={s.heatmapRow}>
                {density.map((d, i) => <div key={i} style={{ flex: 1, height: "100%", background: `rgba(228,111,63,${d * 0.18})` }} />)}
              </div>
              {clips.map((clip) => {
                if (!clip.enabled || !durationMs) return null;
                const left = (clip.startMs / durationMs) * 100;
                const width = Math.max(((clip.endMs - clip.startMs) / durationMs) * 100, 0.5);
                const isSelected = clip.id === selectedClipId;
                return (
                  <div
                    key={clip.id}
                    data-testid={`timeline-clip-${clip.id}`}
                    draggable={Boolean(onReorderClip)}
                    style={{
                      ...s.segment,
                      left: `${left}%`,
                      width: `${width}%`,
                      background: clip.color,
                      opacity: isSelected ? 1 : 0.76,
                      outline: isSelected ? "2px solid #f4f6f8" : "none",
                      outlineOffset: 1,
                      zIndex: isSelected ? 4 : 2,
                    }}
                    title={`${clip.title}，拖动可调整顺序`}
                    onDragStart={(event) => event.dataTransfer.setData("text/plain", clip.id)}
                    onDragOver={(event) => { if (onReorderClip) event.preventDefault(); }}
                    onDrop={(event) => {
                      if (!onReorderClip) return;
                      event.preventDefault();
                      const sourceId = event.dataTransfer.getData("text/plain");
                      if (sourceId && sourceId !== clip.id) onReorderClip(sourceId, clip.id);
                    }}
                  >
                    <button type="button" aria-label={`选择片段 ${clip.title}`} style={s.segmentSelect} onClick={(event) => { event.stopPropagation(); onSelectClip(clip); }}>
                      {width > 4 ? <span style={s.segmentLabel}>{clip.title}</span> : null}
                    </button>
                    <button type="button" aria-label={`调整 ${clip.title} 开始时间`} style={{ ...s.trimHandle, left: 0 }} onPointerDown={(event) => startTrim(event, clip, "start")} />
                    <button type="button" aria-label={`调整 ${clip.title} 结束时间`} style={{ ...s.trimHandle, right: 0 }} onPointerDown={(event) => startTrim(event, clip, "end")} />
                  </div>
                );
              })}
            </div>

            <div style={s.track} onClick={handleRailClick}>
              {captionItems.length > 0 && durationMs ? captionItems.map((item) => (
                <div key={item.id} title={item.text} style={{ ...s.narrationSegment, left: pct(item.startMs), width: pct(item.endMs - item.startMs) }}>
                  <span style={s.segmentLabel}>{item.text}</span>
                </div>
              )) : <span style={s.emptyHint}>尚未生成解说字幕</span>}
            </div>

            <div style={s.track} onClick={handleRailClick}>
              {narration.length > 0 && durationMs ? narration.map((item) => {
                const status = voiceoverTrackState(item.voiceover?.status);
                return (
                  <div key={item.id} title={`${item.text} · ${status.label}`} style={{ ...s.voiceoverSegment, left: pct(item.startMs), width: pct(item.endMs - item.startMs), background: status.background }}>
                    <span style={s.segmentLabel}>{status.label}</span>
                  </div>
                );
              }) : <span style={s.emptyHint}>尚未生成 AI 配音</span>}
            </div>

            <div style={s.track} onClick={handleRailClick}>
              {bgm && durationMs ? (
                <div style={{ ...s.bgmSegment, left: pct(bgm.startMs), width: pct(bgm.endMs - bgm.startMs) }}>
                  <button type="button" aria-label="调整 BGM 开始时间" style={{ ...s.trimHandle, left: 0 }} onPointerDown={(event) => startBgmTrim(event, "start")} />
                  <span style={s.segmentLabel}>BGM</span>
                  <button type="button" aria-label="调整 BGM 结束时间" style={{ ...s.trimHandle, right: 0 }} onPointerDown={(event) => startBgmTrim(event, "end")} />
                </div>
              ) : <span style={s.emptyHint}>从右侧 BGM 面板加入音乐</span>}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

const s: Record<string, React.CSSProperties> = {
  root: {
    display: "flex",
    width: "100%",
    minHeight: 0,
    background: "#111418",
    userSelect: "none"
  },
  labelCol: {
    width: HEADER_W,
    flexShrink: 0,
    borderRight: "1px solid rgba(255,255,255,0.07)"
  },
  rulerCorner: {
    height: RULER_H,
    display: "flex",
    alignItems: "center",
    paddingLeft: 12,
    borderBottom: "1px solid rgba(255,255,255,0.08)",
    color: "rgba(255,255,255,0.35)",
    fontSize: 10,
    background: "#15191d"
  },
  trackLabel: {
    height: TRACK_H,
    display: "flex",
    alignItems: "center",
    paddingLeft: 12,
    fontSize: 11,
    fontWeight: 600,
    color: "rgba(255,255,255,0.45)",
    borderBottom: "1px solid rgba(255,255,255,0.06)",
    background: "#15191d"
  },
  timelineViewport: {
    flex: 1,
    minWidth: 0,
    overflowX: "auto",
    overflowY: "hidden"
  },
  railArea: {
    position: "relative",
    overflow: "visible"
  },
  ruler: {
    height: RULER_H,
    position: "relative",
    borderBottom: "1px solid rgba(255,255,255,0.1)",
    cursor: "crosshair",
    background: "#15191d"
  },
  rulerTick: {
    position: "absolute",
    top: 0,
    bottom: 0,
    display: "flex",
    alignItems: "flex-end",
    paddingBottom: 4,
    borderLeft: "1px solid rgba(255,255,255,0.12)"
  },
  rulerLabel: {
    fontSize: 10,
    color: "rgba(255,255,255,0.38)",
    paddingLeft: 3,
    fontFamily: "monospace"
  },
  playhead: {
    position: "absolute",
    top: 0,
    width: 2,
    background: "#f4c35c",
    zIndex: 20,
    pointerEvents: "none",
    transform: "translateX(-1px)"
  },
  playheadHead: {
    position: "absolute",
    top: -1,
    left: "50%",
    transform: "translateX(-50%)",
    width: 10,
    height: 10,
    background: "#f4c35c",
    clipPath: "polygon(0 0, 100% 0, 50% 100%)"
  },
  track: {
    height: TRACK_H,
    position: "relative",
    borderBottom: "1px solid rgba(255,255,255,0.06)",
    cursor: "crosshair",
    overflow: "hidden"
  },
  captionSegment: {
    position: "absolute",
    top: 10,
    height: 30,
    borderRadius: 4,
    background: "rgba(212,168,67,0.68)",
    color: "#fff",
    display: "flex",
    alignItems: "center",
    overflow: "hidden",
    padding: "0 6px",
  },
  narrationSegment: {
    position: "absolute",
    top: 10,
    height: 30,
    borderRadius: 4,
    background: "rgba(61,158,201,0.68)",
    display: "flex",
    alignItems: "center",
    overflow: "hidden",
    padding: "0 6px"
  },
  voiceoverSegment: {
    position: "absolute",
    top: 10,
    height: 30,
    borderRadius: 4,
    background: "rgba(111,168,78,0.62)",
    display: "flex",
    alignItems: "center",
    overflow: "hidden",
    padding: "0 6px"
  },
  heatmapRow: {
    position: "absolute",
    inset: 0,
    display: "flex",
    pointerEvents: "none"
  },
  segment: {
    position: "absolute",
    top: 8,
    height: TRACK_H - 16,
    borderRadius: 5,
    cursor: "pointer",
    overflow: "hidden",
    display: "flex",
    alignItems: "center",
    transition: "opacity 0.12s, outline 0.12s"
  },
  segmentSelect: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    padding: "0 12px",
    border: "none",
    background: "transparent",
    display: "flex",
    alignItems: "center",
    textAlign: "left",
    cursor: "pointer",
    overflow: "hidden"
  },
  trimHandle: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: 8,
    border: "none",
    background: "rgba(255,255,255,0.72)",
    cursor: "ew-resize",
    padding: 0,
    opacity: 0.82,
    zIndex: 2
  },
  segmentLabel: {
    fontSize: 11,
    fontWeight: 600,
    color: "#fff",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    textShadow: "0 1px 3px rgba(0,0,0,0.5)"
  },
  bgmSegment: {
    position: "absolute",
    top: 8,
    height: TRACK_H - 16,
    borderRadius: 5,
    background: "rgba(26,127,100,0.55)",
    border: "1px solid rgba(26,200,150,0.4)",
    display: "flex",
    alignItems: "center",
    paddingLeft: 8,
    overflow: "hidden"
  },
  emptyHint: {
    position: "absolute",
    top: "50%",
    left: 12,
    transform: "translateY(-50%)",
    fontSize: 11,
    color: "rgba(255,255,255,0.2)",
    pointerEvents: "none"
  }
};
