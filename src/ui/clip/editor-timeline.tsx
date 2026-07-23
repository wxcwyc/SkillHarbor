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
  onZoomChange?: (zoom: number) => void;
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

const TRACK_H = 52;
const HEADER_W = 96;
const RULER_H = 28;

const TRACK_LABELS = ["视频片段", "解说", "配音", "背景音乐", "字幕"];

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
  onZoomChange,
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

  return (
    <div style={s.root}>
      {/* Track labels */}
      <div style={s.labelCol}>
        <div style={s.zoomControls}>
          <button
            type="button"
            aria-label="缩小时间轴"
            style={s.zoomButton}
            disabled={!onZoomChange || zoom <= 0.5}
            onClick={() => onZoomChange?.(Math.max(0.5, Number((zoom * 0.8).toFixed(2))))}
          >-</button>
          <button
            type="button"
            aria-label="放大时间轴"
            style={s.zoomButton}
            disabled={!onZoomChange || zoom >= 4}
            onClick={() => onZoomChange?.(Math.min(4, Number((zoom * 1.25).toFixed(2))))}
          >+</button>
        </div>
        {TRACK_LABELS.map((label) => (
          <div key={label} style={s.trackLabel}>{label}</div>
        ))}
      </div>

      {/* Rail area */}
      <div style={s.timelineViewport}>
        <div style={{ ...s.railArea, width: canvasWidth, minWidth: "100%" }}>
        {/* Ruler */}
        <div style={s.ruler} ref={railRef} onClick={handleRailClick}>
          {rulerTicks.map((tick) => (
            <div key={tick.ms} style={{ ...s.rulerTick, left: pct(tick.ms) }}>
              <span style={s.rulerLabel}>{tick.label}</span>
            </div>
          ))}
        </div>

        {/* Playhead (spans all tracks) */}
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

        {/* Track 1: Highlight clips */}
        <div style={s.track} onClick={handleRailClick} ref={trackRef} data-testid="clip-timeline-track">
          {/* Density heatmap bg */}
          <div style={s.heatmapRow}>
            {density.map((d, i) => (
              <div
                key={i}
                style={{
                  flex: 1,
                  height: "100%",
                  background: `rgba(191,90,54,${d * 0.22})`
                }}
              />
            ))}
          </div>
          {/* Clip segments */}
          {clips.map((clip) => {
            if (!clip.enabled || !durationMs) return null;
            const left = (clip.startMs / durationMs) * 100;
            const width = Math.max(((clip.endMs - clip.startMs) / durationMs) * 100, 0.5);
            const isSelected = clip.id === selectedClipId;
            return (
              <div
                key={clip.id}
                style={{
                  ...s.segment,
                  left: `${left}%`,
                  width: `${width}%`,
                  background: clip.color,
                  opacity: isSelected ? 1 : 0.72,
                  outline: isSelected ? "2px solid #fff" : "none",
                  outlineOffset: 1,
                  zIndex: isSelected ? 4 : 2
                }}
                title={clip.title}
              >
                <button
                  type="button"
                  aria-label={`选择片段 ${clip.title}`}
                  style={s.segmentSelect}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelectClip(clip);
                  }}
                >
                  {width > 4 ? <span style={s.segmentLabel}>{clip.title}</span> : null}
                </button>
                <button
                  type="button"
                  aria-label={`调整 ${clip.title} 开始时间`}
                  style={{ ...s.trimHandle, left: 0 }}
                  onPointerDown={(event) => startTrim(event, clip, "start")}
                />
                <button
                  type="button"
                  aria-label={`调整 ${clip.title} 结束时间`}
                  style={{ ...s.trimHandle, right: 0 }}
                  onPointerDown={(event) => startTrim(event, clip, "end")}
                />
              </div>
            );
          })}
        </div>

        {/* Track 2: Narration */}
        <div style={s.track} onClick={handleRailClick}>
          {narration.length > 0 && durationMs ? narration.map((item) => (
            <div key={item.id} title={item.text} style={{ ...s.narrationSegment, left: pct(item.startMs), width: pct(item.endMs - item.startMs) }}>
              <span style={s.segmentLabel}>{item.text}</span>
            </div>
          )) : <span style={s.emptyHint}>暂无解说</span>}
        </div>

        {/* Track 3: Voiceover */}
        <div style={s.track} onClick={handleRailClick}>
          {narration.some((item) => item.voiceover?.status === "ready") && durationMs ? narration.filter((item) => item.voiceover?.status === "ready").map((item) => (
            <div key={item.id} title={item.text} style={{ ...s.voiceoverSegment, left: pct(item.startMs), width: pct(item.endMs - item.startMs) }}>
              <span style={s.segmentLabel}>配音</span>
            </div>
          )) : <span style={s.emptyHint}>未生成配音</span>}
        </div>

        {/* Track 4: BGM */}
        <div style={s.track} onClick={handleRailClick}>
          {bgm && durationMs ? (
            <div
              style={{
                ...s.bgmSegment,
                left: pct(bgm.startMs),
                width: pct(bgm.endMs - bgm.startMs)
              }}
            >
              <button
                type="button"
                aria-label="调整 BGM 开始时间"
                style={{ ...s.trimHandle, left: 0 }}
                onPointerDown={(event) => startBgmTrim(event, "start")}
              />
              <span style={s.segmentLabel}>♪ 背景音乐</span>
              <button
                type="button"
                aria-label="调整 BGM 结束时间"
                style={{ ...s.trimHandle, right: 0 }}
                onPointerDown={(event) => startBgmTrim(event, "end")}
              />
            </div>
          ) : (
            <span style={s.emptyHint}>+ 添加背景音乐</span>
          )}
        </div>

        {/* Track 5: Captions */}
        <div style={s.track} onClick={handleRailClick}>
          {subtitles.length > 0 && durationMs ? subtitles.map((subtitle) => (
            <div
              key={subtitle.id}
              title={subtitle.text}
              style={{
                ...s.captionSegment,
                left: pct(subtitle.startMs),
                width: pct(subtitle.endMs - subtitle.startMs),
              }}
            >
              <span style={s.segmentLabel}>{subtitle.text}</span>
            </div>
          )) : <span style={s.emptyHint}>+ 添加字幕</span>}
        </div>
        </div>
      </div>
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  root: {
    display: "flex",
    width: "100%",
    background: "#18120f",
    borderTop: "1px solid rgba(255,255,255,0.07)",
    userSelect: "none"
  },
  labelCol: {
    width: HEADER_W,
    flexShrink: 0,
    borderRight: "1px solid rgba(255,255,255,0.07)"
  },
  zoomControls: {
    height: RULER_H,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    background: "#120e0b",
    borderBottom: "1px solid rgba(255,255,255,0.1)"
  },
  zoomButton: {
    width: 24,
    height: 22,
    padding: 0,
    border: "1px solid rgba(255,255,255,0.12)",
    borderRadius: 4,
    background: "rgba(255,255,255,0.04)",
    color: "rgba(255,255,255,0.72)",
    cursor: "pointer"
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
    letterSpacing: "0.04em"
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
    background: "#120e0b"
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
    background: "#ef4444",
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
    borderRadius: "50%",
    background: "#ef4444"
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
