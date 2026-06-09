"use client";

import React, { useEffect, useState } from "react";
import type { YoutubeHighlightTimelineRecord } from "../../youtube/types";
import type {
  YoutubeCompositionPlan,
  YoutubeCompositionClip,
  YoutubeCompositionAudioTrack
} from "../../youtube/highlights/composer-types";

type ClipState = {
  candidateId: string;
  title: string;
  startMs: number;
  endMs: number;
  enabled: boolean;
  voiceoverText: string;
  transition: "cut" | "fade";
};

type Props = {
  videoId: string;
  timeline: YoutubeHighlightTimelineRecord | null;
  onSave: (plan: YoutubeCompositionPlan) => Promise<void>;
};

function buildClipState(timeline: YoutubeHighlightTimelineRecord | null): ClipState[] {
  return timeline?.items.map((item) => ({
    candidateId: item.candidateId,
    title: item.title,
    startMs: item.startMs,
    endMs: item.endMs,
    enabled: item.enabled,
    voiceoverText: "",
    transition: "cut" as const
  })) ?? [];
}

export function HighlightCompositionEditor({ videoId, timeline, onSave }: Props) {
  const [clips, setClips] = useState<ClipState[]>(() => buildClipState(timeline));
  const [bgmUrl, setBgmUrl] = useState("");
  const [bgmVolumeDb, setBgmVolumeDb] = useState(-12);
  const [aspectRatio, setAspectRatio] = useState<"16:9" | "9:16" | "1:1" | "4:3">("16:9");
  const [exportTarget, setExportTarget] = useState<"local" | "youtube" | "tiktok" | "instagram">("youtube");
  const [fps, setFps] = useState(30);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setClips(buildClipState(timeline));
  }, [timeline]);

  if (!timeline) {
    return <p>暂无候选片段。请先生成高光或剪辑方案。</p>;
  }

  function updateClip(index: number, patch: Partial<ClipState>) {
    setClips((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      const compositionClips: YoutubeCompositionClip[] = clips.map((c) => ({
        sourceVideoId: videoId,
        startMs: c.startMs,
        endMs: c.endMs,
        title: c.title,
        transition: { kind: c.transition },
        ...(c.voiceoverText ? { voiceover: { text: c.voiceoverText, provider: "local" as const } } : {})
      }));

      const audioTracks: YoutubeCompositionAudioTrack[] = [];
      if (bgmUrl.trim()) {
        audioTracks.push({ kind: "bgm", url: bgmUrl.trim(), volumeDb: bgmVolumeDb });
      }

      const plan: YoutubeCompositionPlan = {
        id: `plan-${Date.now()}`,
        videoId,
        profileId: timeline!.profileId,
        timelineId: timeline!.id,
        clips: compositionClips,
        audioTracks,
        renderTarget: { format: "mp4", width: aspectRatio === "9:16" ? 1080 : 1920, height: aspectRatio === "9:16" ? 1920 : 1080, fps },
        aspectRatio,
        exportTarget,
        createdAt: new Date().toISOString()
      };

      await onSave(plan);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <h3>合成方案编辑</h3>

      <section>
        <h4>片段编排</h4>
        {clips.map((clip, index) => (
          <div key={clip.candidateId} style={{ marginBottom: 8 }}>
            <input
              type="checkbox"
              aria-label={`启用片段 ${index + 1}`}
              checked={clip.enabled}
              onChange={(e) => updateClip(index, { enabled: e.target.checked })}
            />
            <input
              type="text"
              aria-label={`片段 ${index + 1} 标题`}
              value={clip.title}
              onChange={(e) => updateClip(index, { title: e.target.value })}
            />
            <select
              aria-label={`片段 ${index + 1} 转场`}
              value={clip.transition}
              onChange={(e) => updateClip(index, { transition: e.target.value as "cut" | "fade" })}
            >
              <option value="cut">硬切</option>
              <option value="fade">淡入淡出</option>
            </select>
            <input
              type="text"
              aria-label={`片段 ${index + 1} 配音文案`}
              placeholder="配音文案"
              value={clip.voiceoverText}
              onChange={(e) => updateClip(index, { voiceoverText: e.target.value })}
            />
          </div>
        ))}
      </section>

      <section>
        <h4>BGM</h4>
        <label htmlFor="bgm-url">BGM 链接</label>
        <input
          id="bgm-url"
          type="text"
          value={bgmUrl}
          onChange={(e) => setBgmUrl(e.target.value)}
          placeholder="https://…/bgm.mp3"
        />
        <label htmlFor="bgm-volume">BGM 音量 dB</label>
        <input
          id="bgm-volume"
          type="number"
          min={-60}
          max={0}
          value={bgmVolumeDb}
          onChange={(e) => setBgmVolumeDb(Number(e.target.value))}
        />
      </section>

      <section>
        <h4>输出设置</h4>
        <label htmlFor="aspect-ratio">画幅比例</label>
        <select
          id="aspect-ratio"
          value={aspectRatio}
          onChange={(e) => setAspectRatio(e.target.value as typeof aspectRatio)}
        >
          <option value="16:9">16:9</option>
          <option value="9:16">9:16</option>
          <option value="1:1">1:1</option>
          <option value="4:3">4:3</option>
        </select>

        <label htmlFor="export-target">发布目标</label>
        <select
          id="export-target"
          value={exportTarget}
          onChange={(e) => setExportTarget(e.target.value as typeof exportTarget)}
        >
          <option value="youtube">YouTube</option>
          <option value="tiktok">TikTok</option>
          <option value="instagram">Instagram</option>
          <option value="local">本地</option>
        </select>

        <label htmlFor="fps">FPS</label>
        <select
          id="fps"
          value={fps}
          onChange={(e) => setFps(Number(e.target.value))}
        >
          <option value={30}>30</option>
          <option value={60}>60</option>
        </select>
      </section>

      <button onClick={handleSave} disabled={saving}>
        {saving ? "保存中…" : "保存合成方案"}
      </button>
      <p>当前会保存可渲染的合成方案；MP4 导出会在渲染接口接入后开放。</p>
      {error && <p style={{ color: "red" }}>{error}</p>}
    </div>
  );
}
