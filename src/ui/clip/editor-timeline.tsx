"use client";

import React, { useCallback, useRef } from "react";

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
  selectedClipId?: string | null;
  onSeek: (ms: number) => void;
  onSelectClip: (clip: TimelineClip) => void;
};

const TRACK_H = 52;
const HEADER_W = 80;
const RULER_H = 28;

const TRACK_LABELS = ["高光片段", "背景音乐", "字幕"];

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

export function EditorTimeline({ durationMs, currentMs, clips, bgm, selectedClipId, onSeek, onSelectClip }: Props) {
  const railRef = useRef<HTMLDivElement>(null);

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

  return (
    <div style={s.root}>
      {/* Track labels */}
      <div style={s.labelCol}>
        <div style={{ height: RULER_H }} />
        {TRACK_LABELS.map((label) => (
          <div key={label} style={s.trackLabel}>{label}</div>
        ))}
      </div>

      {/* Rail area */}
      <div style={s.railArea}>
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
        <div style={s.track} onClick={handleRailClick}>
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
                onClick={(e) => { e.stopPropagation(); onSelectClip(clip); }}
                title={clip.title}
              >
                {width > 4 && (
                  <span style={s.segmentLabel}>{clip.title}</span>
                )}
              </div>
            );
          })}
        </div>

        {/* Track 2: BGM */}
        <div style={s.track} onClick={handleRailClick}>
          {bgm && durationMs ? (
            <div
              style={{
                ...s.bgmSegment,
                left: pct(bgm.startMs),
                width: pct(bgm.endMs - bgm.startMs)
              }}
            >
              <span style={s.segmentLabel}>♪ 背景音乐</span>
            </div>
          ) : (
            <span style={s.emptyHint}>+ 添加背景音乐</span>
          )}
        </div>

        {/* Track 3: Captions placeholder */}
        <div style={s.track} onClick={handleRailClick}>
          <span style={s.emptyHint}>+ 添加字幕</span>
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
  railArea: {
    flex: 1,
    position: "relative",
    overflow: "hidden"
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
    paddingLeft: 6,
    transition: "opacity 0.12s, outline 0.12s"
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
