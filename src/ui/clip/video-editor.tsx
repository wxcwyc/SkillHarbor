"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { EditorTimeline, type BgmTrack, type TimelineClip } from "./editor-timeline";
import { VideoPreview } from "./video-preview";

declare global {
  interface Window {
    YT: {
      Player: new (
        el: HTMLElement,
        opts: {
          videoId: string;
          playerVars?: Record<string, unknown>;
          events?: {
            onReady?: (e: { target: YTPlayer }) => void;
            onStateChange?: (e: { data: number }) => void;
          };
        }
      ) => YTPlayer;
      PlayerState: { PLAYING: number; PAUSED: number; ENDED: number };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

type YTPlayer = {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(sec: number, allowSeek: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  destroy(): void;
};

const CLIP_PALETTE = [
  "#bf5a36", "#e0793c", "#d4a843", "#6fa84e",
  "#3d9ec9", "#7b5ea7", "#c9516d", "#4da880"
];

type Tab = "clips" | "keywords" | "bgm" | "export";
type SaveState = "idle" | "saving" | "saved" | "error";
type EditorSourceMode = "youtube" | "local" | "video-asset";
type VideoAssetPayload = {
  id: string;
  source?: string;
  originalUrl?: string;
  storagePath?: string;
  platformMetadata?: Record<string, unknown>;
};
type ClipAssetPayload = {
  id: string;
  title: string;
  role: string;
  startMs?: number;
  endMs?: number;
  reason?: string;
  hookScore?: number;
  proofScore?: number;
  payoffScore?: number;
  conversionScore?: number;
};
type StoredPlanPayload = {
  id: string;
  clips?: Array<{ id?: string; title?: string; startMs: number; endMs: number }>;
  createdAt?: string;
};

type Props = {
  videoId: string;
  initialKeywords?: string;
  initialGame?: string;
  initialObjective?: string;
  initialTargetPlatform?: string;
};

function getEditorSourceMode(videoId: string): EditorSourceMode {
  if (videoId.startsWith("video_asset_")) {
    return "video-asset";
  }

  if (videoId.startsWith("local:")) {
    return "local";
  }

  return "youtube";
}

export function VideoEditor({
  videoId,
  initialKeywords,
  initialGame: initialContentType,
  initialObjective,
  initialTargetPlatform
}: Props) {
  const sourceMode = getEditorSourceMode(videoId);
  const isYoutubeSource = sourceMode === "youtube";
  const usesYoutubeHighlightApi = sourceMode !== "video-asset";
  const isGenericAsset = sourceMode === "video-asset";

  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [clips, setClips] = useState<TimelineClip[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [durationMs, setDurationMs] = useState(0);
  const [currentMs, setCurrentMs] = useState(0);
  const [tab, setTab] = useState<Tab>(initialKeywords ? "keywords" : "clips");
  const [contentType] = useState(initialContentType ?? "auto");
  const [objective] = useState(initialObjective ?? "growth");
  const [targetPlatform] = useState(initialTargetPlatform ?? "douyin");
  const [assetPreviewUrl, setAssetPreviewUrl] = useState<string | null>(null);
  const [storedClipAssets, setStoredClipAssets] = useState<ClipAssetPayload[]>([]);
  const [storedPlans, setStoredPlans] = useState<StoredPlanPayload[]>([]);
  const [latestPlan, setLatestPlan] = useState<StoredPlanPayload | null>(null);

  // highlights generation
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);

  // keyword-based generation
  const [keywordInput, setKeywordInput] = useState(initialKeywords ?? "");
  type HighlightSession = { id: string; keywords: string; itemCount: number; updatedAt: string; items: Array<{ id: string; title: string; quote?: string; startMs: number; endMs: number; confidence?: number }> };
  const [keywordSessions, setKeywordSessions] = useState<HighlightSession[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // bgm
  const [bgmUrl, setBgmUrl] = useState("");
  const [bgmTrack, setBgmTrack] = useState<BgmTrack | null>(null);

  // export / save
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [renderState, setRenderState] = useState<SaveState>("idle");
  const [renderMessage, setRenderMessage] = useState<string | null>(null);
  const [aspectRatio, setAspectRatio] = useState<"16:9" | "9:16" | "1:1">("16:9");
  const [exportTarget, setExportTarget] = useState<"local" | "youtube" | "tiktok">("local");

  // Load YouTube IFrame API
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!isYoutubeSource) {
      containerRef.current?.replaceChildren();
      return;
    }

    function initPlayer() {
      if (!containerRef.current) return;
      containerRef.current.replaceChildren();
      const div = document.createElement("div");
      div.id = `yt-player-${videoId}`;
      containerRef.current.appendChild(div);

      playerRef.current = new window.YT.Player(div, {
        videoId,
        playerVars: { autoplay: 0, modestbranding: 1, rel: 0 },
        events: {
          onReady: (e) => {
            const dur = e.target.getDuration();
            if (dur > 0) setDurationMs(Math.round(dur * 1000));
          },
          onStateChange: (e) => {
            const playing = e.data === window.YT.PlayerState.PLAYING;
            if (playing) {
              pollRef.current = setInterval(() => {
                const t = playerRef.current?.getCurrentTime() ?? 0;
                setCurrentMs(Math.round(t * 1000));
              }, 200);
            } else {
              if (pollRef.current) clearInterval(pollRef.current);
            }
          }
        }
      });
    }

    if (window.YT?.Player) {
      initPlayer();
    } else {
      window.onYouTubeIframeAPIReady = initPlayer;
      if (!document.getElementById("yt-iframe-api")) {
        const tag = document.createElement("script");
        tag.id = "yt-iframe-api";
        tag.src = "https://www.youtube.com/iframe_api";
        document.head.appendChild(tag);
      }
    }

    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
      playerRef.current?.destroy();
      playerRef.current = null;
    };
  }, [isYoutubeSource, videoId]);

  // Load existing timeline
  useEffect(() => {
    if (!isYoutubeSource) {
      return;
    }

    fetch(`/api/youtube/highlights/timeline?videoId=${encodeURIComponent(videoId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!Array.isArray(data?.clips)) return;
        setClips(applyPalette(data.clips));
      })
      .catch(() => {});
  }, [isYoutubeSource, videoId]);

  useEffect(() => {
    if (sourceMode !== "video-asset") {
      setAssetPreviewUrl(null);
      setStoredClipAssets([]);
      setStoredPlans([]);
      setLatestPlan(null);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/video/assets?assetId=${encodeURIComponent(videoId)}`);
        if (!response.ok) {
          return;
        }
        const payload = (await response.json()) as { asset?: VideoAssetPayload };
        const playbackUrl =
          typeof payload.asset?.platformMetadata?.playbackUrl === "string"
            ? payload.asset.platformMetadata.playbackUrl
            : typeof payload.asset?.platformMetadata?.localVideoId === "string"
              ? `/api/video/local-media?videoId=${encodeURIComponent(payload.asset.platformMetadata.localVideoId)}`
            : payload.asset?.source === "direct"
              ? payload.asset.originalUrl
              : null;
        if (!cancelled && playbackUrl) {
          setAssetPreviewUrl(playbackUrl);
        }
        const clipsResponse = await fetch(`/api/video/clip-assets?assetId=${encodeURIComponent(videoId)}`);
        if (clipsResponse.ok) {
          const clipsPayload = (await clipsResponse.json()) as { clipAssets?: ClipAssetPayload[] };
          if (!cancelled) {
            setStoredClipAssets(clipsPayload.clipAssets ?? []);
          }
        }
        const plansResponse = await fetch(`/api/video/plans?assetId=${encodeURIComponent(videoId)}`);
        if (plansResponse.ok) {
          const plansPayload = (await plansResponse.json()) as { plans?: StoredPlanPayload[] };
          if (!cancelled) {
            const plans = plansPayload.plans ?? [];
            setStoredPlans(plans);
            setLatestPlan(plans[0] ?? null);
          }
        }
      } catch {
        if (!cancelled) {
          setAssetPreviewUrl(null);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sourceMode, videoId]);

  function applyPalette(raw: { id?: string; title?: string; startMs: number; endMs: number; score?: number; confidence?: number }[]): TimelineClip[] {
    return raw.map((c, i) => ({
      id: c.id ?? `clip-${i}`,
      title: c.title ?? `片段 ${i + 1}`,
      startMs: c.startMs,
      endMs: c.endMs,
      score: c.score ?? c.confidence ?? 0,
      color: CLIP_PALETTE[i % CLIP_PALETTE.length],
      enabled: true
    }));
  }

  const loadKeywordHistory = useCallback(async () => {
    if (!usesYoutubeHighlightApi) {
      setKeywordSessions([]);
      return;
    }

    setLoadingHistory(true);
    try {
      const res = await fetch(`/api/youtube/highlights?videoId=${encodeURIComponent(videoId)}`);
      if (res.ok) {
        const body = await res.json() as { sessions?: HighlightSession[] };
        setKeywordSessions((body.sessions ?? []).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
      }
    } catch {
      // ignore history load failure
    } finally {
      setLoadingHistory(false);
    }
  }, [usesYoutubeHighlightApi, videoId]);

  const generateVideoAssetPlan = useCallback(async (opts?: { keywords?: string }) => {
    const analyzeRes = await fetch("/api/video/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assetId: videoId })
    });
    const analyzed = await analyzeRes.json() as {
      bundle?: {
        metadata?: { durationMs?: number };
      };
      error?: string;
    };
    if (!analyzeRes.ok || !analyzed.bundle) {
      throw new Error(analyzed.error ?? "视频分析失败");
    }

    if (typeof analyzed.bundle.metadata?.durationMs === "number") {
      setDurationMs(analyzed.bundle.metadata.durationMs);
    }

    const planRes = await fetch("/api/video/edit-plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bundle: analyzed.bundle,
        objective,
        targetPlatform,
        keywords: opts?.keywords
      })
    });
    const planned = await planRes.json() as {
      plan?: StoredPlanPayload;
      clipAssets?: ClipAssetPayload[];
      job?: { id: string };
      error?: string;
    };
    if (!planRes.ok || !planned.plan) {
      throw new Error(planned.error ?? "剪辑方案生成失败");
    }

    if (Array.isArray(planned.plan.clips)) {
      setClips(applyPalette(planned.plan.clips));
    }
    setLatestPlan(planned.plan);
    setStoredPlans((current) => [planned.plan!, ...current.filter((plan) => plan.id !== planned.plan!.id)]);
    setStoredClipAssets(planned.clipAssets ?? []);
  }, [objective, targetPlatform, videoId]);

  const handleGenerateHighlights = useCallback(async (opts?: { force?: boolean; keywords?: string }) => {
    setGenerating(true);
    setGenerateError(null);
    try {
      if (sourceMode === "video-asset") {
        await generateVideoAssetPlan({ keywords: opts?.keywords });
        return;
      }

      const res = await fetch("/api/youtube/highlights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoId, force: opts?.force ?? false, keywords: opts?.keywords ?? undefined })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "生成失败");
      const rawClips = body.clips ?? body.items;
      if (Array.isArray(rawClips)) {
        setClips(applyPalette(rawClips));
      }
      // Refresh history after generation
      void loadKeywordHistory();
    } catch (err) {
      setGenerateError(err instanceof Error ? err.message : "生成失败");
    } finally {
      setGenerating(false);
    }
  }, [generateVideoAssetPlan, sourceMode, videoId, loadKeywordHistory]);

  const handleSeek = useCallback((ms: number) => {
    setCurrentMs(ms);
    playerRef.current?.seekTo(ms / 1000, true);
  }, []);

  const handleSelectClip = useCallback((clip: TimelineClip) => {
    setSelectedClipId(clip.id);
    playerRef.current?.seekTo(clip.startMs / 1000, true);
  }, []);

  const toggleClip = useCallback((id: string) => {
    setClips((prev) => prev.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c)));
  }, []);

  const applyBgm = useCallback(() => {
    if (!bgmUrl.trim() || !durationMs) return;
    setBgmTrack({ url: bgmUrl.trim(), startMs: 0, endMs: durationMs });
  }, [bgmUrl, durationMs]);

  function buildCompositionPayload() {
    const enabled = clips.filter((c) => c.enabled);
    return {
      id: `${videoId}-${Date.now()}`,
      videoId,
      profileId: "",
      timelineId: "",
      clips: enabled.map((c) => ({
        sourceVideoId: videoId,
        startMs: c.startMs,
        endMs: c.endMs,
        title: c.title
      })),
      audioTracks: bgmTrack
        ? [{ kind: "bgm" as const, url: bgmTrack.url, volumeDb: -6 }]
        : [],
      renderTarget: aspectRatio === "9:16"
        ? { format: "mp4" as const, width: 1080, height: 1920, fps: 30 }
        : { format: "mp4" as const, width: 1920, height: 1080, fps: 30 },
      aspectRatio,
      exportTarget,
      createdAt: new Date().toISOString()
    };
  }

  const handleSave = useCallback(async () => {
    const enabled = clips.filter((c) => c.enabled);
    if (!enabled.length) return;
    setSaveState("saving");
    try {
      const plan = buildCompositionPayload();
      const res = await fetch("/api/youtube/highlights/compose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(plan)
      });
      if (!res.ok) throw new Error();
      setSaveState("saved");
      setTimeout(() => setSaveState("idle"), 3000);
    } catch {
      setSaveState("error");
      setTimeout(() => setSaveState("idle"), 3000);
    }
  }, [videoId, clips, bgmTrack, aspectRatio, exportTarget]);

  const handleRender = useCallback(async () => {
    const enabled = clips.filter((c) => c.enabled);
    if (!enabled.length) return;
    setRenderState("saving");
    setRenderMessage(null);
    try {
      const res = await fetch("/api/video/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: buildCompositionPayload() })
      });
      const body = await res.json() as { outputPath?: string; error?: string };
      if (!res.ok) throw new Error(body.error ?? "渲染失败");
      setRenderState("saved");
      setRenderMessage(body.outputPath ? `已输出：${body.outputPath}` : "MP4 渲染完成");
      setTimeout(() => setRenderState("idle"), 3000);
    } catch (error) {
      setRenderState("error");
      setRenderMessage(error instanceof Error ? error.message : "渲染失败");
      setTimeout(() => setRenderState("idle"), 3000);
    }
  }, [videoId, clips, bgmTrack, aspectRatio, exportTarget]);

  // Load history once on mount
  useEffect(() => {
    void loadKeywordHistory();
  }, [loadKeywordHistory]);

  // Auto-trigger keyword generation when arriving from game selection page
  const autoTriggeredRef = useRef(false);
  useEffect(() => {
    if (initialKeywords && !autoTriggeredRef.current) {
      autoTriggeredRef.current = true;
      void handleGenerateHighlights({ keywords: initialKeywords });
    }
  }, [initialKeywords, handleGenerateHighlights]);

  const enabledClips = clips.filter((c) => c.enabled);
  const totalEnabledSec = Math.round(
    enabledClips.reduce((sum, c) => sum + (c.endMs - c.startMs), 0) / 1000
  );

  const timelineH = 28 + 52 * 3;
  const generateLabel = isGenericAsset ? "生成剪辑方案" : "✦ 一键生成高光";
  const regenerateLabel = isGenericAsset ? "重新规划" : "↺ 重新生成";

  return (
    <div style={s.root}>
      {/* Header */}
      <div style={s.header}>
        <Link href="/clip" style={s.backBtn}>← 返回</Link>
        <span style={s.headerTitle}>{videoId}</span>
        <button
          style={{
            ...s.generateBtn,
            opacity: generating ? 0.55 : 1,
            cursor: generating ? "not-allowed" : "pointer"
          }}
          onClick={() => handleGenerateHighlights()}
          disabled={generating}
        >
          {generating ? "生成中…" : generateLabel}
        </button>
        <button
          style={{
            ...s.generateBtn,
            background: "rgba(120,120,140,0.18)",
            color: "#aaa",
            marginLeft: 6,
            fontSize: 11,
            opacity: generating ? 0.4 : 1,
            cursor: generating ? "not-allowed" : "pointer"
          }}
          onClick={() => handleGenerateHighlights({ force: true })}
          disabled={generating}
          title={isGenericAsset ? "重新生成剪辑方案" : "忽略缓存，强制重新生成高光"}
        >
          {regenerateLabel}
        </button>
      </div>

      {/* Workspace */}
      <div style={s.workspace}>
        {/* Player */}
        <div style={s.playerWrap}>
          {generateError && (
            <div style={s.generateError}>{generateError}</div>
          )}
          {isGenericAsset && (
            <div style={s.opsRail} aria-label="VideoOps 流程">
              {["导入", "分类", "分析", "编排", "导出"].map((step, index) => (
                <span key={step} style={{ ...s.opsStep, ...(index < 3 ? s.opsStepReady : {}) }}>
                  {step}
                </span>
              ))}
              <span style={s.opsAssetCount}>素材 {storedClipAssets.length}</span>
            </div>
          )}
          {isYoutubeSource ? (
            <div ref={containerRef} style={s.playerContainer} />
          ) : assetPreviewUrl ? (
            <VideoPreview
              src={assetPreviewUrl}
              label="视频预览"
              title={videoId}
              hint="该 URL 可直接作为媒体源播放；平台页面链接无法直接播放时会显示资产占位。"
            />
          ) : (
            <div style={s.assetPreview}>
              <span style={s.assetPreviewLabel}>
                {sourceMode === "video-asset" ? "通用视频资产" : "本地视频资产"}
              </span>
              <strong style={s.assetPreviewTitle}>{videoId}</strong>
              <p style={s.assetPreviewHint}>
                当前页面按 VideoOps 资产处理，不加载 YouTube 播放器。内容类型：
                {contentType}
                {" / 目标："}
                {objective}
                {" / 平台："}
                {targetPlatform}
              </p>
            </div>
          )}
        </div>

        {/* Right panel */}
        <div style={s.rightPanel}>
          <div style={s.tabs}>
            {(["clips", "keywords", "bgm", "export"] as Tab[]).map((t) => (
              <button
                key={t}
                style={{ ...s.tabBtn, ...(tab === t ? s.tabBtnActive : {}) }}
                onClick={() => setTab(t)}
              >
                {t === "clips" ? "片段" : t === "keywords" ? "关键词" : t === "bgm" ? "BGM" : "导出"}
              </button>
            ))}
          </div>

          <div style={s.tabBody}>
            {/* Clips tab */}
            {tab === "clips" && (
              <div style={s.clipList}>
                {clips.length === 0 ? (
                  <div style={s.emptyState}>
                    <p style={s.emptyHint}>{isGenericAsset ? "暂无剪辑候选片段" : "暂无高光片段"}</p>
                    <button style={s.primaryBtn} onClick={() => handleGenerateHighlights()} disabled={generating}>
                      {generating ? "生成中…" : isGenericAsset ? "生成剪辑方案" : "一键生成高光"}
                    </button>
                  </div>
                ) : (
                  <>
                    {clips.map((clip) => (
                      <div
                        key={clip.id}
                        style={{
                          ...s.clipRow,
                          opacity: clip.enabled ? 1 : 0.4,
                          background: clip.id === selectedClipId ? "rgba(191,90,54,0.1)" : "transparent"
                        }}
                        onClick={() => handleSelectClip(clip)}
                      >
                        <div style={{ ...s.clipColorBar, background: clip.color }} />
                        <div style={s.clipMeta}>
                          <span style={s.clipTitle}>{clip.title}</span>
                          <span style={s.clipTime}>{fmtMs(clip.startMs)} – {fmtMs(clip.endMs)}</span>
                        </div>
                        <button
                          style={s.toggleBtn}
                          onClick={(e) => { e.stopPropagation(); toggleClip(clip.id); }}
                          title={clip.enabled ? "禁用" : "启用"}
                        >
                          {clip.enabled ? "✓" : "○"}
                        </button>
                      </div>
                    ))}
                    {isGenericAsset && storedClipAssets.length > 0 && (
                      <section style={s.assetMemoryPanel} aria-label="已沉淀素材">
                        <label style={s.label}>已沉淀素材</label>
                        {storedClipAssets.slice(0, 4).map((asset) => (
                          <div key={asset.id} style={s.assetMemoryCard}>
                            <strong>{asset.title}</strong>
                            <span>{asset.role} · {fmtMs(asset.startMs ?? 0)} – {fmtMs(asset.endMs ?? 0)}</span>
                            {asset.reason ? <p>{asset.reason}</p> : null}
                          </div>
                        ))}
                      </section>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Keywords generation tab */}
            {tab === "keywords" && (
              <div style={s.tabSection}>
                <label style={s.label}>{isGenericAsset ? "剪辑关注点" : "关键词定向生成高光"}</label>
                <p style={{ ...s.hintText, marginBottom: 6 }}>
                  {isGenericAsset
                    ? "输入关注点后，系统会围绕运营目标生成候选片段和剪辑结构。"
                    : "输入关键词，AI 将专注于视频中与之相关的片段生成高光。不同关键词生成独立的高光集并保存到数据库。"}
                </p>
                <input
                  style={s.input}
                  type="text"
                  placeholder="例如：痛点、反转、实测、关键时刻"
                  value={keywordInput}
                  onChange={(e) => setKeywordInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && keywordInput.trim()) {
                      void handleGenerateHighlights({ keywords: keywordInput.trim(), force: false });
                    }
                  }}
                />
                <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                  <button
                    style={{ ...s.primaryBtn, flex: 1, opacity: (generating || !keywordInput.trim()) ? 0.45 : 1, cursor: (generating || !keywordInput.trim()) ? "not-allowed" : "pointer" }}
                    onClick={() => handleGenerateHighlights({ keywords: keywordInput.trim(), force: false })}
                    disabled={generating || !keywordInput.trim()}
                  >
                    {generating ? "生成中…" : isGenericAsset ? "生成方案" : "生成"}
                  </button>
                  {!isGenericAsset && (
                    <button
                      style={{ ...s.secondaryBtn, flex: 1, opacity: (generating || !keywordInput.trim()) ? 0.45 : 1, cursor: (generating || !keywordInput.trim()) ? "not-allowed" : "pointer" }}
                      onClick={() => handleGenerateHighlights({ keywords: keywordInput.trim(), force: true })}
                      disabled={generating || !keywordInput.trim()}
                      title="强制重新生成，忽略缓存"
                    >
                      ↺ 强制重新生成
                    </button>
                  )}
                </div>

                {!isGenericAsset && (
                  <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", marginTop: 14, paddingTop: 10 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                      <label style={s.label}>已保存的高光</label>
                      <button style={{ ...s.secondaryBtn, padding: "2px 8px", fontSize: 11 }} onClick={loadKeywordHistory} disabled={loadingHistory}>
                        {loadingHistory ? "…" : "刷新"}
                      </button>
                    </div>
                    {keywordSessions.length === 0 ? (
                      <p style={s.emptyHint}>暂无保存的高光记录，生成后自动出现</p>
                    ) : (() => {
                      const kwSessions = keywordSessions.filter((s) => s.keywords);
                      const defaultSessions = keywordSessions.filter((s) => !s.keywords);
                      // Build flat option list with encoded value: "session:<id>" or "item:<id>:<itemIndex>"
                      return (
                        <select
                          style={{ ...s.input, cursor: "pointer" }}
                          value=""
                          onChange={(e) => {
                            const val = e.target.value;
                            if (!val) return;
                            if (val.startsWith("session:")) {
                              const id = val.slice("session:".length);
                              const session = keywordSessions.find((s) => s.id === id);
                              if (session) { setClips(applyPalette(session.items)); setTab("clips"); }
                            } else if (val.startsWith("item:")) {
                              const [, id, idxStr] = val.split(":");
                              const session = keywordSessions.find((s) => s.id === id);
                              const item = session?.items[Number(idxStr)];
                              if (item) { setClips(applyPalette([item])); setTab("clips"); }
                            }
                          }}
                        >
                          <option value="" disabled>— 选择关键词加载片段 —</option>
                          {kwSessions.length > 0 && (
                            <optgroup label="关键词生成">
                              {kwSessions.map((session) => (
                                <option key={session.id} value={`session:${session.id}`}>
                                  {session.keywords} ({session.itemCount} 个片段)
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {defaultSessions.length > 0 && (
                            <optgroup label="默认生成">
                              {defaultSessions.map((session) => (
                                <option key={session.id} value={`session:${session.id}`}>
                                  默认生成 ({session.itemCount} 个片段)
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                      );
                    })()
                    }
                  </div>
                )}
              </div>
            )}

            {/* BGM tab */}
            {tab === "bgm" && (
              <div style={s.tabSection}>
                <label style={s.label}>背景音乐 URL</label>
                <input
                  style={s.input}
                  type="text"
                  placeholder="https://…/music.mp3"
                  value={bgmUrl}
                  onChange={(e) => setBgmUrl(e.target.value)}
                />
                <button
                  style={{ ...s.primaryBtn, opacity: bgmUrl.trim() ? 1 : 0.45, cursor: bgmUrl.trim() ? "pointer" : "not-allowed" }}
                  onClick={applyBgm}
                  disabled={!bgmUrl.trim()}
                >
                  应用到时间轴
                </button>
                {bgmTrack && <p style={s.hintText}>✓ BGM 已添加，全程覆盖</p>}
                {bgmTrack && (
                  <button style={{ ...s.secondaryBtn, marginTop: 4 }} onClick={() => setBgmTrack(null)}>
                    移除 BGM
                  </button>
                )}
              </div>
            )}

            {/* Export tab */}
            {tab === "export" && (
              <div style={s.tabSection}>
                <div style={s.statRow}>
                  <span style={s.statLabel}>已启用片段</span>
                  <span style={s.statVal}>{enabledClips.length} / {clips.length}</span>
                </div>
                <div style={s.statRow}>
                  <span style={s.statLabel}>预计时长</span>
                  <span style={s.statVal}>{totalEnabledSec}s</span>
                </div>

                <label style={{ ...s.label, marginTop: 12 }}>画幅比例</label>
                <div style={s.segControl}>
                  {(["16:9", "9:16", "1:1"] as const).map((r) => (
                    <button
                      key={r}
                      style={{ ...s.segBtn, ...(aspectRatio === r ? s.segBtnActive : {}) }}
                      onClick={() => setAspectRatio(r)}
                    >
                      {r}
                    </button>
                  ))}
                </div>

                <label style={{ ...s.label, marginTop: 12 }}>发布平台</label>
                <div style={s.segControl}>
                  {(["local", "youtube", "tiktok"] as const).map((t) => (
                    <button
                      key={t}
                      style={{ ...s.segBtn, ...(exportTarget === t ? s.segBtnActive : {}) }}
                      onClick={() => setExportTarget(t)}
                    >
                      {t === "local" ? "本地" : t === "youtube" ? "YouTube" : "TikTok"}
                    </button>
                  ))}
                </div>

                <button
                  style={{
                    ...s.primaryBtn,
                    marginTop: 16,
                    opacity: enabledClips.length && saveState === "idle" ? 1 : 0.5,
                    cursor: enabledClips.length && saveState === "idle" ? "pointer" : "not-allowed"
                  }}
                  onClick={handleSave}
                  disabled={!enabledClips.length || saveState !== "idle"}
                >
                  {saveState === "saving" ? "保存中…" : saveState === "saved" ? "✓ 已保存" : saveState === "error" ? "保存失败，重试" : "保存合成方案"}
                </button>
                <button
                  style={{
                    ...s.secondaryBtn,
                    marginTop: 8,
                    opacity: enabledClips.length && renderState === "idle" ? 1 : 0.5,
                    cursor: enabledClips.length && renderState === "idle" ? "pointer" : "not-allowed"
                  }}
                  onClick={handleRender}
                  disabled={!enabledClips.length || renderState === "saving"}
                >
                  {renderState === "saving" ? "渲染中…" : renderState === "saved" ? "✓ 已渲染" : renderState === "error" ? "渲染失败，重试" : "渲染 MP4"}
                </button>
                {renderMessage ? <p style={renderState === "error" ? s.errorText : s.hintText}>{renderMessage}</p> : null}
                {isGenericAsset && (
                  <div style={s.exportMemory}>
                    <span>历史方案</span>
                    <b>{storedPlans.length}</b>
                    <small>{latestPlan?.id ?? "暂无已保存计划"}</small>
                  </div>
                )}
                <p style={s.hintText}>本地可解析源可直接渲染 MP4；远程平台链接需要先上传源视频。</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Timeline */}
      <div style={{ height: timelineH, flexShrink: 0 }}>
        <EditorTimeline
          durationMs={durationMs}
          currentMs={currentMs}
          clips={clips}
          bgm={bgmTrack}
          selectedClipId={selectedClipId}
          onSeek={handleSeek}
          onSelectClip={handleSelectClip}
        />
      </div>
    </div>
  );
}

function fmtMs(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

const s: Record<string, React.CSSProperties> = {
  root: {
    display: "flex",
    flexDirection: "column",
    height: "100vh",
    background: "#0f0b09",
    color: "#f0ebe6",
    fontFamily: "inherit",
    overflow: "hidden"
  },
  header: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    height: 48,
    padding: "0 16px",
    background: "#18120f",
    borderBottom: "1px solid rgba(255,255,255,0.07)",
    flexShrink: 0
  },
  backBtn: {
    fontSize: 13,
    color: "rgba(255,255,255,0.45)",
    textDecoration: "none",
    padding: "4px 8px",
    borderRadius: 4
  },
  headerTitle: {
    flex: 1,
    fontSize: 13,
    color: "rgba(255,255,255,0.3)",
    fontFamily: "monospace",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap"
  },
  generateBtn: {
    height: 32,
    padding: "0 16px",
    fontSize: 13,
    fontWeight: 600,
    color: "#fff",
    background: "#bf5a36",
    border: "none",
    borderRadius: 6,
    fontFamily: "inherit"
  },
  opsRail: {
    display: "flex",
    gap: 8,
    marginBottom: 10,
    flexWrap: "wrap"
  },
  opsStep: {
    fontSize: 12,
    color: "rgba(255,255,255,0.48)",
    border: "1px solid rgba(255,255,255,0.12)",
    borderRadius: 999,
    padding: "5px 10px",
    background: "rgba(255,255,255,0.04)"
  },
  opsStepReady: {
    color: "#f0ebe6",
    borderColor: "rgba(191,90,54,0.5)",
    background: "rgba(191,90,54,0.14)"
  },
  opsAssetCount: {
    fontSize: 12,
    color: "#f0ebe6",
    border: "1px solid rgba(77,168,128,0.5)",
    borderRadius: 999,
    padding: "5px 10px",
    background: "rgba(77,168,128,0.14)"
  },
  workspace: {
    flex: 1,
    display: "flex",
    overflow: "hidden",
    minHeight: 0
  },
  playerWrap: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    background: "#080604",
    overflow: "hidden",
    minWidth: 0,
    position: "relative"
  },
  generateError: {
    position: "absolute",
    top: 12,
    left: "50%",
    transform: "translateX(-50%)",
    background: "rgba(180,40,40,0.9)",
    color: "#fff",
    fontSize: 13,
    padding: "6px 14px",
    borderRadius: 6,
    zIndex: 10
  },
  playerContainer: {
    width: "100%",
    maxWidth: 854,
    aspectRatio: "16/9"
  },
  assetPreview: {
    width: "min(720px, calc(100% - 48px))",
    aspectRatio: "16/9",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 28,
    border: "1px solid rgba(255,255,255,0.12)",
    borderRadius: 12,
    background: "linear-gradient(135deg, rgba(191,90,54,0.18), rgba(255,255,255,0.04))",
    textAlign: "center"
  },
  assetPreviewLabel: {
    padding: "4px 9px",
    borderRadius: 999,
    background: "rgba(191,90,54,0.16)",
    color: "#e8a07d",
    fontSize: 12,
    fontWeight: 700
  },
  assetPreviewTitle: {
    maxWidth: "100%",
    color: "rgba(255,255,255,0.82)",
    fontFamily: "monospace",
    fontSize: 15,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap"
  },
  assetPreviewHint: {
    maxWidth: 360,
    margin: 0,
    color: "rgba(255,255,255,0.42)",
    fontSize: 13,
    lineHeight: 1.55
  },
  rightPanel: {
    width: 268,
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    background: "#18120f",
    borderLeft: "1px solid rgba(255,255,255,0.07)"
  },
  tabs: {
    display: "flex",
    borderBottom: "1px solid rgba(255,255,255,0.07)",
    flexShrink: 0
  },
  tabBtn: {
    flex: 1,
    height: 38,
    borderTop: "none",
    borderRight: "none",
    borderBottom: "2px solid transparent",
    borderLeft: "none",
    background: "none",
    color: "rgba(255,255,255,0.4)",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer"
  },
  tabBtnActive: {
    color: "#bf5a36",
    borderBottom: "2px solid #bf5a36"
  },
  tabBody: {
    flex: 1,
    overflow: "auto"
  },
  clipList: {
    display: "flex",
    flexDirection: "column"
  },
  clipRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "7px 12px",
    cursor: "pointer",
    borderBottom: "1px solid rgba(255,255,255,0.04)",
    transition: "background 0.1s"
  },
  clipColorBar: {
    width: 4,
    height: 30,
    borderRadius: 2,
    flexShrink: 0
  },
  clipMeta: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    gap: 2,
    minWidth: 0
  },
  clipTitle: {
    fontSize: 12,
    fontWeight: 600,
    color: "rgba(255,255,255,0.82)",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis"
  },
  clipTime: {
    fontSize: 11,
    color: "rgba(255,255,255,0.3)",
    fontFamily: "monospace"
  },
  toggleBtn: {
    width: 22,
    height: 22,
    border: "1px solid rgba(255,255,255,0.15)",
    borderRadius: 4,
    background: "none",
    color: "rgba(255,255,255,0.45)",
    fontSize: 11,
    cursor: "pointer",
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 0
  },
  emptyState: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 12,
    padding: "32px 16px"
  },
  emptyHint: {
    margin: 0,
    fontSize: 12,
    color: "rgba(255,255,255,0.28)",
    textAlign: "center"
  },
  assetMemoryPanel: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    padding: 12,
    borderTop: "1px solid rgba(255,255,255,0.08)"
  },
  assetMemoryCard: {
    display: "flex",
    flexDirection: "column",
    gap: 3,
    padding: 9,
    borderRadius: 6,
    background: "rgba(255,255,255,0.045)",
    border: "1px solid rgba(255,255,255,0.08)",
    fontSize: 12,
    color: "rgba(255,255,255,0.56)"
  },
  exportMemory: {
    display: "grid",
    gridTemplateColumns: "1fr auto",
    gap: "3px 8px",
    padding: 10,
    borderRadius: 6,
    background: "rgba(77,168,128,0.09)",
    border: "1px solid rgba(77,168,128,0.22)",
    fontSize: 12,
    color: "rgba(255,255,255,0.58)"
  },
  errorText: {
    margin: 0,
    fontSize: 12,
    lineHeight: 1.5,
    color: "#ff9a8a"
  },
  tabSection: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    padding: 14
  },
  label: {
    fontSize: 12,
    fontWeight: 600,
    color: "rgba(255,255,255,0.5)"
  },
  input: {
    height: 34,
    padding: "0 10px",
    fontSize: 13,
    border: "1px solid rgba(255,255,255,0.1)",
    borderRadius: 5,
    background: "#0f0b09",
    color: "#f0ebe6",
    outline: "none",
    fontFamily: "inherit"
  },
  primaryBtn: {
    height: 34,
    padding: "0 14px",
    fontSize: 13,
    fontWeight: 600,
    color: "#fff",
    background: "#bf5a36",
    border: "none",
    borderRadius: 5,
    cursor: "pointer",
    fontFamily: "inherit",
    width: "100%"
  },
  secondaryBtn: {
    height: 30,
    padding: "0 14px",
    fontSize: 12,
    color: "rgba(255,255,255,0.45)",
    background: "none",
    border: "1px solid rgba(255,255,255,0.12)",
    borderRadius: 5,
    cursor: "pointer",
    fontFamily: "inherit",
    width: "100%"
  },
  hintText: {
    margin: 0,
    fontSize: 12,
    color: "rgba(255,255,255,0.38)"
  },
  statRow: {
    display: "flex",
    justifyContent: "space-between",
    padding: "5px 0",
    borderBottom: "1px solid rgba(255,255,255,0.05)"
  },
  statLabel: {
    fontSize: 12,
    color: "rgba(255,255,255,0.4)"
  },
  statVal: {
    fontSize: 13,
    fontWeight: 600,
    color: "#f0ebe6"
  },
  segControl: {
    display: "flex",
    gap: 6
  },
  segBtn: {
    flex: 1,
    height: 30,
    border: "1px solid rgba(255,255,255,0.12)",
    borderRadius: 5,
    background: "none",
    color: "rgba(255,255,255,0.45)",
    fontSize: 12,
    cursor: "pointer",
    fontFamily: "inherit"
  },
  segBtnActive: {
    background: "rgba(191,90,54,0.2)",
    borderColor: "#bf5a36",
    color: "#bf5a36"
  }
};
