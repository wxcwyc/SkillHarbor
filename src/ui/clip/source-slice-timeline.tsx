"use client";

import React, { useCallback, useEffect, useMemo, useRef } from "react";

import type { TimelineClip } from "./editor-timeline";

type AssignedSlice = {
  clip: TimelineClip;
  lane: number;
};

type Props = {
  durationMs: number;
  currentMs: number;
  clips: TimelineClip[];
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
};

const LANE_HEIGHT = 34;

export function assignSourceSliceLanes(clips: TimelineClip[]): AssignedSlice[] {
  const laneEnds: number[] = [];

  return [...clips]
    .sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs || left.id.localeCompare(right.id))
    .map((clip) => {
      let lane = laneEnds.findIndex((endMs) => endMs <= clip.startMs);
      if (lane === -1) lane = laneEnds.length;
      laneEnds[lane] = clip.endMs;
      return { clip, lane };
    });
}

function formatTime(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function rulerInterval(durationMs: number): number {
  const seconds = durationMs / 1000;
  if (seconds <= 60) return 10_000;
  if (seconds <= 300) return 30_000;
  if (seconds <= 900) return 60_000;
  return 120_000;
}

export function SourceSliceTimeline({
  durationMs,
  currentMs,
  clips,
  selectedClipId,
  zoom = 1,
  onZoomChange,
  onSeek,
  onSelectClip,
  onUpdateClip,
  onCommitClip,
}: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const activeTrimCleanupRef = useRef<(() => void) | null>(null);
  const assigned = useMemo(() => assignSourceSliceLanes(clips), [clips]);
  const laneCount = Math.max(1, ...assigned.map(({ lane }) => lane + 1));
  const canvasWidth = `${Math.max(1, zoom) * 100}%`;
  const selectedCount = clips.filter((clip) => clip.enabled).length;

  useEffect(() => () => {
    activeTrimCleanupRef.current?.();
  }, []);

  const timeFromClientX = useCallback((clientX: number) => {
    if (!trackRef.current || durationMs <= 0) return 0;
    const rect = trackRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(ratio * durationMs);
  }, [durationMs]);

  const seekFromPointer = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    onSeek(timeFromClientX(event.clientX));
  }, [onSeek, timeFromClientX]);

  const seekFromKeyboard = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    let nextMs: number | null = null;
    if (event.key === "ArrowLeft") nextMs = currentMs - 1_000;
    if (event.key === "ArrowRight") nextMs = currentMs + 1_000;
    if (event.key === "Home") nextMs = 0;
    if (event.key === "End") nextMs = durationMs;
    if (nextMs === null) return;
    event.preventDefault();
    onSeek(Math.min(durationMs, Math.max(0, nextMs)));
  }, [currentMs, durationMs, onSeek]);

  const beginTrim = useCallback((
    event: React.PointerEvent<HTMLButtonElement>,
    clip: TimelineClip,
    edge: "start" | "end",
  ) => {
    if (!onUpdateClip || durationMs <= 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    onSelectClip(clip);
    activeTrimCleanupRef.current?.();
    let latestUpdate: { startMs?: number; endMs?: number } | null = null;

    const handleMove = (moveEvent: PointerEvent) => {
      const nextMs = timeFromClientX(moveEvent.clientX);
      latestUpdate = edge === "start"
        ? { startMs: Math.min(nextMs, clip.endMs - 1) }
        : { endMs: Math.max(nextMs, clip.startMs + 1) };
      onUpdateClip(clip.id, latestUpdate);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", cleanup);
      if (activeTrimCleanupRef.current === cleanup) activeTrimCleanupRef.current = null;
    };
    const handleUp = () => {
      const committedUpdate = latestUpdate;
      cleanup();
      if (committedUpdate) {
        onCommitClip?.(clip.id, committedUpdate, {
          startMs: clip.startMs,
          endMs: clip.endMs,
        });
      }
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", cleanup);
    activeTrimCleanupRef.current = cleanup;
  }, [durationMs, onCommitClip, onSelectClip, onUpdateClip, timeFromClientX]);

  const ticks: number[] = [];
  if (durationMs > 0) {
    const interval = rulerInterval(durationMs);
    for (let ms = 0; ms <= durationMs; ms += interval) ticks.push(ms);
  }

  const percent = (ms: number) => durationMs > 0 ? `${(ms / durationMs) * 100}%` : "0%";

  return (
    <div className="videoops-source-timeline" data-lanes={laneCount}>
      <header className="videoops-source-timeline-header">
        <div>
          <strong>源片段时间轴</strong>
          <span>全部候选 {clips.length}</span>
          <span>已选 {selectedCount}</span>
        </div>
        <div className="videoops-source-timeline-zoom" aria-label="时间轴缩放">
          <button
            type="button"
            aria-label="缩小源时间轴"
            disabled={!onZoomChange || zoom <= 1}
            onClick={() => onZoomChange?.(Math.max(1, Number((zoom * 0.8).toFixed(2))))}
          >
            -
          </button>
          <button
            type="button"
            aria-label="放大源时间轴"
            disabled={!onZoomChange || zoom >= 4}
            onClick={() => onZoomChange?.(Math.min(4, Number((zoom * 1.25).toFixed(2))))}
          >
            +
          </button>
        </div>
      </header>

      <div className="videoops-source-timeline-viewport">
        <div className="videoops-source-timeline-canvas" style={{ width: canvasWidth }}>
          <div className="videoops-source-timeline-ruler" onClick={seekFromPointer}>
            {ticks.map((tick) => (
              <span key={tick} style={{ left: percent(tick) }}>
                {formatTime(tick)}
              </span>
            ))}
          </div>

          <div
            className="videoops-source-timeline-overview"
            role="slider"
            tabIndex={0}
            aria-label="源视频时间位置"
            aria-valuemin={0}
            aria-valuemax={durationMs}
            aria-valuenow={Math.min(Math.max(currentMs, 0), durationMs)}
            onClick={seekFromPointer}
            onKeyDown={seekFromKeyboard}
          >
            {assigned.map(({ clip }) => (
              <i
                key={clip.id}
                className={clip.enabled ? "is-enabled" : "is-backup"}
                style={{ left: percent(clip.startMs), width: percent(clip.endMs - clip.startMs) }}
              />
            ))}
          </div>

          <div
            ref={trackRef}
            className="videoops-source-timeline-track"
            data-testid="source-slice-track"
            style={{ height: laneCount * LANE_HEIGHT }}
            onClick={seekFromPointer}
          >
            {assigned.map(({ clip, lane }) => {
              const selected = clip.id === selectedClipId;
              const state = clip.enabled ? "已选" : "备选";
              return (
                <div
                  key={clip.id}
                  className={`videoops-source-slice-segment${clip.enabled ? " is-enabled" : " is-backup"}${selected ? " is-selected" : ""}`}
                  style={{
                    left: percent(clip.startMs),
                    top: lane * LANE_HEIGHT + 4,
                    width: `max(${percent(clip.endMs - clip.startMs)}, 10px)`,
                    "--slice-color": clip.color,
                  } as React.CSSProperties}
                  title={`${clip.title} · ${formatTime(clip.startMs)}-${formatTime(clip.endMs)}`}
                >
                  <button
                    type="button"
                    className="videoops-source-slice-select"
                    aria-label={`选择${state}片段 ${clip.title}`}
                    aria-pressed={selected}
                    data-lane={lane}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelectClip(clip);
                    }}
                  >
                    <span>{clip.title}</span>
                  </button>
                  {selected ? (
                    <>
                      <button
                        type="button"
                        className="videoops-source-slice-trim is-start"
                        aria-label={`调整 ${clip.title} 开始时间`}
                        onPointerDown={(event) => beginTrim(event, clip, "start")}
                      />
                      <button
                        type="button"
                        className="videoops-source-slice-trim is-end"
                        aria-label={`调整 ${clip.title} 结束时间`}
                        onPointerDown={(event) => beginTrim(event, clip, "end")}
                      />
                    </>
                  ) : null}
                </div>
              );
            })}

            {durationMs > 0 ? (
              <div
                className="videoops-source-timeline-playhead"
                style={{ left: percent(Math.min(Math.max(currentMs, 0), durationMs)) }}
              />
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
