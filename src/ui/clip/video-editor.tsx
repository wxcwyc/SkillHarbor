"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditorTimeline, type BgmTrack, type TimelineClip } from "./editor-timeline";
import { OutputPreviewStrip, type OutputPreviewItem } from "./output-preview-strip";
import { SourceSliceTimeline } from "./source-slice-timeline";
import { VideoPreview } from "./video-preview";
import { AnalysisConfirmationPanel } from "./analysis-confirmation-panel";
import { SourceContextPanel } from "./source-context-panel";
import {
  VideoSlicePanel,
  type MaterializedSlicePreview,
  type VideoSlicePanelValue,
} from "./video-slice-panel";
import { VideoPortraitPanel, type VideoPortraitPanelValue } from "./video-portrait-panel";
import { BriefPanel, type BriefPanelValue } from "./brief-panel";
import { VideoAnalysisProgress, type VideoAnalysisState } from "./video-analysis-progress";
import { VideoClipBin } from "./video-clip-bin";
import { VideoEditorInspector } from "./video-editor-inspector";
import { VideoEditorOutputPanel } from "./video-editor-output-panel";
import { VideoEditorToolbar } from "./video-editor-toolbar";
import { VideoPublicationPanel } from "./video-publication-panel";
import { activatePreparedVideo, prepareStandbyVideo } from "./composition-video-buffer";
import { decideCompositionVoiceoverSync } from "./composition-voiceover-sync";
import { enqueueOutputSave } from "./output-plan-save-queue";
import { voiceoverPollDelay } from "./voiceover-polling";
import type { VideoOpsStage } from "./video-ops-process-panel";
import type { VideoAnalysisBundle } from "../../video/types";
import type { OutputLanguage, OutputPlan, OutputPlanVersion, OutputTimelineV1 } from "../../video/output-plan/types";
import {
  buildCompositionSegments,
  compositionPositionToSource,
  materializedLocalTime,
  sourcePositionToComposition,
  type OutputCompositionSegment,
} from "../../video/output-plan/composition";
import { narrationCaptions } from "../../video/output-plan/captions";
import { platformLabel } from "../../video/brief/presentation";
import type { RenderJob } from "../../video/render/types";
import {
  addSubtitle,
  addNarration,
  deleteClip as deleteOutputClip,
  deleteNarration,
  deleteSubtitle,
  reorderClip,
  splitClip,
  toggleClipEnabled,
  trimClip,
  updateAudio,
  updateNarration,
  updateSubtitle,
  updateVoiceoverMode,
} from "./output-plan-editor-state";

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
  setVolume?(volume: number): void;
  destroy(): void;
};

const CLIP_PALETTE = [
  "#bf5a36", "#e0793c", "#d4a843", "#6fa84e",
  "#3d9ec9", "#7b5ea7", "#c9516d", "#4da880"
];

type Tab = "clips" | "keywords" | "bgm" | "export";
type SaveState = "idle" | "saving" | "saved" | "error";
type RenderProgressValue = Pick<RenderJob, "stage" | "progress">;

function renderProgressLabel(stage: RenderJob["stage"]) {
  switch (stage) {
    case "queued":
      return "等待渲染任务";
    case "preparing":
      return "正在准备素材与配音";
    case "ffmpeg":
      return "正在合成视频、字幕与音频";
    case "inspect":
      return "正在检查最终成片";
    case "completed":
      return "最终成片已生成";
    case "failed":
      return "最终成片生成失败";
    case "cancelled":
      return "最终成片生成已取消";
  }
}

type EditorSourceMode = "youtube" | "local" | "video-asset";
type AssetPlaybackKind = "iframe" | "direct" | "local";
type AssetPreviewState = {
  url: string;
  playbackKind: AssetPlaybackKind;
};
type MaterializedSegmentPreviewMetadata = {
  id: string;
  sourceAssetId: string;
  sourceStartMs: number;
  sourceEndMs: number;
  durationMs: number;
  playbackUrl: string;
  thumbnailUrl: string;
};
type VideoAssetPayload = {
  id: string;
  inputType?: "url" | "upload";
  source?: string;
  originalUrl?: string;
  storagePath?: string;
  platformMetadata?: {
    playbackUrl?: string;
    playbackKind?: AssetPlaybackKind;
    localVideoId?: string;
    [key: string]: unknown;
  };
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
  status?: "ready" | "needs_review";
  needsReviewReason?: "no_timed_candidates";
  clips?: Array<{ id?: string; title?: string; startMs: number; endMs: number }>;
  createdAt?: string;
};
type RenderArtifactValue = {
  kind: "video" | "subtitle" | "voiceover" | "delivery";
  downloadUrl: string;
  sizeBytes: number;
  durationMs: number;
  width: number;
  height: number;
  outputPlanRevision: number;
};
type CampaignOutputPayload = {
  id: string;
  angle: string;
  hypothesis: string;
  targetPlatform: string;
  durationTargetMs: number;
  timeline: Array<{
    candidateId: string;
    sourceAssetId?: string;
    materializedSegmentId?: string;
    startMs: number;
    endMs: number;
    title: string;
    role: string;
  }>;
  hook: string;
  storyline: string[];
  caption: string;
  cta: string;
  riskNotes: string[];
  diversityNotes: string[];
};
type CampaignPayload = {
  id: string;
  status: "ready" | "needs_review" | "stale";
  needsReviewReason?: string;
  outputs: CampaignOutputPayload[];
  createdAt?: string;
};

type Props = {
  videoId: string;
  initialKeywords?: string;
  initialGame?: string;
  initialObjective?: string;
  initialTargetPlatform?: string;
  initialJobId?: string;
  initialAnalysisId?: string;
  workflowStage?: VideoOpsStage;
  onAnalysisComplete?: (assetId: string, analysisId: string) => void;
  onWorkflowStateChange?: (assetId: string, state: VideoEditorWorkflowState) => void;
  onWorkflowStageRequest?: (stage: VideoOpsStage) => void;
};

export type VideoEditorWorkflowState = {
  analysisReady: boolean;
  entityConfirmed: boolean;
  portraitConfirmed: boolean;
  slicesReady: boolean;
  briefConfirmed: boolean;
  campaignReady: boolean;
  bundle: VideoAnalysisBundle | null;
  portrait: VideoPortraitPanelValue | null;
  entityLabel: string;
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

function getAnalysisDepth(analysisPolicyVersion?: string): "standard" | "deep" | undefined {
  if (analysisPolicyVersion === "videoops.analysis.deep.v1") return "deep";
  if (analysisPolicyVersion === "videoops.analysis.standard.v1") return "standard";
  return undefined;
}

export function VideoEditor({
  videoId,
  initialKeywords,
  initialGame: initialContentType,
  initialObjective,
  initialTargetPlatform,
  initialJobId,
  initialAnalysisId,
  workflowStage,
  onAnalysisComplete,
  onWorkflowStateChange,
  onWorkflowStageRequest,
}: Props) {
  const sourceMode = getEditorSourceMode(videoId);
  const isYoutubeSource = sourceMode === "youtube";
  const usesYoutubeHighlightApi = sourceMode !== "video-asset";
  const isGenericAsset = sourceMode === "video-asset";
  const usesStagedWorkflow = isGenericAsset && Boolean(workflowStage);

  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const standbyVideoRef = useRef<HTMLVideoElement | null>(null);
  const activeVideoSlotRef = useRef<0 | 1>(0);
  const playerRef = useRef<YTPlayer | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const clipStopRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const outputSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const voiceoverPollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const voiceoverPollBusyRef = useRef(false);
  const voiceoverPollRunRef = useRef(0);
  const outputLoadRunRef = useRef(0);
  const languageSwitchRunRef = useRef(0);
  const outputSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const outputSaveBusyRef = useRef(false);
  const outputPlanRef = useRef<OutputPlan | null>(null);
  const outputSaveSequenceRef = useRef(0);
  const outputLocalEditTokenRef = useRef(0);
  const undoRef = useRef<OutputTimelineV1[]>([]);
  const redoRef = useRef<OutputTimelineV1[]>([]);
  const analysisProgressStopRef = useRef<(() => void) | null>(null);
  const analysisRunRef = useRef(0);
  const sourceSliceSaveSequenceRef = useRef<Record<string, number>>({});
  const compositionPlaybackRef = useRef<{
    segments: OutputCompositionSegment[];
    index: number;
    awaitingSourceMs?: number;
  } | null>(null);
  const compositionCurrentMsRef = useRef(0);
  const materializedSeekSourceMsRef = useRef(0);
  const compositionVoiceoverRefs = useRef(new Map<string, HTMLAudioElement>());
  const compositionSwitchingVideoRef = useRef(false);
  const renderArtifactsByPlanRef = useRef<Record<string, RenderArtifactValue[]>>({});

  const [clips, setClips] = useState<TimelineClip[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [durationMs, setDurationMs] = useState(0);
  const [currentMs, setCurrentMs] = useState(0);
  const [contentType] = useState(initialContentType ?? "auto");
  const [objective] = useState(initialObjective ?? "growth");
  const [targetPlatform] = useState(initialTargetPlatform ?? "douyin");
  const [assetPreview, setAssetPreview] = useState<AssetPreviewState | null>(null);
  const [selectedMaterializedPreview, setSelectedMaterializedPreview] = useState<MaterializedSlicePreview | null>(null);
  const [materializedSlicePreviews, setMaterializedSlicePreviews] = useState<Record<string, MaterializedSlicePreview>>({});
  const [assetInputType, setAssetInputType] = useState<"url" | "upload" | null>(null);
  const [storedClipAssets, setStoredClipAssets] = useState<ClipAssetPayload[]>([]);
  const [storedPlans, setStoredPlans] = useState<StoredPlanPayload[]>([]);
  const [latestPlan, setLatestPlan] = useState<StoredPlanPayload | null>(null);
  const [activeJobId, setActiveJobId] = useState(initialJobId);
  const [activeAnalysisId, setActiveAnalysisId] = useState(initialAnalysisId);
  const [analysisBundle, setAnalysisBundle] = useState<VideoAnalysisBundle | null>(null);
  const [analysisState, setAnalysisState] = useState<VideoAnalysisState>(initialAnalysisId ? "running" : "idle");
  const [analysisStartedAt, setAnalysisStartedAt] = useState<number | null>(null);
  const [entityConfirmed, setEntityConfirmed] = useState(false);
  const [confirmedEntityLabel, setConfirmedEntityLabel] = useState("");
  const [activePortrait, setActivePortrait] = useState<VideoPortraitPanelValue | null>(null);
  const [sourceSlices, setSourceSlices] = useState<VideoSlicePanelValue[]>([]);
  const [sliceRestoreState, setSliceRestoreState] = useState({
    loading: false,
    error: null as string | null,
  });
  const [slicesReady, setSlicesReady] = useState(false);
  const [activeBrief, setActiveBrief] = useState<BriefPanelValue | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignPayload[]>([]);
  const [activeCampaign, setActiveCampaign] = useState<CampaignPayload | null>(null);
  const [selectedOutputId, setSelectedOutputId] = useState<string | null>(null);
  const [activeOutputPlan, setActiveOutputPlan] = useState<OutputPlan | null>(null);
  const [extraOutputPlans, setExtraOutputPlans] = useState<OutputPlan[]>([]);
  const [deletedOutputIds, setDeletedOutputIds] = useState<string[]>([]);
  const [outputVersions, setOutputVersions] = useState<OutputPlanVersion[]>([]);
  const [outputSaveState, setOutputSaveState] = useState<SaveState>("idle");
  const [narrationRewriteBusy, setNarrationRewriteBusy] = useState(false);
  const [languageSwitchBusy, setLanguageSwitchBusy] = useState(false);
  const [publicationGenerationBusy, setPublicationGenerationBusy] = useState(false);
  const [subtitleText, setSubtitleText] = useState("");
  const [narrationText, setNarrationText] = useState("");
  const [subtitleStyle, setSubtitleStyle] = useState<"clean" | "emphasis" | "minimal">("clean");
  const [bgmVolume, setBgmVolume] = useState(0.3);
  const [bgmFadeInMs, setBgmFadeInMs] = useState(500);
  const [bgmFadeOutMs, setBgmFadeOutMs] = useState(800);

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
  const [renderProgress, setRenderProgress] = useState<RenderProgressValue | null>(null);
  const [renderArtifacts, setRenderArtifacts] = useState<RenderArtifactValue[]>([]);
  const [renderArtifactsByPlan, setRenderArtifactsByPlan] = useState<Record<string, RenderArtifactValue[]>>({});
  const [aspectRatio, setAspectRatio] = useState<"16:9" | "9:16" | "1:1">("16:9");
  const [subtitleMode, setSubtitleMode] = useState<"burn_in" | "sidecar">("burn_in");
  const [exportTarget, setExportTarget] = useState<"local" | "youtube" | "tiktok">("local");
  const [compositionCurrentMs, setCompositionCurrentMs] = useState(0);
  const [compositionPlaying, setCompositionPlaying] = useState(false);
  const [activeVideoSlot, setActiveVideoSlot] = useState<0 | 1>(0);
  const [pendingOutputPreviewId, setPendingOutputPreviewId] = useState<string | null>(null);
  const [materializedSegmentMetadata, setMaterializedSegmentMetadata] = useState<Record<string, MaterializedSegmentPreviewMetadata>>({});
  const [materializedCompositionIndex, setMaterializedCompositionIndex] = useState<number | null>(null);
  const [materializedSeekVersion, setMaterializedSeekVersion] = useState(0);
  const compositionSegments = useMemo(
    () => buildCompositionSegments(activeOutputPlan?.timeline.clips ?? []),
    [activeOutputPlan?.timeline.clips],
  );
  const compositionDurationMs = compositionSegments.at(-1)?.outputEndMs ?? 0;
  const materializedCompositionSegment = materializedCompositionIndex === null
    ? null
    : compositionSegments[materializedCompositionIndex] ?? null;
  const materializedCompositionMetadata = materializedCompositionSegment?.materializedSegmentId
    ? materializedSegmentMetadata[materializedCompositionSegment.materializedSegmentId] ?? null
    : null;

  useEffect(() => {
    const segmentIds = [...new Set(compositionSegments.flatMap((segment) => (
      segment.materializedSegmentId ? [segment.materializedSegmentId] : []
    )))];
    if (!segmentIds.length) {
      setMaterializedSegmentMetadata({});
      return;
    }

    let cancelled = false;
    void Promise.all(segmentIds.map(async (segmentId) => {
      try {
        const response = await fetch(`/api/video/materialized-segments/${encodeURIComponent(segmentId)}/metadata`);
        if (!response.ok) return null;
        const body = await response.json() as { segment?: MaterializedSegmentPreviewMetadata };
        return body.segment?.id === segmentId ? body.segment : null;
      } catch {
        return null;
      }
    })).then((segments) => {
      if (cancelled) return;
      setMaterializedSegmentMetadata(Object.fromEntries(
        segments.flatMap((segment) => segment ? [[segment.id, segment]] : []),
      ));
      if (segments.some((segment) => !segment)) {
        setGenerateError("部分在线片段不可预览，请重新下载后重试。");
      }
    });

    return () => { cancelled = true; };
  }, [activeOutputPlan?.id, compositionSegments]);

  useEffect(() => {
    if (!selectedMaterializedPreview) return;
    activeVideoSlotRef.current = 0;
    setActiveVideoSlot(0);
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = 0;
    video.muted = false;
    void video.play().catch(() => {});
  }, [selectedMaterializedPreview]);

  useEffect(() => {
    if (workflowStage !== "slices") setSelectedMaterializedPreview(null);
  }, [workflowStage]);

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

  useEffect(() => {
    return () => {
      if (clipStopRef.current) {
        clearInterval(clipStopRef.current);
      }
      voiceoverPollRunRef.current += 1;
      voiceoverPollBusyRef.current = false;
      if (voiceoverPollTimerRef.current) {
        clearInterval(voiceoverPollTimerRef.current);
        voiceoverPollTimerRef.current = null;
      }
      if (outputSaveTimerRef.current) {
        clearTimeout(outputSaveTimerRef.current);
      }
      analysisRunRef.current += 1;
      analysisProgressStopRef.current?.();
    };
  }, []);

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
      setAssetPreview(null);
      setAssetInputType(null);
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
          if (!cancelled) setAssetInputType(null);
          return;
        }
        const payload = (await response.json()) as { asset?: VideoAssetPayload };
        const playback =
          typeof payload.asset?.platformMetadata?.playbackUrl === "string"
            ? {
                url: payload.asset.platformMetadata.playbackUrl,
                playbackKind: payload.asset.platformMetadata.playbackKind ?? "direct",
              }
            : typeof payload.asset?.platformMetadata?.localVideoId === "string"
              ? {
                  url: `/api/video/local-media?videoId=${encodeURIComponent(payload.asset.platformMetadata.localVideoId)}`,
                  playbackKind: "local" as const,
                }
            : payload.asset?.source === "direct"
              ? payload.asset.originalUrl
                ? {
                    url: payload.asset.originalUrl,
                    playbackKind: "direct" as const,
                  }
                : null
              : null;
        if (!cancelled) {
          setAssetPreview(playback);
          setAssetInputType(payload.asset?.inputType ?? null);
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
          setAssetPreview(null);
          setAssetInputType(null);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sourceMode, videoId]);

  useEffect(() => {
    if (assetInputType === null) return;
    setSlicesReady(
      assetInputType === "upload" && sourceSlices.some((slice) => slice.enabled !== false),
    );
  }, [assetInputType, sourceSlices]);

  useEffect(() => {
    if (!isGenericAsset || !activeAnalysisId) {
      if (!activeAnalysisId) {
        setAnalysisBundle(null);
        setAnalysisState("idle");
      }
      return;
    }

    let cancelled = false;
    void fetch(`/api/video/analyses/${encodeURIComponent(activeAnalysisId)}`)
      .then(async (response) => response.ok ? response.json() : Promise.reject(new Error("分析结果加载失败")))
      .then((body: { bundle?: VideoAnalysisBundle }) => {
        if (cancelled || !body.bundle) return;
        setAnalysisBundle(body.bundle);
        if (typeof body.bundle.metadata?.durationMs === "number") {
          setDurationMs(body.bundle.metadata.durationMs);
        }
        setAnalysisState("done");
      })
      .catch(() => {
        if (!cancelled) setAnalysisState("error");
      });
    return () => { cancelled = true; };
  }, [activeAnalysisId, isGenericAsset]);

  useEffect(() => {
    if (!usesStagedWorkflow || !activeJobId || !activeAnalysisId) return;

    let cancelled = false;
    void (async () => {
      try {
        const confirmationResponse = await fetch(
          `/api/video/analyses/${encodeURIComponent(activeAnalysisId)}/confirmation`,
        );
        if (!confirmationResponse.ok) return;
        const confirmationBody = await confirmationResponse.json() as {
          confirmation?: { entity?: { label?: string } } | null;
        };
        if (cancelled || !confirmationBody.confirmation) return;
        setEntityConfirmed(true);
        setConfirmedEntityLabel(confirmationBody.confirmation.entity?.label ?? "");

        const portraitsResponse = await fetch(`/api/video/portraits?jobId=${encodeURIComponent(activeJobId)}`);
        if (!portraitsResponse.ok) return;
        const portraitsBody = await portraitsResponse.json() as {
          portraits?: Array<VideoPortraitPanelValue & { analysisBundleIds?: string[] }>;
        };
        if (cancelled) return;
        const portrait = portraitsBody.portraits?.find((item) =>
          item.status !== "stale" && (!item.analysisBundleIds || item.analysisBundleIds.includes(activeAnalysisId))
        ) ?? null;
        if (portrait?.status === "confirmed") {
          setSliceRestoreState({ loading: true, error: null });
        }
        setActivePortrait(portrait);
        if (!portrait || portrait.status !== "confirmed") return;

        try {
          const slicesResponse = await fetch(
            `/api/video/slices?jobId=${encodeURIComponent(activeJobId)}&portraitId=${encodeURIComponent(portrait.id)}`,
          );
          if (!slicesResponse.ok) throw new Error("内容切片加载失败");
          const slicesBody = await slicesResponse.json() as { slices?: VideoSlicePanelValue[] };
          if (!cancelled) {
            const restoredSlices = slicesBody.slices ?? [];
            setSourceSlices(restoredSlices);
            setSlicesReady(false);
            setSliceRestoreState({ loading: false, error: null });
          }
        } catch {
          if (!cancelled) {
            setSourceSlices([]);
            setSlicesReady(false);
            setSliceRestoreState({ loading: false, error: "内容切片加载失败，请稍后重试。" });
          }
        }

        const briefsResponse = await fetch(`/api/video/briefs?jobId=${encodeURIComponent(activeJobId)}`);
        if (!briefsResponse.ok) return;
        const briefsBody = await briefsResponse.json() as { briefs?: BriefPanelValue[] };
        if (cancelled) return;
        setActiveBrief(
          briefsBody.briefs?.find((item) => item.status !== "stale" && item.videoPortraitId === portrait.id) ?? null,
        );
      } catch {
        // Individual workflow panels surface load errors when the user opens them.
      }
    })();

    return () => { cancelled = true; };
  }, [activeAnalysisId, activeJobId, usesStagedWorkflow]);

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

  const analyzeVideoAsset = useCallback(async (force = false, researchMode: "auto" | "off" = "auto", depth?: "standard" | "deep") => {
    analysisProgressStopRef.current?.();
    const runId = ++analysisRunRef.current;
    setAnalysisState("running");
    setAnalysisStartedAt(Date.now());
    setAnalysisBundle(null);
    let stopped = false;
    let polling = false;
    let progressTimer: number | undefined;
    const requestController = new AbortController();
    const stopProgress = () => {
      if (stopped) return;
      stopped = true;
      requestController.abort();
      if (progressTimer !== undefined) window.clearInterval(progressTimer);
    };
    analysisProgressStopRef.current = stopProgress;
    const pollProgress = async () => {
      if (stopped || polling || !activeJobId) return;
      polling = true;
      try {
        const query = new URLSearchParams({ jobId: activeJobId, assetId: videoId });
        const response = await fetch(`/api/video/analyses/progress?${query}`, {
          cache: "no-store",
          signal: requestController.signal,
        });
        if (!response.ok || stopped) return;
        const progress = await response.json() as { bundle?: VideoAnalysisBundle | null };
        if (!stopped && progress.bundle) {
          setAnalysisBundle(progress.bundle);
        }
      } catch {
        // The primary analysis request remains authoritative when progress polling is unavailable.
      } finally {
        polling = false;
      }
    };
    void pollProgress();
    progressTimer = window.setInterval(() => void pollProgress(), 800);
    try {
      const analyzeRes = await fetch("/api/video/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: requestController.signal,
        body: JSON.stringify({ assetId: videoId, jobId: activeJobId, researchMode, requireLlm: true, ...(depth ? { depth } : {}), ...(force ? { force: true } : {}) })
      });
      const analyzed = await analyzeRes.json() as {
        bundle?: VideoAnalysisBundle;
        job?: { id?: string };
        error?: string;
      };
      if (stopped || runId !== analysisRunRef.current) return;
      if (!analyzeRes.ok || !analyzed.bundle) {
        throw new Error(analyzed.error ?? "视频分析失败");
      }

      if (typeof analyzed.bundle.metadata?.durationMs === "number") {
        setDurationMs(analyzed.bundle.metadata.durationMs);
      }
      setAnalysisBundle(analyzed.bundle);
      setAnalysisState("done");
      if (analyzed.bundle.id) {
        setActiveAnalysisId(analyzed.bundle.id);
        onAnalysisComplete?.(videoId, analyzed.bundle.id);
      }
      if (analyzed.job?.id) setActiveJobId(analyzed.job.id);
      setEntityConfirmed(false);
      setActivePortrait(null);
      setSlicesReady(false);
      setActiveBrief(null);
      setActiveCampaign(null);
      setSelectedOutputId(null);
    } catch (error) {
      if (stopped || runId !== analysisRunRef.current || (error instanceof DOMException && error.name === "AbortError")) return;
      setAnalysisState("error");
      throw error;
    } finally {
      stopProgress();
      if (analysisProgressStopRef.current === stopProgress) analysisProgressStopRef.current = null;
    }
  }, [activeJobId, onAnalysisComplete, videoId]);

  const applyCampaignOutput = useCallback((output: CampaignOutputPayload | undefined) => {
    if (!output) {
      setClips([]);
      setSelectedOutputId(null);
      return;
    }
    setSelectedOutputId(output.id);
    setClips(applyPalette(output.timeline.map((clip) => ({
      id: clip.candidateId,
      title: clip.title,
      startMs: clip.startMs,
      endMs: clip.endMs,
    }))));
  }, []);

  const stopVoiceoverPolling = useCallback(() => {
    voiceoverPollRunRef.current += 1;
    voiceoverPollBusyRef.current = false;
    if (voiceoverPollTimerRef.current) {
      clearTimeout(voiceoverPollTimerRef.current);
      voiceoverPollTimerRef.current = null;
    }
  }, []);

  const syncOutputPlanState = useCallback((plan: OutputPlan) => {
    outputPlanRef.current = plan;
    setActiveOutputPlan(plan);
    setSelectedOutputId(plan.id);
    setSelectedClipId((current) => (
      current && plan.timeline.clips.some((clip) => clip.id === current)
        ? current
        : plan.timeline.clips.find((clip) => clip.enabled)?.id ?? plan.timeline.clips[0]?.id ?? null
    ));
    setClips(applyPalette(plan.timeline.clips.map((clip) => ({
      id: clip.id,
      title: clip.title,
      startMs: clip.startMs,
      endMs: clip.endMs,
    }))).map((clip) => ({
      ...clip,
      enabled: plan.timeline.clips.find((item) => item.id === clip.id)?.enabled ?? true,
    })));
    const bgm = plan.timeline.audio.bgm;
    setBgmTrack(bgm ? { url: bgm.url, startMs: bgm.startMs, endMs: bgm.endMs } : null);
    setBgmUrl(bgm?.url ?? "");
    setBgmVolume(bgm?.volume ?? 0.3);
    setBgmFadeInMs(bgm?.fadeInMs ?? 500);
    setBgmFadeOutMs(bgm?.fadeOutMs ?? 800);
    setAspectRatio(plan.delivery.aspectRatio);
    setSubtitleMode(plan.delivery.subtitleMode);
  }, []);

  const rememberRenderArtifacts = useCallback((outputPlanId: string, artifacts: RenderArtifactValue[]) => {
    const next = { ...renderArtifactsByPlanRef.current, [outputPlanId]: artifacts };
    renderArtifactsByPlanRef.current = next;
    setRenderArtifactsByPlan(next);
    if (outputPlanRef.current?.id === outputPlanId) setRenderArtifacts(artifacts);
  }, []);

  const forgetRenderArtifacts = useCallback((outputPlanId: string) => {
    const next = { ...renderArtifactsByPlanRef.current };
    delete next[outputPlanId];
    renderArtifactsByPlanRef.current = next;
    setRenderArtifactsByPlan(next);
    if (outputPlanRef.current?.id === outputPlanId) setRenderArtifacts([]);
  }, []);

  const rebaseLocalOutputPlan = useCallback((serverPlan: OutputPlan, localPlan: OutputPlan) => {
    const rebased: OutputPlan = {
      ...serverPlan,
      angle: localPlan.angle,
      hypothesis: localPlan.hypothesis,
      targetPlatform: localPlan.targetPlatform,
      hook: localPlan.hook,
      storyline: structuredClone(localPlan.storyline),
      caption: localPlan.caption,
      cta: localPlan.cta,
      riskNotes: structuredClone(localPlan.riskNotes),
      diversityNotes: structuredClone(localPlan.diversityNotes),
      timeline: structuredClone(localPlan.timeline),
      delivery: structuredClone(localPlan.delivery),
    };
    syncOutputPlanState(rebased);
    return rebased;
  }, [syncOutputPlanState]);

  const requestVoiceoverGeneration = useCallback(async (planId: string, expectedRevision: number, narrationIds?: string[]) => {
    const editToken = outputLocalEditTokenRef.current;
    const response = await fetch(`/api/video/output-plans/${encodeURIComponent(planId)}/voiceover`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        expectedRevision,
        ...(narrationIds?.length ? { narrationIds } : {}),
      }),
    });
    const body = await response.json() as { outputPlan?: OutputPlan; error?: string };
    if (!response.ok || !body.outputPlan) throw new Error(body.error ?? "AI 配音排队失败");
    if (
      outputPlanRef.current?.id === body.outputPlan.id &&
      outputLocalEditTokenRef.current === editToken
    ) {
      syncOutputPlanState(body.outputPlan);
    }
    return body.outputPlan;
  }, [syncOutputPlanState]);

  const persistOutputPlan = useCallback(async (snapshot: OutputPlan, sequence: number, editToken: number) => {
    outputSaveBusyRef.current = true;
    setOutputSaveState("saving");
    try {
      const response = await fetch(`/api/video/output-plans/${encodeURIComponent(snapshot.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: snapshot.revision,
          angle: snapshot.angle,
          hypothesis: snapshot.hypothesis,
          targetPlatform: snapshot.targetPlatform,
          hook: snapshot.hook,
          storyline: snapshot.storyline,
          caption: snapshot.caption,
          cta: snapshot.cta,
          timeline: snapshot.timeline,
          delivery: snapshot.delivery,
        }),
      });
      const body = await response.json() as { outputPlan?: OutputPlan; error?: string };
      if (!response.ok || !body.outputPlan) throw new Error(body.error ?? "输出方案保存失败");
      const latest = outputPlanRef.current;
      if (latest?.id === snapshot.id) {
        const hasNewerLocalEdits = outputLocalEditTokenRef.current !== editToken;
        const syncedPlan = hasNewerLocalEdits
          ? rebaseLocalOutputPlan(body.outputPlan, latest)
          : (syncOutputPlanState(body.outputPlan), body.outputPlan);
        if (!hasNewerLocalEdits) {
          const queuedNarrationIds = syncedPlan.timeline.narration
            .filter((item) => item.voiceover?.status === "queued")
            .map((item) => item.id);
          if (queuedNarrationIds.length) {
            void requestVoiceoverGeneration(syncedPlan.id, syncedPlan.revision, queuedNarrationIds).catch((error) => {
              setGenerateError(error instanceof Error ? error.message : "AI 配音排队失败");
            });
          }
        }
      }
      if (sequence === outputSaveSequenceRef.current) {
        setOutputSaveState("saved");
        setTimeout(() => setOutputSaveState("idle"), 1200);
      }
    } catch (error) {
      setOutputSaveState("error");
      setGenerateError(error instanceof Error ? error.message : "输出方案保存失败");
      throw error;
    } finally {
      outputSaveBusyRef.current = false;
    }
  }, [rebaseLocalOutputPlan, requestVoiceoverGeneration, syncOutputPlanState]);

  const queueOutputSave = useCallback((plan: OutputPlan) => {
    const sequence = ++outputSaveSequenceRef.current;
    const editToken = outputLocalEditTokenRef.current;
    if (outputSaveTimerRef.current) clearTimeout(outputSaveTimerRef.current);
    outputSaveTimerRef.current = setTimeout(() => {
      outputSaveTimerRef.current = null;
      const queuedSave = enqueueOutputSave(outputSaveQueueRef.current, async () => {
        const latest = outputPlanRef.current;
        if (latest?.id === plan.id) await persistOutputPlan(latest, sequence, editToken);
      });
      outputSaveQueueRef.current = queuedSave;
      void queuedSave.catch(() => undefined);
    }, 600);
  }, [persistOutputPlan]);

  const applyOutputTimeline = useCallback((timeline: OutputTimelineV1, recordHistory = true) => {
    const current = outputPlanRef.current;
    if (!current) return;
    outputLocalEditTokenRef.current += 1;
    if (clipStopRef.current) {
      clearInterval(clipStopRef.current);
      clipStopRef.current = null;
    }
    compositionPlaybackRef.current = null;
    setCompositionPlaying(false);
    if (recordHistory) {
      undoRef.current.push(structuredClone(current.timeline));
      if (undoRef.current.length > 50) undoRef.current.shift();
      redoRef.current = [];
    }
    const next = { ...current, timeline: structuredClone(timeline) };
    forgetRenderArtifacts(current.id);
    setRenderMessage(null);
    setRenderState("idle");
    syncOutputPlanState(next);
    queueOutputSave(next);
  }, [forgetRenderArtifacts, queueOutputSave, syncOutputPlanState]);

  const applyOutputDelivery = useCallback((delivery: OutputPlan["delivery"]) => {
    const current = outputPlanRef.current;
    if (!current) return;
    if (
      current.delivery.aspectRatio !== delivery.aspectRatio ||
      current.delivery.subtitleMode !== delivery.subtitleMode
    ) {
      forgetRenderArtifacts(current.id);
      setRenderMessage(null);
      setRenderState("idle");
    }
    outputLocalEditTokenRef.current += 1;
    const next = { ...current, delivery: structuredClone(delivery) };
    syncOutputPlanState(next);
    queueOutputSave(next);
  }, [forgetRenderArtifacts, queueOutputSave, syncOutputPlanState]);

  const invalidateFinalRender = useCallback(() => {
    const outputPlanId = outputPlanRef.current?.id;
    if (outputPlanId) forgetRenderArtifacts(outputPlanId);
    setRenderMessage(null);
    setRenderProgress(null);
    setRenderState("idle");
  }, [forgetRenderArtifacts]);

  const resetOutputWorkspace = useCallback(() => {
    outputLoadRunRef.current += 1;
    stopVoiceoverPolling();
    if (outputSaveTimerRef.current) {
      clearTimeout(outputSaveTimerRef.current);
      outputSaveTimerRef.current = null;
    }
    outputSaveSequenceRef.current += 1;
    outputLocalEditTokenRef.current += 1;
    outputPlanRef.current = null;
    undoRef.current = [];
    redoRef.current = [];
    setActiveOutputPlan(null);
    setSelectedOutputId(null);
    setSelectedClipId(null);
    setClips([]);
    setOutputVersions([]);
    setOutputSaveState("idle");
    setRenderState("idle");
    setRenderMessage(null);
    setRenderProgress(null);
    setRenderArtifacts([]);
    setBgmTrack(null);
    setBgmUrl("");
    setBgmVolume(0.3);
    setBgmFadeInMs(500);
    setBgmFadeOutMs(800);
    setSubtitleText("");
    setNarrationText("");
    setAspectRatio("16:9");
    setSubtitleMode("burn_in");
    setCompositionCurrentMs(0);
    setCompositionPlaying(false);
    setMaterializedCompositionIndex(null);
    setMaterializedSegmentMetadata({});
    compositionPlaybackRef.current = null;
  }, [stopVoiceoverPolling]);

  const hydrateOutputPlan = useCallback((plan: OutputPlan, preserveVersions = false) => {
    stopVoiceoverPolling();
    if (outputSaveTimerRef.current) {
      clearTimeout(outputSaveTimerRef.current);
      outputSaveTimerRef.current = null;
    }
    outputSaveSequenceRef.current += 1;
    outputLocalEditTokenRef.current += 1;
    undoRef.current = [];
    redoRef.current = [];
    syncOutputPlanState(plan);
    setSubtitleText("");
    setNarrationText("");
    setCompositionCurrentMs(0);
    setCompositionPlaying(false);
    setMaterializedCompositionIndex(null);
    compositionPlaybackRef.current = null;
    setOutputSaveState("idle");
    setRenderState("idle");
    setRenderMessage(null);
    setRenderArtifacts(renderArtifactsByPlanRef.current[plan.id] ?? []);
    if (!preserveVersions) setOutputVersions([]);
  }, [stopVoiceoverPolling, syncOutputPlanState]);

  const resetCampaignOutputState = useCallback(() => {
    resetOutputWorkspace();
    renderArtifactsByPlanRef.current = {};
    setRenderArtifactsByPlan({});
    setExtraOutputPlans([]);
    setDeletedOutputIds([]);
  }, [resetOutputWorkspace]);

  const loadOutputPlan = useCallback(async (output: CampaignOutputPayload | undefined) => {
    resetOutputWorkspace();
    const runId = ++outputLoadRunRef.current;
    applyCampaignOutput(output);
    if (!output) return;
    try {
      const response = await fetch(`/api/video/output-plans/${encodeURIComponent(output.id)}`);
      if (!response.ok) return;
      const body = await response.json() as { outputPlan?: OutputPlan };
      if (!body.outputPlan || runId !== outputLoadRunRef.current) return;
      hydrateOutputPlan(body.outputPlan);
      void fetch(`/api/video/output-plans/${encodeURIComponent(output.id)}/versions`)
        .then(async (result) => result.ok ? result.json() : Promise.reject(new Error("versions unavailable")))
        .then((value: { versions?: OutputPlanVersion[] }) => {
          if (runId === outputLoadRunRef.current) setOutputVersions(value.versions ?? []);
        })
        .catch(() => {});
    } catch {
      // Campaign output remains previewable when an older server has no OutputPlan endpoint.
    }
  }, [applyCampaignOutput, hydrateOutputPlan, resetOutputWorkspace]);

  const applyLoadedOutputPlan = useCallback((plan: OutputPlan) => {
    outputLoadRunRef.current += 1;
    hydrateOutputPlan(plan);
  }, [hydrateOutputPlan]);

  const duplicateActiveOutput = useCallback(async () => {
    if (!activeOutputPlan) return;
    const response = await fetch(`/api/video/output-plans/${encodeURIComponent(activeOutputPlan.id)}/duplicate`, { method: "POST" });
    const body = await response.json() as { outputPlan?: OutputPlan; error?: string };
    if (!response.ok || !body.outputPlan) throw new Error(body.error ?? "复制输出方案失败");
    outputLoadRunRef.current += 1;
    setExtraOutputPlans((current) => [...current.filter((plan) => plan.id !== body.outputPlan!.id), body.outputPlan!]);
    setOutputVersions([]);
    hydrateOutputPlan(body.outputPlan, true);
  }, [activeOutputPlan, hydrateOutputPlan]);

  const deleteActiveOutput = useCallback(async () => {
    if (!activeOutputPlan) return;
    const response = await fetch(`/api/video/output-plans/${encodeURIComponent(activeOutputPlan.id)}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedRevision: activeOutputPlan.revision }),
    });
    const body = await response.json() as { error?: string };
    if (!response.ok) throw new Error(body.error ?? "删除输出方案失败");
    setDeletedOutputIds((current) => [...new Set([...current, activeOutputPlan.id])]);
    setExtraOutputPlans((current) => current.filter((plan) => plan.id !== activeOutputPlan.id));
    const next = activeCampaign?.outputs.find((output) => output.id !== activeOutputPlan.id && !deletedOutputIds.includes(output.id));
    if (next) void loadOutputPlan(next);
    else {
      outputPlanRef.current = null;
      setActiveOutputPlan(null);
      setSelectedOutputId(null);
      setClips([]);
    }
  }, [activeCampaign, activeOutputPlan, deletedOutputIds, loadOutputPlan]);

  const restoreOutputVersion = useCallback(async (versionId: string) => {
    if (!activeOutputPlan) return;
    const response = await fetch(`/api/video/output-plans/${encodeURIComponent(activeOutputPlan.id)}/versions/${encodeURIComponent(versionId)}/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedRevision: activeOutputPlan.revision }),
    });
    const body = await response.json() as { outputPlan?: OutputPlan; error?: string };
    if (!response.ok || !body.outputPlan) throw new Error(body.error ?? "恢复历史版本失败");
    applyLoadedOutputPlan(body.outputPlan);
  }, [activeOutputPlan, applyLoadedOutputPlan]);

  const generateVideoAssetCampaign = useCallback(async (briefOverride?: BriefPanelValue) => {
    const brief = briefOverride ?? activeBrief;
    if (!activeJobId || !activePortrait || !brief) throw new Error("请先完成运营策略确认");
    const response = await fetch("/api/video/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jobId: activeJobId,
        videoPortraitId: activePortrait.id,
        creativeBriefId: brief.id,
      })
    });
    const body = await response.json() as {
      campaign?: CampaignPayload;
      error?: string;
      message?: string;
    };
    if (!response.ok || !body.campaign) throw new Error(body.message ?? body.error ?? "运营方案生成失败");
    resetCampaignOutputState();
    setActiveCampaign(body.campaign);
    setCampaigns((current) => [body.campaign!, ...current.filter((campaign) => campaign.id !== body.campaign!.id)]);
    if (body.campaign.outputs[0]) await loadOutputPlan(body.campaign.outputs[0]);
    if (body.campaign.needsReviewReason === "no_timed_candidates") {
      setGenerateError("当前画像没有足够的可定位候选，请补充字幕、可信资料或重新分析后再生成。");
      return;
    }
    if (!body.campaign.outputs[0]) {
      setGenerateError("未生成可编辑输出，请调整运营策略或补充可用片段后重试。");
      return;
    }
    if (body.campaign.needsReviewReason === "narration_generation_failed") {
      setGenerateError("部分成片的解说生成失败，已保留分镜和片段方案，可在成片编辑中重新生成解说。");
    } else if (body.campaign.needsReviewReason === "strategy_validation_failed") {
      setGenerateError("生成的成片数量未达到运营策略要求，已保留可编辑方案。");
    }
    onWorkflowStageRequest?.("edit");
  }, [activeBrief, activeJobId, activePortrait, loadOutputPlan, onWorkflowStageRequest, resetCampaignOutputState]);

  const generateConfirmedCampaign = useCallback(async (brief: BriefPanelValue) => {
    setGenerating(true);
    setGenerateError(null);
    try {
      await generateVideoAssetCampaign(brief);
    } catch (error) {
      const message = error instanceof Error ? error.message : "剪辑方案生成失败";
      setGenerateError(message);
      throw error;
    } finally {
      setGenerating(false);
    }
  }, [generateVideoAssetCampaign]);

  useEffect(() => {
    if (!isGenericAsset || !activeJobId) return;
    let cancelled = false;
    void fetch(`/api/video/campaigns?jobId=${encodeURIComponent(activeJobId)}`)
      .then(async (response) => response.ok ? response.json() : Promise.reject(new Error("Campaign history unavailable")))
      .then((body: { campaigns?: CampaignPayload[] }) => {
        if (cancelled) return;
        const restored = body.campaigns ?? [];
        const current = restored.find((campaign) => campaign.status !== "stale") ?? null;
        resetCampaignOutputState();
        setCampaigns(restored);
        setActiveCampaign(current);
        void loadOutputPlan(current?.outputs[0]);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [activeJobId, isGenericAsset, loadOutputPlan, resetCampaignOutputState]);

  const voiceoverPollPlanId = activeOutputPlan?.id;
  const shouldPollVoiceovers = Boolean(
    activeOutputPlan?.timeline.narration.some(
      (item) => item.voiceover?.status === "queued" || item.voiceover?.status === "generating",
    ),
  );

  useEffect(() => {
    const planId = voiceoverPollPlanId;
    if (!planId || !shouldPollVoiceovers) {
      stopVoiceoverPolling();
      return;
    }

    const runId = ++voiceoverPollRunRef.current;
    let pollAttempt = 0;
    const scheduleNextPoll = () => {
      if (runId !== voiceoverPollRunRef.current) return;
      const delay = voiceoverPollDelay(pollAttempt);
      pollAttempt += 1;
      if (delay === null) {
        setGenerateError("AI 配音生成超时，已停止自动刷新，请点击重试");
        stopVoiceoverPolling();
        return;
      }
      voiceoverPollTimerRef.current = setTimeout(() => {
        voiceoverPollTimerRef.current = null;
        void pollVoiceovers();
      }, delay);
    };
    const pollVoiceovers = async () => {
      if (voiceoverPollBusyRef.current) return;
      if (outputPlanRef.current?.id !== planId) return;
      if (outputSaveTimerRef.current || outputSaveBusyRef.current) {
        scheduleNextPoll();
        return;
      }
      voiceoverPollBusyRef.current = true;
      const editToken = outputLocalEditTokenRef.current;
      let stillPending = true;
      try {
        const response = await fetch(`/api/video/output-plans/${encodeURIComponent(planId)}`, { cache: "no-store" });
        if (!response.ok) return;
        const body = await response.json() as { outputPlan?: OutputPlan };
        if (!body.outputPlan) return;
        if (runId !== voiceoverPollRunRef.current) return;
        if (outputPlanRef.current?.id !== planId) return;
        if (outputLocalEditTokenRef.current !== editToken) return;
        const queuedNarrationIds = body.outputPlan.timeline.narration
          .filter((item) => item.voiceover?.status === "queued")
          .map((item) => item.id);
        stillPending = body.outputPlan.timeline.narration.some(
          (item) => item.voiceover?.status === "queued" || item.voiceover?.status === "generating",
        );
        syncOutputPlanState(body.outputPlan);
        if (queuedNarrationIds.length) {
          const recoveredPlan = await requestVoiceoverGeneration(
            body.outputPlan.id,
            body.outputPlan.revision,
            queuedNarrationIds,
          );
          stillPending = recoveredPlan.timeline.narration.some(
            (item) => item.voiceover?.status === "queued" || item.voiceover?.status === "generating",
          );
        }
      } catch {
        // The editor keeps the last known local plan when live polling is unavailable.
      } finally {
        if (runId === voiceoverPollRunRef.current) {
          voiceoverPollBusyRef.current = false;
          if (stillPending) scheduleNextPoll();
        }
      }
    };

    const pendingNarrationIds = activeOutputPlan?.timeline.narration
      .filter((item) => item.voiceover?.status === "queued" || item.voiceover?.status === "generating")
      .map((item) => item.id) ?? [];
    if (outputSaveTimerRef.current || outputSaveBusyRef.current) {
      scheduleNextPoll();
    } else {
      void requestVoiceoverGeneration(
        planId,
        outputPlanRef.current?.revision ?? activeOutputPlan?.revision ?? 0,
        pendingNarrationIds,
      )
        .catch((error) => {
          if (runId === voiceoverPollRunRef.current) {
            setGenerateError(error instanceof Error ? error.message : "AI 配音恢复失败");
          }
        })
        .finally(() => {
          if (runId === voiceoverPollRunRef.current) scheduleNextPoll();
        });
    }

    return () => {
      if (runId === voiceoverPollRunRef.current) {
        stopVoiceoverPolling();
      }
    };
  }, [
    activeOutputPlan?.revision,
    requestVoiceoverGeneration,
    shouldPollVoiceovers,
    stopVoiceoverPolling,
    syncOutputPlanState,
    voiceoverPollPlanId,
  ]);

  const handleGenerateHighlights = useCallback(async (opts?: {
    force?: boolean;
    keywords?: string;
    fallbackMode?: "uniform_summary";
    researchMode?: "auto" | "off";
    depth?: "standard" | "deep";
  }) => {
    setGenerating(true);
    setGenerateError(null);
    try {
      if (sourceMode === "video-asset") {
        if (opts?.force) {
          await analyzeVideoAsset(true, opts.researchMode, opts.depth);
          return;
        }
        if (!activeAnalysisId) {
          await analyzeVideoAsset(false, opts?.researchMode);
          return;
        }
        if (!entityConfirmed) {
          throw new Error("请先确认分类与对象");
        }
        if (activePortrait?.status !== "confirmed") {
          throw new Error("请先生成并确认视频画像");
        }
        if (activeBrief?.status !== "confirmed") {
          throw new Error("请先生成并确认运营策略");
        }
        await generateVideoAssetCampaign();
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
  }, [activeAnalysisId, activeBrief?.status, activePortrait?.status, analyzeVideoAsset, entityConfirmed, generateVideoAssetCampaign, sourceMode, videoId, loadKeywordHistory]);

  const handleSeek = useCallback((ms: number) => {
    setCurrentMs(ms);
    playerRef.current?.seekTo(ms / 1000, true);
    const video = activeVideoSlotRef.current === 0 ? videoRef.current : standbyVideoRef.current;
    if (video) {
      video.currentTime = ms / 1000;
    }
  }, []);

  const seekSource = useCallback((ms: number, play = false) => {
    setCurrentMs(ms);
    if (playerRef.current) {
      playerRef.current.seekTo(ms / 1000, true);
      if (play) playerRef.current.playVideo();
      return;
    }
    const video = activeVideoSlotRef.current === 0 ? videoRef.current : standbyVideoRef.current;
    if (video) {
      video.currentTime = ms / 1000;
      if (play) {
        video.muted = false;
        const playback = video.play();
        void playback?.catch(() => {});
      }
    }
  }, []);

  const pauseCompositionVoiceovers = useCallback(() => {
    compositionVoiceoverRefs.current.forEach((audio) => audio.pause());
  }, []);

  const syncCompositionVoiceover = useCallback((outputMs: number, play: boolean) => {
    const plan = outputPlanRef.current;
    if (!plan) {
      pauseCompositionVoiceovers();
      return;
    }

    const volume = Math.max(0, Math.min(1, plan.timeline.audio.voiceoverVolume));
    plan.timeline.narration.forEach((item) => {
      const audio = compositionVoiceoverRefs.current.get(item.id);
      if (!audio) return;
      if (item.voiceover?.status !== "ready") {
        audio.pause();
        return;
      }

      audio.volume = volume;
      // The configured speed is already applied when the TTS file is generated.
      const playbackRate = item.voiceover.playbackRate ?? 1;
      audio.playbackRate = playbackRate;
      const decision = decideCompositionVoiceoverSync({
        outputMs,
        startMs: item.startMs + (item.voiceover.startOffsetMs ?? 0),
        endMs: item.endMs,
        currentTimeSec: audio.currentTime,
        durationSec: Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : item.voiceover.durationMs
            ? item.voiceover.durationMs / 1_000
            : 0,
        ended: audio.ended,
        paused: audio.paused,
        play,
        playbackRate,
      });
      if (decision.shouldPause) {
        audio.pause();
        return;
      }
      if (decision.seekTimeSec !== undefined) {
        try {
          audio.currentTime = decision.seekTimeSec;
        } catch {
          // Metadata may still be loading; the next preview tick will synchronize it.
        }
      }
      if (decision.shouldPlay) {
        void audio.play().catch(() => {});
      }
    });
  }, [pauseCompositionVoiceovers]);

  const stopCompositionPreview = useCallback(() => {
    compositionPlaybackRef.current = null;
    setCompositionPlaying(false);
    playerRef.current?.pauseVideo();
    videoRef.current?.pause();
    standbyVideoRef.current?.pause();
    pauseCompositionVoiceovers();
    if (clipStopRef.current) {
      clearInterval(clipStopRef.current);
      clipStopRef.current = null;
    }
  }, [pauseCompositionVoiceovers]);

  const startCompositionPreview = useCallback((fromOutputMs = 0) => {
    if (!compositionSegments.length) return;
    const usesMaterializedSegments = compositionSegments.every((segment) => segment.materializedSegmentId);
    const mapped = compositionPositionToSource(compositionSegments, fromOutputMs);
    if (!mapped) return;
    if (usesMaterializedSegments) {
      if (clipStopRef.current) {
        clearInterval(clipStopRef.current);
        clipStopRef.current = null;
      }
      compositionPlaybackRef.current = null;
      playerRef.current?.pauseVideo();
      videoRef.current?.pause();
      standbyVideoRef.current?.pause();
      activeVideoSlotRef.current = 0;
      setActiveVideoSlot(0);
      setMaterializedCompositionIndex(mapped.segmentIndex);
      materializedSeekSourceMsRef.current = mapped.sourceMs;
      setMaterializedSeekVersion((version) => version + 1);
      compositionCurrentMsRef.current = mapped.outputMs;
      setCompositionCurrentMs(mapped.outputMs);
      setSelectedClipId(mapped.clipId);
      setCompositionPlaying(true);
      syncCompositionVoiceover(mapped.outputMs, true);
      return;
    }
    setMaterializedCompositionIndex(null);
    if (new Set(compositionSegments.map((segment) => segment.sourceAssetId)).size > 1) {
      setGenerateError("当前方案包含多个源视频，虚拟连播暂不支持；仍可导出完整成片。");
      return;
    }
    if (clipStopRef.current) clearInterval(clipStopRef.current);
    compositionPlaybackRef.current = {
      segments: compositionSegments,
      index: mapped.segmentIndex,
      awaitingSourceMs: mapped.sourceMs,
    };
    compositionCurrentMsRef.current = mapped.outputMs;
    setCompositionCurrentMs(mapped.outputMs);
    setSelectedClipId(mapped.clipId);
    setCompositionPlaying(true);
    const originalVolume = Math.max(0, Math.min(1, outputPlanRef.current?.timeline.audio.originalVolume ?? 1));
    const activeVideo = activeVideoSlotRef.current === 0 ? videoRef.current : standbyVideoRef.current;
    const standbyVideo = activeVideoSlotRef.current === 0 ? standbyVideoRef.current : videoRef.current;
    if (activeVideo) {
      activeVideo.volume = originalVolume;
      activeVideo.muted = false;
    }
    const firstNext = compositionSegments[mapped.segmentIndex + 1];
    if (standbyVideo && firstNext) {
      prepareStandbyVideo(standbyVideo, firstNext.sourceStartMs, originalVolume);
    }
    playerRef.current?.setVolume?.(originalVolume * 100);
    syncCompositionVoiceover(mapped.outputMs, true);
    seekSource(mapped.sourceMs, true);
    clipStopRef.current = setInterval(() => {
      const playback = compositionPlaybackRef.current;
      if (!playback) return;
      const segment = playback.segments[playback.index];
      if (!segment) return;
      const currentVideo = activeVideoSlotRef.current === 0 ? videoRef.current : standbyVideoRef.current;
      const sourceMs = Math.round(
        playerRef.current
          ? (playerRef.current.getCurrentTime() ?? 0) * 1000
          : (currentVideo?.currentTime ?? 0) * 1000,
      );
      setCurrentMs(sourceMs);
      if (playback.awaitingSourceMs !== undefined) {
        const sourceReady = Math.abs(sourceMs - playback.awaitingSourceMs) <= 750
          && !(currentVideo?.seeking);
        if (!sourceReady) {
          syncCompositionVoiceover(compositionCurrentMsRef.current, true);
          return;
        }
        playback.awaitingSourceMs = undefined;
      }
      const mappedOutputMs = sourcePositionToComposition(playback.segments, segment.clipId, sourceMs)
        ?? segment.outputStartMs;
      const outputMs = Math.max(compositionCurrentMsRef.current, mappedOutputMs);
      compositionCurrentMsRef.current = outputMs;
      setCompositionCurrentMs(outputMs);
      syncCompositionVoiceover(outputMs, true);
      if (sourceMs < segment.sourceEndMs) return;
      const next = playback.segments[playback.index + 1];
      if (!next) {
        playerRef.current?.pauseVideo();
        videoRef.current?.pause();
        standbyVideoRef.current?.pause();
        compositionCurrentMsRef.current = segment.outputEndMs;
        setCompositionCurrentMs(segment.outputEndMs);
        stopCompositionPreview();
        return;
      }
      if (!playerRef.current && currentVideo) {
        const nextVideo = activeVideoSlotRef.current === 0 ? standbyVideoRef.current : videoRef.current;
        compositionSwitchingVideoRef.current = true;
        if (!nextVideo || !activatePreparedVideo(currentVideo, nextVideo, next.sourceStartMs, originalVolume)) {
          currentVideo.pause();
          syncCompositionVoiceover(compositionCurrentMsRef.current, false);
          window.setTimeout(() => {
            compositionSwitchingVideoRef.current = false;
          }, 0);
          return;
        }
        const nextSlot: 0 | 1 = activeVideoSlotRef.current === 0 ? 1 : 0;
        activeVideoSlotRef.current = nextSlot;
        setActiveVideoSlot(nextSlot);
        const following = playback.segments[playback.index + 2];
        if (following) {
          prepareStandbyVideo(currentVideo, following.sourceStartMs, originalVolume);
        }
        window.setTimeout(() => {
          compositionSwitchingVideoRef.current = false;
        }, 0);
      } else {
        seekSource(next.sourceStartMs, true);
      }
      playback.index += 1;
      playback.awaitingSourceMs = undefined;
      setSelectedClipId(next.clipId);
      compositionCurrentMsRef.current = next.outputStartMs;
      setCompositionCurrentMs(next.outputStartMs);
      syncCompositionVoiceover(next.outputStartMs, true);
    }, 120);
  }, [compositionSegments, seekSource, stopCompositionPreview, syncCompositionVoiceover]);

  const handleCompositionSeek = useCallback((outputMs: number) => {
    const mapped = compositionPositionToSource(compositionSegments, outputMs);
    if (!mapped) return;
    stopCompositionPreview();
    compositionCurrentMsRef.current = mapped.outputMs;
    setCompositionCurrentMs(mapped.outputMs);
    setSelectedClipId(mapped.clipId);
    syncCompositionVoiceover(mapped.outputMs, false);
    if (compositionSegments.every((segment) => segment.materializedSegmentId)) {
      activeVideoSlotRef.current = 0;
      setActiveVideoSlot(0);
      setMaterializedCompositionIndex(mapped.segmentIndex);
      materializedSeekSourceMsRef.current = mapped.sourceMs;
      setMaterializedSeekVersion((version) => version + 1);
      return;
    }
    setMaterializedCompositionIndex(null);
    seekSource(mapped.sourceMs);
  }, [compositionSegments, seekSource, stopCompositionPreview, syncCompositionVoiceover]);

  useEffect(() => {
    if (!materializedCompositionSegment || !materializedCompositionMetadata) return;
    const video = videoRef.current;
    if (!video) return;
    const localStartSec = materializedLocalTime(
      materializedSeekSourceMsRef.current,
      materializedCompositionMetadata.sourceStartMs,
      materializedCompositionMetadata.sourceEndMs,
    ) / 1_000;
    const preparePlayback = () => {
      video.currentTime = localStartSec;
      video.volume = Math.max(0, Math.min(1, outputPlanRef.current?.timeline.audio.originalVolume ?? 1));
      video.muted = false;
      if (compositionPlaying) void video.play().catch(() => {});
    };
    if (video.readyState >= 1) {
      preparePlayback();
      return;
    }
    video.addEventListener("loadedmetadata", preparePlayback, { once: true });
    return () => video.removeEventListener("loadedmetadata", preparePlayback);
  }, [materializedCompositionMetadata, materializedCompositionSegment, materializedSeekVersion]);

  const handleSelectClip = useCallback((clip: TimelineClip) => {
    compositionPlaybackRef.current = null;
    setCompositionPlaying(false);
    setSelectedClipId(clip.id);
    setCurrentMs(clip.startMs);
    if (clipStopRef.current) {
      clearInterval(clipStopRef.current);
    }
    if (playerRef.current) {
      playerRef.current.seekTo(clip.startMs / 1000, true);
      playerRef.current.playVideo();
      clipStopRef.current = setInterval(() => {
        const current = Math.round((playerRef.current?.getCurrentTime() ?? 0) * 1000);
        setCurrentMs(current);
        if (current >= clip.endMs) {
          playerRef.current?.pauseVideo();
          if (clipStopRef.current) clearInterval(clipStopRef.current);
        }
      }, 160);
      return;
    }
    const video = activeVideoSlotRef.current === 0 ? videoRef.current : standbyVideoRef.current;
    if (video) {
      video.currentTime = clip.startMs / 1000;
      const playback = video.play();
      void playback?.catch(() => {});
      clipStopRef.current = setInterval(() => {
        const current = Math.round((video.currentTime ?? 0) * 1000);
        setCurrentMs(current);
        if (current >= clip.endMs) {
          video.pause();
          if (clipStopRef.current) clearInterval(clipStopRef.current);
        }
      }, 160);
    }
  }, []);

  const handleSelectSourceClip = useCallback((clip: TimelineClip, preview?: MaterializedSlicePreview) => {
    if (!preview) {
      setSelectedMaterializedPreview(null);
      handleSelectClip(clip);
      return;
    }
    compositionPlaybackRef.current = null;
    setCompositionPlaying(false);
    playerRef.current?.pauseVideo();
    videoRef.current?.pause();
    standbyVideoRef.current?.pause();
    if (clipStopRef.current) {
      clearInterval(clipStopRef.current);
      clipStopRef.current = null;
    }
    setSelectedClipId(clip.id);
    setCurrentMs(preview.sourceStartMs);
    setSelectedMaterializedPreview(preview);
  }, [handleSelectClip]);

  const toggleClip = useCallback((id: string) => {
    if (outputPlanRef.current) {
      applyOutputTimeline(toggleClipEnabled(outputPlanRef.current.timeline, id));
      return;
    }
    setClips((prev) => prev.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c)));
  }, [applyOutputTimeline]);

  const updateClipRange = useCallback((clipId: string, update: { startMs?: number; endMs?: number }) => {
    if (outputPlanRef.current) {
      applyOutputTimeline(trimClip(outputPlanRef.current.timeline, clipId, update));
      return;
    }
    setClips((prev) => prev.map((clip) => {
      if (clip.id !== clipId) return clip;
      const nextStart = Math.max(0, update.startMs ?? clip.startMs);
      const nextEnd = Math.min(durationMs || Number.MAX_SAFE_INTEGER, update.endMs ?? clip.endMs);
      if (nextEnd - nextStart < 500) return clip;
      return { ...clip, startMs: nextStart, endMs: nextEnd };
    }));
  }, [applyOutputTimeline, durationMs]);

  const updateCompositionClipRange = useCallback((clipId: string, update: { startMs?: number; endMs?: number }) => {
    const outputPlan = outputPlanRef.current;
    const segment = compositionSegments.find((item) => item.clipId === clipId);
    const clip = outputPlan?.timeline.clips.find((item) => item.id === clipId);
    if (!outputPlan || !segment || !clip) return;
    applyOutputTimeline(trimClip(outputPlan.timeline, clipId, {
      startMs: update.startMs === undefined ? undefined : clip.startMs + update.startMs - segment.outputStartMs,
      endMs: update.endMs === undefined ? undefined : clip.endMs + update.endMs - segment.outputEndMs,
    }));
  }, [applyOutputTimeline, compositionSegments]);

  const updateSourceSliceRange = useCallback((sliceId: string, update: { startMs?: number; endMs?: number }) => {
    setSourceSlices((current) => current.map((slice) => {
      if (slice.id !== sliceId) return slice;
      const nextStart = Math.max(0, update.startMs ?? slice.startMs);
      const nextEnd = Math.min(durationMs || Number.MAX_SAFE_INTEGER, update.endMs ?? slice.endMs);
      if (nextEnd - nextStart < 1) return slice;
      return { ...slice, startMs: nextStart, endMs: nextEnd };
    }));
  }, [durationMs]);

  const commitSourceSliceRange = useCallback(async (
    sliceId: string,
    update: { startMs?: number; endMs?: number },
    previous: { startMs: number; endMs: number },
  ) => {
    const sequence = (sourceSliceSaveSequenceRef.current[sliceId] ?? 0) + 1;
    sourceSliceSaveSequenceRef.current[sliceId] = sequence;
    try {
      const response = await fetch("/api/video/slices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: sliceId, ...update }),
      });
      const payload = await response.json() as { slice?: VideoSlicePanelValue; error?: string; message?: string };
      if (!response.ok || !payload.slice) throw new Error(payload.message ?? payload.error ?? "切片范围保存失败");
      if (sourceSliceSaveSequenceRef.current[sliceId] !== sequence) return;
      setSourceSlices((current) => current.map((slice) => slice.id === sliceId ? payload.slice! : slice));
    } catch (reason) {
      if (sourceSliceSaveSequenceRef.current[sliceId] !== sequence) return;
      setSourceSlices((current) => current.map((slice) =>
        slice.id === sliceId ? { ...slice, ...previous } : slice
      ));
      setGenerateError(reason instanceof Error ? reason.message : "切片范围保存失败");
    }
  }, []);

  const updateBgmRange = useCallback((update: { startMs?: number; endMs?: number }) => {
    const outputPlan = outputPlanRef.current;
    if (outputPlan?.timeline.audio.bgm) {
      const bgm = outputPlan.timeline.audio.bgm;
      applyOutputTimeline(updateAudio(outputPlan.timeline, { bgm: {
        ...bgm,
        startMs: Math.max(0, update.startMs ?? bgm.startMs),
        endMs: Math.min(compositionDurationMs || durationMs || Number.MAX_SAFE_INTEGER, update.endMs ?? bgm.endMs),
      } }));
      return;
    }
    setBgmTrack((current) => {
      if (!current) return current;
      const nextStart = Math.max(0, update.startMs ?? current.startMs);
      const nextEnd = Math.min(durationMs || Number.MAX_SAFE_INTEGER, update.endMs ?? current.endMs);
      if (nextEnd - nextStart < 500) return current;
      return { ...current, startMs: nextStart, endMs: nextEnd };
    });
  }, [applyOutputTimeline, compositionDurationMs, durationMs]);

  const applyBgm = useCallback(() => {
    const targetDurationMs = outputPlanRef.current ? compositionDurationMs : durationMs;
    if (!bgmUrl.trim() || !targetDurationMs) return;
    if (outputPlanRef.current) {
      applyOutputTimeline(updateAudio(outputPlanRef.current.timeline, { bgm: {
        url: bgmUrl.trim(), volume: bgmVolume, startMs: 0, endMs: targetDurationMs,
        fadeInMs: bgmFadeInMs, fadeOutMs: bgmFadeOutMs,
      } }));
      return;
    }
    setBgmTrack({ url: bgmUrl.trim(), startMs: 0, endMs: durationMs });
  }, [applyOutputTimeline, bgmFadeInMs, bgmFadeOutMs, bgmUrl, bgmVolume, compositionDurationMs, durationMs]);

  const removeBgm = useCallback(() => {
    if (outputPlanRef.current) {
      applyOutputTimeline(updateAudio(outputPlanRef.current.timeline, { bgm: null }));
      return;
    }
    setBgmTrack(null);
  }, [applyOutputTimeline]);

  const splitSelectedClip = useCallback(() => {
    const outputPlan = outputPlanRef.current;
    if (!outputPlan || !selectedClipId) return;
    try {
      const next = splitClip(outputPlan.timeline, selectedClipId, currentMs);
      setSelectedClipId(next.clips.find((clip) => clip.id.startsWith(`${selectedClipId}_a_`))?.id ?? null);
      applyOutputTimeline(next);
    } catch (error) {
      setGenerateError(error instanceof Error ? error.message : "切分失败");
    }
  }, [applyOutputTimeline, currentMs, selectedClipId]);

  const deleteSelectedClip = useCallback(() => {
    const outputPlan = outputPlanRef.current;
    if (!outputPlan || !selectedClipId) return;
    const selectedIndex = outputPlan.timeline.clips.findIndex((clip) => clip.id === selectedClipId);
    const next = deleteOutputClip(outputPlan.timeline, selectedClipId);
    setSelectedClipId(next.clips[Math.min(Math.max(0, selectedIndex), next.clips.length - 1)]?.id ?? null);
    applyOutputTimeline(next);
  }, [applyOutputTimeline, selectedClipId]);

  const moveOutputClip = useCallback((clipId: string, direction: -1 | 1) => {
    const outputPlan = outputPlanRef.current;
    if (!outputPlan) return;
    const index = outputPlan.timeline.clips.findIndex((clip) => clip.id === clipId);
    const target = outputPlan.timeline.clips[index + direction];
    if (index < 0 || !target) return;
    applyOutputTimeline(reorderClip(outputPlan.timeline, clipId, target.id));
  }, [applyOutputTimeline]);

  const reorderOutputClip = useCallback((clipId: string, targetId: string) => {
    const outputPlan = outputPlanRef.current;
    if (!outputPlan) return;
    applyOutputTimeline(reorderClip(outputPlan.timeline, clipId, targetId));
  }, [applyOutputTimeline]);

  const undoOutputEdit = useCallback(() => {
    const outputPlan = outputPlanRef.current;
    const previous = undoRef.current.pop();
    if (!outputPlan || !previous) return;
    redoRef.current.push(structuredClone(outputPlan.timeline));
    applyOutputTimeline(previous, false);
  }, [applyOutputTimeline]);

  const redoOutputEdit = useCallback(() => {
    const outputPlan = outputPlanRef.current;
    const next = redoRef.current.pop();
    if (!outputPlan || !next) return;
    undoRef.current.push(structuredClone(outputPlan.timeline));
    applyOutputTimeline(next, false);
  }, [applyOutputTimeline]);

  const addOutputSubtitle = useCallback(() => {
    const outputPlan = outputPlanRef.current;
    if (!outputPlan || !subtitleText.trim()) return;
    const clip = outputPlan.timeline.clips.find((item) => item.id === selectedClipId);
    const segment = compositionSegments.find((item) => item.clipId === clip?.id);
    const startMs = segment?.outputStartMs ?? compositionCurrentMs;
    const endMs = segment?.outputEndMs ?? Math.min(compositionDurationMs, compositionCurrentMs + 3_000);
    applyOutputTimeline(addSubtitle(outputPlan.timeline, { clipId: clip?.id, startMs, endMs, text: subtitleText, stylePreset: subtitleStyle }));
    setSubtitleText("");
  }, [applyOutputTimeline, compositionCurrentMs, compositionDurationMs, compositionSegments, selectedClipId, subtitleStyle, subtitleText]);

  const addOutputNarration = useCallback(() => {
    const outputPlan = outputPlanRef.current;
    if (!outputPlan || !narrationText.trim()) return;
    const clip = outputPlan.timeline.clips.find((item) => item.id === selectedClipId) ?? outputPlan.timeline.clips.find((item) => item.enabled);
    const segment = compositionSegments.find((item) => item.clipId === clip?.id);
    if (!clip?.evidenceIds.length) {
      setGenerateError("当前片段没有可引用的视频证据，不能生成解说");
      return;
    }
    applyOutputTimeline(addNarration(outputPlan.timeline, {
      startMs: segment?.outputStartMs ?? 0,
      endMs: segment?.outputEndMs ?? Math.max(500, clip.endMs - clip.startMs),
      clipId: clip.id,
      text: narrationText,
      evidenceIds: clip.evidenceIds,
    }));
    setNarrationText("");
  }, [applyOutputTimeline, compositionSegments, narrationText, selectedClipId]);

  const retryNarrationVoiceover = useCallback((narrationId: string) => {
    const outputPlan = outputPlanRef.current;
    if (!outputPlan) return;
    setGenerateError(null);
    void requestVoiceoverGeneration(outputPlan.id, outputPlan.revision, [narrationId])
      .catch((error) => setGenerateError(error instanceof Error ? error.message : "AI 配音排队失败"));
  }, [requestVoiceoverGeneration]);

  const retryAllNarrationVoiceovers = useCallback(() => {
    const outputPlan = outputPlanRef.current;
    if (!outputPlan) return;
    setGenerateError(null);
    void requestVoiceoverGeneration(outputPlan.id, outputPlan.revision)
      .catch((error) => setGenerateError(error instanceof Error ? error.message : "AI 配音排队失败"));
  }, [requestVoiceoverGeneration]);

  const rewriteNarration = useCallback(async () => {
    setNarrationRewriteBusy(true);
    setGenerateError(null);
    try {
      if (outputSaveTimerRef.current) {
        clearTimeout(outputSaveTimerRef.current);
        outputSaveTimerRef.current = null;
        const pending = outputPlanRef.current;
        if (pending) {
          const sequence = ++outputSaveSequenceRef.current;
          const editToken = outputLocalEditTokenRef.current;
          outputSaveQueueRef.current = enqueueOutputSave(
            outputSaveQueueRef.current,
            () => persistOutputPlan(pending, sequence, editToken),
          );
        }
      }
      await outputSaveQueueRef.current;
      const current = outputPlanRef.current;
      if (!current) return;
      const requestedPlanId = current.id;
      const response = await fetch(`/api/video/output-plans/${encodeURIComponent(requestedPlanId)}/narration`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedRevision: current.revision }),
      });
      const body = await response.json() as { outputPlan?: OutputPlan; error?: string };
      if (!response.ok || !body.outputPlan) throw new Error(body.error ?? "整条解说重写失败");
      if (outputPlanRef.current?.id !== requestedPlanId) return;
      syncOutputPlanState(body.outputPlan);
      const narrationIds = body.outputPlan.timeline.narration.map((item) => item.id);
      if (narrationIds.length) {
        await requestVoiceoverGeneration(body.outputPlan.id, body.outputPlan.revision, narrationIds);
      }
    } catch (error) {
      setGenerateError(error instanceof Error ? error.message : "整条解说重写失败");
    } finally {
      setNarrationRewriteBusy(false);
    }
  }, [persistOutputPlan, requestVoiceoverGeneration, syncOutputPlanState]);

  const changeVoiceoverMode = useCallback((mode: OutputPlan["timeline"]["audio"]["voiceoverMode"]) => {
    const current = outputPlanRef.current;
    if (!current || !mode) return;
    applyOutputTimeline(updateVoiceoverMode(current.timeline, mode));
    if (mode !== "original") queueMicrotask(() => void rewriteNarration());
  }, [applyOutputTimeline, rewriteNarration]);

  const regeneratePublication = useCallback(async () => {
    setPublicationGenerationBusy(true);
    setGenerateError(null);
    try {
      if (outputSaveTimerRef.current) {
        clearTimeout(outputSaveTimerRef.current);
        outputSaveTimerRef.current = null;
        const pending = outputPlanRef.current;
        if (pending) {
          const sequence = ++outputSaveSequenceRef.current;
          const editToken = outputLocalEditTokenRef.current;
          outputSaveQueueRef.current = enqueueOutputSave(
            outputSaveQueueRef.current,
            () => persistOutputPlan(pending, sequence, editToken),
          );
        }
      }
      await outputSaveQueueRef.current;
      const current = outputPlanRef.current;
      if (!current) return;
      const requestedPlanId = current.id;
      const response = await fetch(
        `/api/video/output-plans/${encodeURIComponent(requestedPlanId)}/publication`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expectedRevision: current.revision }),
        },
      );
      const body = await response.json() as { outputPlan?: OutputPlan; error?: string };
      if (!response.ok || !body.outputPlan) throw new Error(body.error ?? "发布内容生成失败");
      if (outputPlanRef.current?.id !== requestedPlanId) return;
      syncOutputPlanState(body.outputPlan);
    } catch (error) {
      setGenerateError(error instanceof Error ? error.message : "发布内容生成失败");
    } finally {
      setPublicationGenerationBusy(false);
    }
  }, [persistOutputPlan, syncOutputPlanState]);

  const switchOutputLanguage = useCallback(async (language: OutputLanguage) => {
    const current = outputPlanRef.current;
    if (!current || current.activeLanguage === language) return;
    const runId = ++languageSwitchRunRef.current;
    stopVoiceoverPolling();
    setLanguageSwitchBusy(true);
    setGenerateError(null);
    try {
      if (outputSaveTimerRef.current) {
        clearTimeout(outputSaveTimerRef.current);
        outputSaveTimerRef.current = null;
        const pending = outputPlanRef.current;
        if (pending) {
          const sequence = ++outputSaveSequenceRef.current;
          const editToken = outputLocalEditTokenRef.current;
          outputSaveQueueRef.current = enqueueOutputSave(
            outputSaveQueueRef.current,
            () => persistOutputPlan(pending, sequence, editToken),
          );
        }
      }
      await outputSaveQueueRef.current;
      const latest = outputPlanRef.current;
      if (!latest || latest.activeLanguage === language) return;
      const requestedPlanId = latest.id;
      const response = await fetch(`/api/video/output-plans/${encodeURIComponent(requestedPlanId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: latest.revision,
          activeLanguage: language,
        }),
      });
      const body = await response.json() as { outputPlan?: OutputPlan; error?: string };
      if (!response.ok || !body.outputPlan) throw new Error(body.error ?? "成片语言切换失败");
      if (
        runId !== languageSwitchRunRef.current
        || outputPlanRef.current?.id !== requestedPlanId
      ) return;
      syncOutputPlanState(body.outputPlan);
      invalidateFinalRender();
      let synchronizedPlan = body.outputPlan;
      let publicationError: Error | null = null;
      const publicationResponse = await fetch(
        `/api/video/output-plans/${encodeURIComponent(requestedPlanId)}/publication`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expectedRevision: synchronizedPlan.revision }),
        },
      );
      const publicationBody = await publicationResponse.json() as { outputPlan?: OutputPlan; error?: string };
      if (!publicationResponse.ok || !publicationBody.outputPlan) {
        publicationError = new Error(publicationBody.error ?? "成片语言已切换，但发布内容同步失败");
      } else if (
        runId === languageSwitchRunRef.current
        && outputPlanRef.current?.id === requestedPlanId
      ) {
        synchronizedPlan = publicationBody.outputPlan;
        syncOutputPlanState(synchronizedPlan);
      }
      const queuedNarrationIds = synchronizedPlan.timeline.narration
        .filter((item) => item.voiceover?.status === "queued")
        .map((item) => item.id);
      if (queuedNarrationIds.length) {
        await requestVoiceoverGeneration(synchronizedPlan.id, synchronizedPlan.revision, queuedNarrationIds);
      }
      if (publicationError) throw publicationError;
    } catch (error) {
      if (runId === languageSwitchRunRef.current) {
        setGenerateError(error instanceof Error ? error.message : "成片语言切换失败");
      }
    } finally {
      if (runId === languageSwitchRunRef.current) setLanguageSwitchBusy(false);
    }
  }, [invalidateFinalRender, persistOutputPlan, requestVoiceoverGeneration, stopVoiceoverPolling, syncOutputPlanState]);

  const handleConfirmationChange = useCallback((confirmation: unknown) => {
    setEntityConfirmed(Boolean(confirmation));
    const value = confirmation as { entity?: { label?: string } } | null;
    setConfirmedEntityLabel(value?.entity?.label ?? "");
  }, []);

  const handlePortraitStatusChange = useCallback((portrait: VideoPortraitPanelValue | null) => {
    setActivePortrait(portrait);
    if (portrait?.status !== "confirmed") {
      setSourceSlices([]);
      setSliceRestoreState({ loading: false, error: null });
      setSlicesReady(false);
      setActiveBrief(null);
    }
  }, []);

  const handleBriefStatusChange = useCallback((brief: BriefPanelValue | null) => {
    setActiveBrief(brief);
  }, []);

  useEffect(() => {
    onWorkflowStateChange?.(videoId, {
      analysisReady: analysisState === "done" && Boolean(activeAnalysisId),
      entityConfirmed,
      portraitConfirmed: activePortrait?.status === "confirmed",
      slicesReady,
      briefConfirmed: activeBrief?.status === "confirmed",
      campaignReady: activeCampaign?.status === "ready" && (
        activeCampaign.outputs.some((output) => !deletedOutputIds.includes(output.id)) ||
        extraOutputPlans.some((output) => !deletedOutputIds.includes(output.id))
      ),
      bundle: analysisBundle,
      portrait: activePortrait,
      entityLabel: confirmedEntityLabel,
    });
  }, [
    activeAnalysisId,
    activeBrief,
    activeCampaign,
    activePortrait,
    analysisBundle,
    analysisState,
    confirmedEntityLabel,
    deletedOutputIds,
    entityConfirmed,
    extraOutputPlans,
    onWorkflowStateChange,
    slicesReady,
    videoId,
    activeOutputPlan?.revision,
  ]);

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
      if (isGenericAsset && activeOutputPlan) {
        const res = await fetch(`/api/video/output-plans/${encodeURIComponent(activeOutputPlan.id)}/versions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expectedRevision: activeOutputPlan.revision })
        });
        const body = await res.json() as { version?: OutputPlanVersion };
        if (!res.ok || !body.version) throw new Error();
        setOutputVersions((current) => [body.version!, ...current]);
        setSaveState("saved");
        setTimeout(() => setSaveState("idle"), 3000);
        return;
      }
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
  }, [activeOutputPlan, videoId, clips, bgmTrack, aspectRatio, exportTarget, isGenericAsset]);

  const handleRender = useCallback(async () => {
    const enabled = clips.filter((c) => c.enabled);
    if (!enabled.length) return;
    setRenderState("saving");
    setRenderMessage(null);
    setRenderProgress({ stage: "queued", progress: 0 });
    if (!isGenericAsset) setRenderArtifacts([]);
    try {
      if (isGenericAsset) {
        if (outputSaveTimerRef.current) {
          clearTimeout(outputSaveTimerRef.current);
          outputSaveTimerRef.current = null;
          const pending = outputPlanRef.current;
          if (pending) {
            const sequence = ++outputSaveSequenceRef.current;
            const editToken = outputLocalEditTokenRef.current;
            outputSaveQueueRef.current = enqueueOutputSave(
              outputSaveQueueRef.current,
              () => persistOutputPlan(pending, sequence, editToken),
            );
          }
        }
        await outputSaveQueueRef.current;
        const current = outputPlanRef.current;
        if (!current) throw new Error("当前没有可渲染的成片方案");
        const response = await fetch("/api/video/renders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ outputPlanId: current.id, expectedRevision: current.revision, aspectRatio, subtitleMode })
        });
        const queued = await response.json() as { job?: Pick<RenderJob, "id" | "status">; error?: string };
        if (!response.ok || !queued.job) throw new Error(queued.error ?? "渲染任务创建失败");
        for (let attempt = 0; attempt < 300; attempt += 1) {
          const statusResponse = await fetch(`/api/video/renders/${encodeURIComponent(queued.job.id)}`);
          const status = await statusResponse.json() as {
            job?: Pick<RenderJob, "status" | "stage" | "progress" | "error" | "voiceoverStatus" | "voiceoverReason">;
            artifact?: RenderArtifactValue | null;
            artifacts?: RenderArtifactValue[];
          };
          if (!statusResponse.ok || !status.job) throw new Error("渲染状态读取失败");
          setRenderProgress({ stage: status.job.stage, progress: status.job.progress });
          if (status.job.status === "completed" && status.artifact) {
            rememberRenderArtifacts(
              current.id,
              status.artifacts?.length ? status.artifacts : [status.artifact],
            );
            setRenderState("saved");
            const voiceoverNote = status.job.voiceoverStatus === "degraded" ? " · TTS 不可用，已保留原声" : status.job.voiceoverStatus === "failed" ? " · 部分配音失败" : "";
            setRenderMessage(`MP4 已生成 · ${status.artifact.width}×${status.artifact.height}${voiceoverNote}`);
            onWorkflowStageRequest?.("publish");
            return;
          }
          if (status.job.status === "failed" || status.job.status === "cancelled") throw new Error(status.job.error ?? "渲染未完成");
          setRenderMessage(`渲染中 ${Math.round(status.job.progress * 100)}%`);
          await new Promise((resolve) => setTimeout(resolve, 1_000));
        }
        throw new Error("渲染超时，可稍后从任务记录继续查看");
      }
      const res = await fetch("/api/video/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: buildCompositionPayload() })
      });
      const body = await res.json() as { outputPath?: string; error?: string };
      if (!res.ok) throw new Error(body.error ?? "渲染失败");
      setRenderState("saved");
      setRenderProgress({ stage: "completed", progress: 1 });
      setRenderMessage(body.outputPath ? `已输出：${body.outputPath}` : "MP4 渲染完成");
      setTimeout(() => setRenderState("idle"), 3000);
    } catch (error) {
      setRenderState("error");
      setRenderProgress((current) => ({ stage: "failed", progress: current?.progress ?? 0 }));
      setRenderMessage(error instanceof Error ? error.message : "渲染失败");
      setTimeout(() => setRenderState("idle"), 3000);
    }
  }, [videoId, clips, bgmTrack, aspectRatio, exportTarget, isGenericAsset, onWorkflowStageRequest, persistOutputPlan, rememberRenderArtifacts, subtitleMode]);

  useEffect(() => {
    if (!isGenericAsset || !activeOutputPlan) return;
    let cancelled = false;
    const planId = activeOutputPlan.id;
    const revision = activeOutputPlan.revision;
    void fetch(`/api/video/renders?outputPlanId=${encodeURIComponent(planId)}`, { cache: "no-store" })
      .then(async (response) => response.ok ? response.json() : Promise.reject(new Error("Render history unavailable")))
      .then(async (body: { renders?: Array<{ id: string; status: string; outputPlanRevision: number }> }) => {
        const completed = body.renders?.find((item) => (
          item.status === "completed" && item.outputPlanRevision === revision
        ));
        if (!completed) return null;
        const response = await fetch(`/api/video/renders/${encodeURIComponent(completed.id)}`, { cache: "no-store" });
        if (!response.ok) return null;
        return response.json() as Promise<{
          artifact?: RenderArtifactValue | null;
          artifacts?: RenderArtifactValue[];
        }>;
      })
      .then((body) => {
        if (cancelled || !body?.artifact) return;
        const restored = body.artifacts?.length ? body.artifacts : [body.artifact];
        if (!restored.some((artifact) => artifact.kind === "video" && artifact.outputPlanRevision === revision)) return;
        rememberRenderArtifacts(planId, restored);
        setRenderState("saved");
        setRenderProgress({ stage: "completed", progress: 1 });
        setRenderMessage(`最终成片已恢复 · ${body.artifact.width}×${body.artifact.height}`);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [activeOutputPlan?.id, activeOutputPlan?.revision, isGenericAsset, rememberRenderArtifacts]);

  useEffect(() => {
    if (!isGenericAsset || workflowStage !== "publish" || !activeJobId) return;
    let cancelled = false;
    void fetch(`/api/video/renders?jobId=${encodeURIComponent(activeJobId)}`, { cache: "no-store" })
      .then(async (response) => response.ok ? response.json() : Promise.reject(new Error("Render history unavailable")))
      .then(async (body: {
        renders?: Array<{
          id: string;
          outputPlanId: string;
          status: string;
          updatedAt: string;
        }>;
      }) => {
        const latestByPlan = new Map<string, { id: string; updatedAt: string }>();
        for (const render of [...(body.renders ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
          if (render.status === "completed" && !latestByPlan.has(render.outputPlanId)) {
            latestByPlan.set(render.outputPlanId, render);
          }
        }
        return Promise.all([...latestByPlan.entries()].map(async ([outputPlanId, render]) => {
          const response = await fetch(`/api/video/renders/${encodeURIComponent(render.id)}`, { cache: "no-store" });
          if (!response.ok) return null;
          const detail = await response.json() as {
            artifact?: RenderArtifactValue | null;
            artifacts?: RenderArtifactValue[];
          };
          if (!detail.artifact) return null;
          return {
            outputPlanId,
            artifacts: detail.artifacts?.length ? detail.artifacts : [detail.artifact],
          };
        }));
      })
      .then((renders) => {
        if (cancelled) return;
        for (const render of renders) {
          if (render) rememberRenderArtifacts(render.outputPlanId, render.artifacts);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [activeJobId, isGenericAsset, rememberRenderArtifacts, workflowStage]);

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
  const sourceTimelineClips: TimelineClip[] = sourceSlices.map((slice, index) => ({
    id: slice.id,
    title: slice.semanticSummary,
    startMs: slice.startMs,
    endMs: slice.endMs,
    score: slice.qualityScore ?? 0,
    color: CLIP_PALETTE[index % CLIP_PALETTE.length],
    enabled: slice.enabled !== false,
  }));
  const isSourceSliceTimeline = usesStagedWorkflow && workflowStage === "slices";
  const compositionTimelineClips = compositionSegments.map((segment, index): TimelineClip => {
    const clip = activeOutputPlan?.timeline.clips.find((item) => item.id === segment.clipId);
    const visual = clips.find((item) => item.id === segment.clipId);
    return {
      id: segment.clipId,
      title: clip?.title ?? visual?.title ?? `片段 ${index + 1}`,
      startMs: segment.outputStartMs,
      endMs: segment.outputEndMs,
      score: visual?.score ?? 0,
      color: visual?.color ?? CLIP_PALETTE[index % CLIP_PALETTE.length],
      enabled: true,
    };
  });
  const timelineClips = isSourceSliceTimeline
    ? sourceTimelineClips
    : activeOutputPlan
      ? compositionTimelineClips
      : clips;
  const outputCaptions = activeOutputPlan ? narrationCaptions(activeOutputPlan) : undefined;
  const sourceEnabledClips = sourceTimelineClips.filter((clip) => clip.enabled);
  const visibleCampaignOutputs = activeCampaign?.outputs.filter((output) => !deletedOutputIds.includes(output.id)) ?? [];
  const visibleExtraOutputs = extraOutputPlans.filter((output) => !deletedOutputIds.includes(output.id));
  const outputCount = visibleCampaignOutputs.length + visibleExtraOutputs.length;
  const outputPreviewItems: OutputPreviewItem[] = [
    ...visibleCampaignOutputs.map((output, index) => {
      const firstClip = output.timeline[0];
      return {
        id: output.id,
        label: `方案 ${index + 1}`,
        title: output.angle,
        targetPlatform: platformLabel(output.targetPlatform),
        durationMs: output.timeline.reduce((sum, clip) => sum + Math.max(0, clip.endMs - clip.startMs), 0),
        clipCount: output.timeline.length,
        sourceAssetId: firstClip?.sourceAssetId ?? videoId,
        thumbnailMs: firstClip?.startMs ?? 0,
        thumbnailUrl: firstClip?.materializedSegmentId
          ? `/api/video/slice-thumbnail?segmentId=${encodeURIComponent(firstClip.materializedSegmentId)}`
          : undefined,
      };
    }),
    ...visibleExtraOutputs.map((output, index) => {
      const firstClip = output.timeline.clips.find((clip) => clip.enabled) ?? output.timeline.clips[0];
      return {
        id: output.id,
        label: `副本 ${index + 1}`,
        title: output.angle,
        targetPlatform: platformLabel(output.targetPlatform),
        durationMs: output.timeline.clips
          .filter((clip) => clip.enabled)
          .reduce((sum, clip) => sum + Math.max(0, clip.endMs - clip.startMs), 0),
        clipCount: output.timeline.clips.filter((clip) => clip.enabled).length,
        sourceAssetId: firstClip?.sourceAssetId ?? videoId,
        thumbnailMs: firstClip?.startMs ?? 0,
        thumbnailUrl: firstClip?.materializedSegmentId
          ? `/api/video/slice-thumbnail?segmentId=${encodeURIComponent(firstClip.materializedSegmentId)}`
          : undefined,
      };
    }),
  ];
  const finalRenderPreviewItems = outputPreviewItems.flatMap((item) => {
    const video = renderArtifactsByPlan[item.id]?.find((artifact) => artifact.kind === "video");
    return video
      ? [{ ...item, videoUrl: video.downloadUrl, durationMs: video.durationMs }]
      : [];
  });
  const selectOutputPreview = useCallback((outputId: string) => {
    const campaignOutput = activeCampaign?.outputs.find((output) => output.id === outputId);
    const copiedOutput = extraOutputPlans.find((output) => output.id === outputId);
    if (!campaignOutput && !copiedOutput) return;
    if (activeOutputPlan?.id === outputId) {
      setPendingOutputPreviewId(null);
      startCompositionPreview(0);
      return;
    }
    setPendingOutputPreviewId(outputId);
    if (campaignOutput) {
      void loadOutputPlan(campaignOutput);
      return;
    }
    applyLoadedOutputPlan(copiedOutput!);
  }, [activeCampaign, activeOutputPlan?.id, applyLoadedOutputPlan, extraOutputPlans, loadOutputPlan, startCompositionPreview]);

  const selectFinalRenderPreview = useCallback((outputId: string) => {
    const artifacts = renderArtifactsByPlanRef.current[outputId];
    if (!artifacts?.some((artifact) => artifact.kind === "video")) return;
    if (activeOutputPlan?.id === outputId) {
      setRenderArtifacts(artifacts);
      return;
    }
    const campaignOutput = activeCampaign?.outputs.find((output) => output.id === outputId);
    const copiedOutput = extraOutputPlans.find((output) => output.id === outputId);
    if (campaignOutput) {
      void loadOutputPlan(campaignOutput);
    } else if (copiedOutput) {
      applyLoadedOutputPlan(copiedOutput);
    }
  }, [activeCampaign, activeOutputPlan?.id, applyLoadedOutputPlan, extraOutputPlans, loadOutputPlan]);

  useEffect(() => {
    if (!pendingOutputPreviewId || activeOutputPlan?.id !== pendingOutputPreviewId || !compositionSegments.length) return;
    startCompositionPreview(0);
    setPendingOutputPreviewId(null);
  }, [activeOutputPlan?.id, compositionSegments.length, pendingOutputPreviewId, startCompositionPreview]);

  useEffect(() => () => {
    pauseCompositionVoiceovers();
  }, [activeOutputPlan?.id, pauseCompositionVoiceovers]);
  const totalEnabledSec = Math.round(
    enabledClips.reduce((sum, c) => sum + (c.endMs - c.startMs), 0) / 1000
  );
  const sourceEnabledSec = Math.round(
    sourceEnabledClips.reduce((sum, clip) => sum + (clip.endMs - clip.startMs), 0) / 1000,
  );
  const toolbarEnabledCount = isSourceSliceTimeline ? sourceEnabledClips.length : enabledClips.length;
  const toolbarEnabledSec = isSourceSliceTimeline ? sourceEnabledSec : totalEnabledSec;

  const selectedClip = timelineClips.find((clip) => clip.id === selectedClipId) ??
    timelineClips.find((clip) => clip.enabled) ??
    timelineClips[0] ??
    null;
  const activePlanClip = activeOutputPlan?.timeline.clips.find((clip) => clip.id === selectedClipId) ??
    activeOutputPlan?.timeline.clips.find((clip) => clip.enabled) ??
    activeOutputPlan?.timeline.clips[0] ??
    null;
  const canSplitActivePlanClip = Boolean(
    activePlanClip &&
    currentMs - activePlanClip.startMs >= 500 &&
    activePlanClip.endMs - currentMs >= 500,
  );
  const timelineH = 36 + 28 + 48 * 4;
  const generateLabel = "生成高光";
  const regenerateLabel = isGenericAsset ? "重新分析" : "重新生成高光";
  const showsStage = (target: VideoOpsStage) => !usesStagedWorkflow || workflowStage === target;
  const showEditingTools = !usesStagedWorkflow || workflowStage === "edit";
  const showFinalRender = usesStagedWorkflow && workflowStage === "publish";
  const showTimeline = showEditingTools || isSourceSliceTimeline;
  const finalVideoArtifact = renderArtifacts.find((artifact) => artifact.kind === "video");
  const subtitlePreviewCues = useMemo(
    () => activeOutputPlan ? narrationCaptions({ timeline: activeOutputPlan.timeline }) : [],
    [activeOutputPlan],
  );
  const activeSubtitlePreview = subtitlePreviewCues.find(
    (caption) => compositionCurrentMs >= caption.startMs && compositionCurrentMs < caption.endMs,
  );
  const activeSubtitleAppearance = activeOutputPlan?.timeline.subtitleStyle ?? {
    preset: "clean" as const,
    fontColor: "#FFFFFF",
    backgroundColor: "#000000",
    position: "bottom" as const,
    fontSize: 46,
    effect: "outline" as const,
    marginV: 72,
  };
  const subtitlePreviewEffect = activeSubtitleAppearance.effect ?? "outline";
  const subtitlePreviewStyle: React.CSSProperties = {
    color: activeSubtitleAppearance.fontColor,
    fontSize: `${Math.max(16, Math.round((activeSubtitleAppearance.fontSize ?? 46) * 0.65))}px`,
    backgroundColor: subtitlePreviewEffect === "background"
      ? activeSubtitleAppearance.backgroundColor
      : "transparent",
    textShadow: subtitlePreviewEffect === "outline"
      ? `-1px -1px 0 ${activeSubtitleAppearance.backgroundColor}, 1px -1px 0 ${activeSubtitleAppearance.backgroundColor}, -1px 1px 0 ${activeSubtitleAppearance.backgroundColor}, 1px 1px 0 ${activeSubtitleAppearance.backgroundColor}`
      : subtitlePreviewEffect === "shadow"
        ? `0 3px 6px ${activeSubtitleAppearance.backgroundColor}`
        : "none",
    ["--subtitle-preview-margin" as string]: `${Math.max(12, Math.round((activeSubtitleAppearance.marginV ?? 72) * 0.45))}px`,
  };

  return (
    <div className={`videoops-editor-root${usesStagedWorkflow ? " is-embedded" : ""}${showEditingTools ? " is-editing" : ""}${isSourceSliceTimeline ? " is-slicing" : ""}`} style={s.root}>
      <VideoEditorToolbar
        title={videoId}
        metadata={`${contentType} / ${objective} / ${targetPlatform} / ${toolbarEnabledCount} 个启用片段 / ${toolbarEnabledSec}s`}
        primaryAction={isGenericAsset && usesStagedWorkflow && workflowStage === "edit" ? (
          <button
            style={s.generateBtn}
            onClick={() => onWorkflowStageRequest?.("publish")}
            disabled={!enabledClips.length || outputSaveState === "saving"}
          >
            进入发布
          </button>
        ) : isGenericAsset && usesStagedWorkflow && workflowStage === "publish" ? (
          <button
            style={s.generateBtn}
            onClick={() => void handleRender()}
            disabled={!enabledClips.length || renderState === "saving" || outputSaveState === "saving"}
          >
            {renderState === "saving"
              ? "正在生成最终成片..."
              : finalVideoArtifact
                ? "重新生成最终成片"
                : "生成最终成片"}
          </button>
        ) : !isGenericAsset && (!usesStagedWorkflow || workflowStage === "edit") ? (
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
        ) : null}
        actions={<>
        {!isGenericAsset ? (
          <button
            style={{
              ...s.generateBtn,
              background: "rgba(120,120,140,0.18)",
              color: "#aaa",
              fontSize: 11,
              opacity: generating ? 0.4 : 1,
              cursor: generating ? "not-allowed" : "pointer"
            }}
            onClick={() => handleGenerateHighlights({ force: true })}
            disabled={generating}
            title="忽略缓存，强制重新生成高光"
          >
            {regenerateLabel}
          </button>
        ) : null}
        {!isGenericAsset && showEditingTools ? <button
          style={{
            ...s.headerSecondaryBtn,
            opacity: enabledClips.length && saveState === "idle" ? 1 : 0.45,
            cursor: enabledClips.length && saveState === "idle" ? "pointer" : "not-allowed"
          }}
          onClick={handleSave}
          disabled={!enabledClips.length || saveState !== "idle"}
        >
          {saveState === "saving" ? "保存中..." : saveState === "saved" ? "已保存" : "保存方案"}
        </button> : null}
        {!isGenericAsset && showEditingTools ? <button
          style={{
            ...s.headerSecondaryBtn,
            opacity: enabledClips.length && renderState === "idle" ? 1 : 0.45,
            cursor: enabledClips.length && renderState === "idle" ? "pointer" : "not-allowed"
          }}
          onClick={handleRender}
          disabled={!enabledClips.length || renderState === "saving"}
        >
          {renderState === "saving" ? "导出中..." : renderState === "saved" ? "已导出" : "导出 MP4"}
        </button> : null}
        </>}
      />

      <div className="videoops-editor-workspace" style={s.workspace}>
        {showEditingTools ? <VideoClipBin enabledCount={enabledClips.length} totalCount={clips.length}>
          {isGenericAsset && activeOutputPlan ? (
            <section className="videoops-output-actions" aria-label="当前输出操作">
              <div>
                <span>当前方案</span>
                <strong>{activeOutputPlan.angle}</strong>
                <small>
                  {outputSaveState === "saving" ? "自动保存中" : outputSaveState === "saved" ? "已自动保存" : outputSaveState === "error" ? "保存失败" : `修订 r${activeOutputPlan.revision}`}
                  {" · "}共 {outputCount} 个输出
                </small>
              </div>
              <details className="videoops-output-menu">
                <summary>输出操作</summary>
                <div>
                  <button type="button" disabled={outputSaveState === "saving"} onClick={() => void handleSave()}>创建版本</button>
                  <button type="button" disabled={outputSaveState === "saving"} onClick={() => void duplicateActiveOutput().catch((error) => setGenerateError(error instanceof Error ? error.message : "复制失败"))}>复制输出</button>
                  <button type="button" disabled={outputSaveState === "saving"} onClick={() => void deleteActiveOutput().catch((error) => setGenerateError(error instanceof Error ? error.message : "删除失败"))}>删除输出</button>
                </div>
                {outputVersions.length ? (
                  <div className="videoops-output-versions" aria-label="输出历史版本">
                    <span>恢复历史版本</span>
                    {outputVersions.map((version) => (
                      <button key={version.id} type="button" onClick={() => void restoreOutputVersion(version.id).catch((error) => setGenerateError(error instanceof Error ? error.message : "恢复失败"))}>
                        v{version.version} · r{version.revision}
                      </button>
                    ))}
                  </div>
                ) : null}
              </details>
            </section>
          ) : null}
          {clips.length === 0 ? (
            <div style={s.emptyState}>
              <p style={s.emptyHint}>{isGenericAsset ? "暂无剪辑候选片段" : "暂无高光片段"}</p>
              <p style={s.hintText}>
                {activeCampaign?.status === "needs_review" || latestPlan?.status === "needs_review"
                  ? "当前画像没有找到可靠的时间证据。"
                  : isGenericAsset
                    ? "当前输出没有可编辑片段，请返回运营策略调整方案后重新生成。"
                    : `点击顶部“${generateLabel}”后，候选片段会出现在这里和下方时间轴。`}
              </p>
              {!isGenericAsset && latestPlan?.status === "needs_review" ? (
                <button
                  type="button"
                  style={s.emptyAction}
                  disabled={generating}
                  onClick={() => handleGenerateHighlights({ fallbackMode: "uniform_summary" })}
                >
                  均匀摘要切片
                </button>
              ) : null}
            </div>
          ) : (
            <div style={s.clipList}>
              {clips.map((clip) => (
                <div
                  key={clip.id}
                  role="button"
                  tabIndex={0}
                  draggable={Boolean(activeOutputPlan)}
                  style={{
                    ...s.clipRow,
                    opacity: clip.enabled ? 1 : 0.42,
                    background: clip.id === selectedClipId ? "rgba(47,191,144,0.12)" : "transparent"
                  }}
                  onClick={() => handleSelectClip(clip)}
                  onDragStart={(event) => event.dataTransfer.setData("text/plain", clip.id)}
                  onDragOver={(event) => { if (activeOutputPlan) event.preventDefault(); }}
                  onDrop={(event) => {
                    if (!outputPlanRef.current) return;
                    event.preventDefault();
                    const sourceId = event.dataTransfer.getData("text/plain");
                    if (sourceId) applyOutputTimeline(reorderClip(outputPlanRef.current.timeline, sourceId, clip.id));
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      handleSelectClip(clip);
                    }
                  }}
                >
                  <span style={{ ...s.clipColorBar, background: clip.color }} />
                  <span style={s.clipMeta}>
                    <span style={s.clipTitle}>{clip.title}</span>
                    <span style={s.clipTime}>{fmtMs(clip.startMs)} - {fmtMs(clip.endMs)}</span>
                  </span>
                  <span
                    role="button"
                    tabIndex={0}
                    style={s.toggleBtn}
                    onClick={(e) => { e.stopPropagation(); toggleClip(clip.id); }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation();
                        toggleClip(clip.id);
                      }
                    }}
                    title={clip.enabled ? "禁用" : "启用"}
                  >
                    {clip.enabled ? "开" : "关"}
                  </span>
                </div>
              ))}
            </div>
          )}
          {isGenericAsset && storedClipAssets.length > 0 && (
            <section style={s.assetMemoryPanel} aria-label="已沉淀素材">
              <label style={s.label}>已沉淀素材</label>
              {storedClipAssets.slice(0, 4).map((asset) => (
                <div key={asset.id} style={s.assetMemoryCard}>
                  <strong>{asset.title}</strong>
                  <span>{asset.role} · {fmtMs(asset.startMs ?? 0)} - {fmtMs(asset.endMs ?? 0)}</span>
                  {asset.reason ? <p>{asset.reason}</p> : null}
                </div>
              ))}
            </section>
          )}
        </VideoClipBin> : null}

        <main className="videoops-editor-viewer" style={s.playerWrap} aria-label={showFinalRender ? "最终成片播放器" : "源视频播放器"}>
          {generateError && (
            <div style={s.generateError}>{generateError}</div>
          )}
          <div className={`videoops-preview-frame${showFinalRender ? " is-final-render" : ""}`} style={s.previewFrame}>
            {showFinalRender ? (
              finalVideoArtifact ? (
                <video
                  aria-label="最终成片预览"
                  controls
                  preload="metadata"
                  src={finalVideoArtifact.downloadUrl}
                  className="videoops-final-render-video"
                />
              ) : (
                <div className="videoops-final-render-empty">
                  <strong>最终成片尚未生成</strong>
                  <p>生成最终成片后，可在这里检查画面、字幕、配音和 BGM。</p>
                </div>
              )
            ) : materializedCompositionSegment && materializedCompositionMetadata ? (
              <VideoPreview
                src={materializedCompositionMetadata.playbackUrl}
                label="在线成片预览"
                title={activeOutputPlan?.timeline.clips.find((clip) => clip.id === materializedCompositionSegment.clipId)?.title ?? "已下载片段"}
                hint={`成片 ${fmtMs(materializedCompositionSegment.outputStartMs)}-${fmtMs(materializedCompositionSegment.outputEndMs)}`}
                videoRef={videoRef}
                standbyVideoRef={standbyVideoRef}
                activeVideoSlot={activeVideoSlot}
                onTimeUpdate={(localMs) => {
                  const sourceMs = Math.max(
                    materializedCompositionSegment.sourceStartMs,
                    Math.min(
                      materializedCompositionSegment.sourceEndMs,
                      materializedCompositionMetadata.sourceStartMs + localMs,
                    ),
                  );
                  setCurrentMs(sourceMs);
                  const outputMs = sourcePositionToComposition(
                    compositionSegments,
                    materializedCompositionSegment.clipId,
                    sourceMs,
                  ) ?? materializedCompositionSegment.outputStartMs;
                  compositionCurrentMsRef.current = outputMs;
                  setCompositionCurrentMs(outputMs);
                  syncCompositionVoiceover(outputMs, compositionPlaying);

                  const localEndMs = materializedLocalTime(
                    materializedCompositionSegment.sourceEndMs,
                    materializedCompositionMetadata.sourceStartMs,
                    materializedCompositionMetadata.sourceEndMs,
                  );
                  if (localMs < localEndMs) return;
                  const nextIndex = (materializedCompositionIndex ?? 0) + 1;
                  const next = compositionSegments[nextIndex];
                  if (!next) {
                    compositionCurrentMsRef.current = materializedCompositionSegment.outputEndMs;
                    setCompositionCurrentMs(materializedCompositionSegment.outputEndMs);
                    stopCompositionPreview();
                    return;
                  }
                  const nextMetadata = next.materializedSegmentId
                    ? materializedSegmentMetadata[next.materializedSegmentId]
                    : null;
                  if (!nextMetadata) {
                    setGenerateError("下一个在线片段不可预览，请重新下载后重试。");
                    stopCompositionPreview();
                    return;
                  }
                  materializedSeekSourceMsRef.current = next.sourceStartMs;
                  setMaterializedCompositionIndex(nextIndex);
                  setMaterializedSeekVersion((version) => version + 1);
                  setSelectedClipId(next.clipId);
                  compositionCurrentMsRef.current = next.outputStartMs;
                  setCompositionCurrentMs(next.outputStartMs);
                  syncCompositionVoiceover(next.outputStartMs, compositionPlaying);
                }}
              />
            ) : selectedMaterializedPreview ? (
              <VideoPreview
                src={selectedMaterializedPreview.playbackUrl}
                label="在线切片预览"
                title={sourceSlices.find((slice) => slice.id === selectedClipId)?.semanticSummary ?? "已下载片段"}
                hint={`源视频 ${fmtMs(selectedMaterializedPreview.sourceStartMs)}-${fmtMs(selectedMaterializedPreview.sourceEndMs)}`}
                videoRef={videoRef}
                standbyVideoRef={standbyVideoRef}
                activeVideoSlot={activeVideoSlot}
                onTimeUpdate={(localMs) => {
                  const boundedLocalMs = Math.min(localMs, selectedMaterializedPreview.durationMs);
                  setCurrentMs(Math.min(
                    selectedMaterializedPreview.sourceEndMs,
                    selectedMaterializedPreview.sourceStartMs + boundedLocalMs,
                  ));
                  if (localMs >= selectedMaterializedPreview.durationMs) {
                    videoRef.current?.pause();
                  }
                }}
              />
            ) : isYoutubeSource ? (
              <div ref={containerRef} style={s.playerContainer} />
            ) : assetPreview ? (
              assetPreview.playbackKind === "iframe" ? (
                <iframe
                  title={videoId}
                  src={assetPreview.url}
                  style={s.assetIframe}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                />
              ) : (
                <VideoPreview
                  src={assetPreview.url}
                  label="视频预览"
                  title={videoId}
                  videoRef={videoRef}
                  standbyVideoRef={standbyVideoRef}
                  activeVideoSlot={activeVideoSlot}
                  onTimeUpdate={setCurrentMs}
                  onPause={() => {
                    if (compositionPlaybackRef.current && !compositionSwitchingVideoRef.current) {
                      stopCompositionPreview();
                    }
                  }}
                />
              )
            ) : (
              <div style={s.assetPreview}>
                <span style={s.assetPreviewLabel}>
                  {sourceMode === "video-asset" ? "通用视频资产" : "本地视频资产"}
                </span>
                <strong style={s.assetPreviewTitle}>{videoId}</strong>
                <p style={s.assetPreviewHint}>
                  当前页面按 VideoOps 资产处理。内容类型：{contentType} / 目标：{objective} / 平台：{targetPlatform}
                </p>
              </div>
            )}
            {showEditingTools && activeSubtitlePreview ? (
              <div
                aria-label="字幕实时预览"
                className={`videoops-subtitle-preview is-${activeSubtitleAppearance.position}`}
                style={subtitlePreviewStyle}
              >
                {activeSubtitlePreview.text}
              </div>
            ) : null}
          </div>
          {showFinalRender && finalRenderPreviewItems.length ? (
            <OutputPreviewStrip
              mode="renders"
              items={finalRenderPreviewItems}
              activeId={activeOutputPlan?.id}
              onSelect={selectFinalRenderPreview}
            />
          ) : null}
          {!showFinalRender ? activeOutputPlan?.timeline.narration
            .filter((item) => item.voiceover?.status === "ready")
            .map((item) => (
              <audio
                key={`${activeOutputPlan.id}:${item.id}:${item.voiceover?.artifactId ?? ""}`}
                data-composition-voiceover={item.id}
                preload="auto"
                src={`/api/video/output-plans/${encodeURIComponent(activeOutputPlan.id)}/voiceover/${encodeURIComponent(item.id)}`}
                ref={(element) => {
                  if (element) compositionVoiceoverRefs.current.set(item.id, element);
                  else compositionVoiceoverRefs.current.delete(item.id);
                }}
              />
            )) : null}
          {isGenericAsset && showEditingTools && outputPreviewItems.length ? (
            <OutputPreviewStrip
              items={outputPreviewItems}
              activeId={selectedOutputId}
              playing={compositionPlaying}
              onSelect={selectOutputPreview}
            />
          ) : null}
        </main>

        <VideoEditorInspector
          editing={showEditingTools}
          campaignMode={isGenericAsset}
          renderPanel={(tab) => <fieldset
            disabled={languageSwitchBusy}
            aria-busy={languageSwitchBusy}
            style={{ border: 0, margin: 0, minWidth: 0, padding: 0 }}
          ><VideoEditorOutputPanel
            tab={tab}
            plan={activeOutputPlan}
            subtitleText={subtitleText}
            subtitleStyle={subtitleStyle}
            narrationText={narrationText}
            bgmUrl={bgmUrl}
            bgmVolume={bgmVolume}
            aspectRatio={aspectRatio}
            subtitleMode={subtitleMode}
            onSubtitleTextChange={setSubtitleText}
            onSubtitleStyleChange={(value) => {
              setSubtitleStyle(value);
              if (outputPlanRef.current) {
                applyOutputTimeline({
                  ...outputPlanRef.current.timeline,
                  subtitleStyle: {
                    ...(outputPlanRef.current.timeline.subtitleStyle ?? {
                      fontColor: "#FFFFFF",
                      backgroundColor: "#000000",
                      position: "bottom" as const,
                    }),
                    preset: value,
                  },
                });
              }
            }}
            onAddSubtitle={addOutputSubtitle}
            onUpdateSubtitle={(id, text) => applyOutputTimeline(updateSubtitle(outputPlanRef.current!.timeline, id, { text }))}
            onDeleteSubtitle={(id) => applyOutputTimeline(deleteSubtitle(outputPlanRef.current!.timeline, id))}
            onNarrationTextChange={setNarrationText}
            onAddNarration={addOutputNarration}
            onUpdateNarration={(id, text) => applyOutputTimeline(
              updateNarration(outputPlanRef.current!.timeline, id, { text }),
            )}
            onDeleteNarration={(id) => applyOutputTimeline(deleteNarration(outputPlanRef.current!.timeline, id))}
            onVoiceoverVolumeChange={(value) => applyOutputTimeline(updateAudio(outputPlanRef.current!.timeline, { voiceoverVolume: value }))}
            onVoiceoverModeChange={changeVoiceoverMode}
            onLanguageChange={(value) => void switchOutputLanguage(value)}
            languageSwitchBusy={languageSwitchBusy}
            onVoiceSettingsChange={(value) => {
              const current = outputPlanRef.current!;
              applyOutputTimeline({
                ...updateAudio(current.timeline, { voice: value }),
                narration: current.timeline.narration.map((item) => ({ ...item, voiceover: { status: "queued" as const } })),
              });
            }}
            onRetryNarrationVoiceover={retryNarrationVoiceover}
            onRetryAllVoiceovers={retryAllNarrationVoiceovers}
            onRewriteNarration={() => void rewriteNarration()}
            narrationRewriteBusy={narrationRewriteBusy}
            onSubtitleAppearanceChange={(value) => applyOutputTimeline({ ...outputPlanRef.current!.timeline, subtitleStyle: value })}
            onBgmUrlChange={setBgmUrl}
            onApplyBgm={applyBgm}
            onRemoveBgm={removeBgm}
            onOriginalVolumeChange={(value) => applyOutputTimeline(updateAudio(outputPlanRef.current!.timeline, { originalVolume: value }))}
            onBgmVolumeChange={(value) => {
              setBgmVolume(value);
              const current = outputPlanRef.current;
              if (current?.timeline.audio.bgm) {
                applyOutputTimeline(updateAudio(current.timeline, {
                  bgm: { ...current.timeline.audio.bgm, volume: value },
                }));
              }
            }}
            onAspectRatioChange={(value) => { setAspectRatio(value); if (outputPlanRef.current) applyOutputDelivery({ ...outputPlanRef.current.delivery, aspectRatio: value }); }}
            onSubtitleModeChange={(value) => { setSubtitleMode(value); if (outputPlanRef.current) applyOutputDelivery({ ...outputPlanRef.current.delivery, subtitleMode: value }); }}
          /></fieldset>}
        >
          {isGenericAsset && showsStage("publish") && activeOutputPlan ? (
            <>
              <section className="videoops-property-panel videoops-final-review-panel" aria-label="最终成片">
                <div className="videoops-property-heading">
                  <span>最终成片</span>
                  <strong>{finalVideoArtifact ? "已生成，可预览" : "等待生成"}</strong>
                  <small>发布前检查画面、字幕、配音和 BGM。</small>
                </div>
                {renderState === "saving" && renderProgress ? (
                  <div className="videoops-final-render-progress">
                    <div>
                      <span>{renderProgressLabel(renderProgress.stage)}</span>
                      <strong>{Math.round(Math.max(0, Math.min(1, renderProgress.progress)) * 100)}%</strong>
                    </div>
                    <progress
                      aria-label="最终成片生成进度"
                      max={100}
                      value={Math.round(Math.max(0, Math.min(1, renderProgress.progress)) * 100)}
                    />
                  </div>
                ) : null}
                {finalVideoArtifact ? (
                  <div className="videoops-final-render-facts">
                    <div><span>画面</span><strong>{finalVideoArtifact.width}×{finalVideoArtifact.height}</strong></div>
                    <div><span>时长</span><strong>{Math.round(finalVideoArtifact.durationMs / 100) / 10}s</strong></div>
                    <div><span>大小</span><strong>{Math.max(0.1, finalVideoArtifact.sizeBytes / 1024 / 1024).toFixed(1)} MB</strong></div>
                  </div>
                ) : null}
                {renderMessage ? <p>{renderMessage}</p> : null}
                <div className="videoops-property-actions">
                  <button type="button" onClick={() => onWorkflowStageRequest?.("edit")}>
                    返回成片编辑
                  </button>
                </div>
              </section>
              <VideoPublicationPanel
                plan={activeOutputPlan}
                artifacts={renderArtifacts}
                publicationGenerationBusy={publicationGenerationBusy}
                onDeliveryChange={applyOutputDelivery}
                onRegeneratePublication={() => void regeneratePublication()}
              />
            </>
          ) : null}
          {isGenericAsset && showEditingTools ? (
            <section className="videoops-property-panel" aria-label="片段设置">
              {activePlanClip ? (
                <>
                  <div className="videoops-property-heading">
                    <span>当前片段</span>
                    <strong>{activePlanClip.title}</strong>
                    <small>{fmtMs(activePlanClip.startMs)} - {fmtMs(activePlanClip.endMs)}</small>
                  </div>
                  <div className="videoops-property-summary">
                    <span>{activePlanClip.role}</span>
                    <span>{activePlanClip.evidenceIds.length} 条证据</span>
                  </div>
                  {activePlanClip.reason ? <p>{activePlanClip.reason}</p> : null}
                  <p>使用下方时间轴裁切、排序、切割或删除当前片段。</p>
                </>
              ) : (
                <div className="videoops-inspector-empty">
                  <strong>未选择片段</strong>
                  <p>从左侧素材列表或时间轴选择一个片段。</p>
                </div>
              )}
            </section>
          ) : null}
          {isGenericAsset && showsStage("source_context") ? (
            <SourceContextPanel
              jobId={activeJobId}
              assetId={videoId}
              hasAnalysis={Boolean(activeAnalysisId)}
              busy={generating || analysisState === "running"}
              onStartAnalysis={({ researchMode, depth }) => {
                onWorkflowStageRequest?.("analysis");
                setGenerating(true);
                setGenerateError(null);
                void analyzeVideoAsset(Boolean(activeAnalysisId), researchMode, depth)
                  .catch((error) => setGenerateError(error instanceof Error ? error.message : "视频分析失败"))
                  .finally(() => setGenerating(false));
              }}
            />
          ) : null}
          {isGenericAsset && showsStage("analysis") ? (
            <section className="videoops-editor-analysis" style={s.analysisPanel} aria-label="内容理解进度">
              <div style={s.analysisPanelHeading}>
                <div>
                  <span style={s.analysisEyebrow}>内容理解</span>
                  <strong>分析进度与日志</strong>
                </div>
                {analysisState !== "running" ? (
                  <button
                    type="button"
                    style={s.miniBtn}
                    onClick={() => void handleGenerateHighlights(activeAnalysisId
                      ? { force: true, depth: getAnalysisDepth(analysisBundle?.analysisPolicyVersion) }
                      : undefined)}
                    disabled={generating}
                  >
                    {activeAnalysisId ? "重新分析" : "开始分析"}
                  </button>
                ) : null}
              </div>
              <VideoAnalysisProgress
                state={analysisState}
                assetId={videoId}
                startedAt={analysisStartedAt}
                bundle={analysisBundle}
                errorMessage={analysisState === "error" ? generateError ?? undefined : undefined}
                onRetry={() => {
                  setGenerating(true);
                  setGenerateError(null);
                  void analyzeVideoAsset(false)
                    .catch((error) => setGenerateError(error instanceof Error ? error.message : "视频分析失败"))
                    .finally(() => setGenerating(false));
                }}
              />
              {activeAnalysisId ? (
                <AnalysisConfirmationPanel
                  analysisId={activeAnalysisId}
                  analysisBundle={analysisBundle}
                  onConfirmationChange={handleConfirmationChange}
                  onConfirmed={() => onWorkflowStageRequest?.("portrait")}
                />
              ) : null}
            </section>
          ) : null}
          {!isGenericAsset ? <section style={s.tabSection}>
            <div style={s.panelHeader}>
              <strong>方案设置</strong>
              <span>{latestPlan?.id ? "已生成" : "未生成"}</span>
            </div>
            <div style={s.statRow}>
              <span style={s.statLabel}>预计时长</span>
              <span style={s.statVal}>{totalEnabledSec}s</span>
            </div>
            <div style={s.statRow}>
              <span style={s.statLabel}>历史方案</span>
              <span style={s.statVal}>{isGenericAsset ? campaigns.length : storedPlans.length}</span>
            </div>
            {!isGenericAsset ? (
              <>
                <label style={s.label}>关键词定向</label>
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
              </>
            ) : null}
            {!isGenericAsset && (
              <div style={s.savedHighlights}>
                <div style={s.inlineHeader}>
                  <label style={s.label}>已保存高光</label>
                  <button style={s.miniBtn} onClick={loadKeywordHistory} disabled={loadingHistory}>
                    {loadingHistory ? "..." : "刷新"}
                  </button>
                </div>
                {keywordSessions.length === 0 ? (
                  <p style={s.emptyHint}>暂无保存记录</p>
                ) : (() => {
                  const kwSessions = keywordSessions.filter((session) => session.keywords);
                  const defaultSessions = keywordSessions.filter((session) => !session.keywords);
                  return (
                    <select
                      style={{ ...s.input, cursor: "pointer" }}
                      value=""
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        if (val.startsWith("session:")) {
                          const id = val.slice("session:".length);
                          const session = keywordSessions.find((item) => item.id === id);
                          if (session) setClips(applyPalette(session.items));
                        } else if (val.startsWith("item:")) {
                          const [, id, idxStr] = val.split(":");
                          const session = keywordSessions.find((item) => item.id === id);
                          const item = session?.items[Number(idxStr)];
                          if (item) setClips(applyPalette([item]));
                        }
                      }}
                    >
                      <option value="" disabled>选择高光记录</option>
                      {kwSessions.length > 0 && (
                        <optgroup label="关键词生成">
                          {kwSessions.map((session) => (
                            <option key={session.id} value={`session:${session.id}`}>
                              {session.keywords} ({session.itemCount})
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {defaultSessions.length > 0 && (
                        <optgroup label="默认生成">
                          {defaultSessions.map((session) => (
                            <option key={session.id} value={`session:${session.id}`}>
                              默认生成 ({session.itemCount})
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  );
                })()}
              </div>
            )}
          </section> : null}

          {isGenericAsset ? (
            <>
              {entityConfirmed && showsStage("portrait") ? (
                <VideoPortraitPanel
                  jobId={activeJobId}
                  analysisId={activeAnalysisId}
                  onStatusChange={handlePortraitStatusChange}
                  onSlicesCreated={(next) => {
                    setSourceSlices(next);
                    setMaterializedSlicePreviews({});
                    setSlicesReady(false);
                    setSliceRestoreState({ loading: false, error: null });
                  }}
                  onRequestStage={(stage) => onWorkflowStageRequest?.(stage)}
                  onSelectRange={(range) => {
                    if (range.sourceAssetId === videoId) handleSeek(range.startMs);
                  }}
                />
              ) : null}
              {activePortrait?.status === "confirmed" && showsStage("slices") ? (
                <VideoSlicePanel
                  jobId={activeJobId}
                  portraitId={activePortrait.id}
                  slices={sourceSlices}
                  loading={sliceRestoreState.loading}
                  loadError={sliceRestoreState.error}
                  selectedSliceId={selectedClipId ?? undefined}
                  requiresMaterialization={assetInputType === "url"}
                  onSourceUploaded={() => setAssetInputType("upload")}
                  onReadyChange={setSlicesReady}
                  onSlicesChange={(next) => {
                    setSourceSlices(next);
                    setSliceRestoreState({ loading: false, error: null });
                  }}
                  onMaterializedPreviewsChange={setMaterializedSlicePreviews}
                  onSelectSlice={(sliceId, preview) => {
                    const clip = sourceTimelineClips.find((candidate) => candidate.id === sliceId);
                    if (!clip) return;
                    handleSelectSourceClip(clip, preview);
                  }}
                  onContinue={() => onWorkflowStageRequest?.("campaign")}
                  onSelectRange={(range) => {
                    if (range.sourceAssetId === videoId) handleSeek(range.startMs);
                  }}
                />
              ) : null}
              {(!usesStagedWorkflow || slicesReady) && activePortrait?.status === "confirmed" && showsStage("campaign") ? (
                <>
                  <BriefPanel
                    jobId={activeJobId}
                    portrait={activePortrait}
                    objective={objective}
                    targetPlatform={targetPlatform}
                    selectedSliceCount={sourceSlices.filter((slice) => slice.enabled !== false).length}
                    selectedDurationMs={sourceSlices
                      .filter((slice) => slice.enabled !== false)
                      .reduce((sum, slice) => sum + Math.max(0, slice.endMs - slice.startMs), 0)}
                    slices={sourceSlices
                      .filter((slice) => slice.enabled !== false)
                      .map((slice) => {
                        const preview = materializedSlicePreviews[slice.id];
                        return preview ? {
                          ...slice,
                          thumbnailUrl: preview.thumbnailUrl,
                          materializedPreview: preview,
                        } : slice;
                      })}
                    selectedSliceId={selectedClipId ?? undefined}
                    onSelectSlice={(slice) => {
                      const clip = sourceTimelineClips.find((candidate) => candidate.id === slice.id);
                      if (clip) handleSelectSourceClip(clip, slice.materializedPreview);
                    }}
                    onStatusChange={handleBriefStatusChange}
                    onGeneratePlan={generateConfirmedCampaign}
                  />
                </>
              ) : null}
            </>
          ) : null}

        </VideoEditorInspector>
      </div>

      {isSourceSliceTimeline ? (
        <section
          className="videoops-editor-timeline is-source-slices"
          aria-label="源片段时间轴"
          style={{ height: 160, flexShrink: 0 }}
        >
          <SourceSliceTimeline
            durationMs={durationMs}
            currentMs={currentMs}
            clips={sourceEnabledClips}
            selectedClipId={selectedClip?.id}
            zoom={timelineZoom}
            onZoomChange={setTimelineZoom}
            onSeek={handleSeek}
            onSelectClip={handleSelectClip}
            onUpdateClip={updateSourceSliceRange}
            onCommitClip={commitSourceSliceRange}
          />
        </section>
      ) : showTimeline ? (
        <section className="videoops-editor-timeline" aria-label="多轨时间轴" style={{ height: timelineH, flexShrink: 0 }}>
          <EditorTimeline
            durationMs={activeOutputPlan ? compositionDurationMs : durationMs}
            currentMs={activeOutputPlan ? compositionCurrentMs : currentMs}
            clips={timelineClips}
            bgm={bgmTrack}
            subtitles={outputCaptions}
            narration={activeOutputPlan?.timeline.narration}
            selectedClipId={selectedClipId}
            zoom={timelineZoom}
            playing={compositionPlaying}
            canSplit={Boolean(activeOutputPlan) && canSplitActivePlanClip}
            canDelete={Boolean(activeOutputPlan && activePlanClip)}
            canUndo={Boolean(activeOutputPlan && undoRef.current.length)}
            canRedo={Boolean(activeOutputPlan && redoRef.current.length)}
            onZoomChange={setTimelineZoom}
            onTogglePlayback={activeOutputPlan ? () => {
              if (compositionPlaying) {
                stopCompositionPreview();
                return;
              }
              startCompositionPreview(compositionCurrentMs >= compositionDurationMs ? 0 : compositionCurrentMs);
            } : undefined}
            onSplitClip={activeOutputPlan ? splitSelectedClip : undefined}
            onDeleteClip={activeOutputPlan ? deleteSelectedClip : undefined}
            onUndo={activeOutputPlan ? undoOutputEdit : undefined}
            onRedo={activeOutputPlan ? redoOutputEdit : undefined}
            onMoveClip={activeOutputPlan ? moveOutputClip : undefined}
            onReorderClip={activeOutputPlan ? reorderOutputClip : undefined}
            onSeek={activeOutputPlan ? handleCompositionSeek : handleSeek}
            onSelectClip={activeOutputPlan ? (clip) => startCompositionPreview(clip.startMs) : handleSelectClip}
            onUpdateClip={activeOutputPlan ? updateCompositionClipRange : updateClipRange}
            onUpdateBgm={updateBgmRange}
          />
        </section>
      ) : null}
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
    background: "#0b0e11",
    color: "#edf1f4",
    fontFamily: "inherit",
    overflow: "hidden"
  },
  header: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    padding: "0 16px",
    background: "#14181c",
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
  headerMeta: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: 3
  },
  headerTitle: {
    fontSize: 13,
    color: "rgba(255,255,255,0.76)",
    fontFamily: "monospace",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap"
  },
  headerSub: {
    fontSize: 11,
    color: "rgba(255,255,255,0.36)",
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
    background: "#2fbf90",
    border: "none",
    borderRadius: 6,
    fontFamily: "inherit"
  },
  headerSecondaryBtn: {
    height: 32,
    padding: "0 12px",
    fontSize: 12,
    fontWeight: 600,
    color: "rgba(255,255,255,0.72)",
    background: "rgba(255,255,255,0.06)",
    border: "1px solid rgba(255,255,255,0.12)",
    borderRadius: 6,
    fontFamily: "inherit"
  },
  workspace: {
    flex: 1,
    display: "flex",
    overflow: "hidden",
    minHeight: 0
  },
  leftPanel: {
    width: 300,
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    background: "#15100d",
    borderRight: "1px solid rgba(255,255,255,0.07)",
    overflow: "auto"
  },
  panelHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    padding: "12px 14px",
    borderBottom: "1px solid rgba(255,255,255,0.07)",
    color: "rgba(255,255,255,0.78)",
    fontSize: 13
  },
  playerWrap: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    background: "#080a0d",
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
    maxWidth: 760,
    aspectRatio: "16/9"
  },
  previewFrame: {
    width: "calc(100% - 64px)",
    maxWidth: 820,
    maxHeight: "calc(100% - 88px)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center"
  },
  assetIframe: {
    width: "100%",
    maxWidth: 760,
    aspectRatio: "16/9",
    border: "none",
    borderRadius: 14,
    background: "#000"
  },
  previewFooter: {
    width: "calc(100% - 64px)",
    maxWidth: 820,
    marginTop: 14,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    padding: "10px 12px",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 8,
    background: "rgba(255,255,255,0.04)"
  },
  previewLabel: {
    display: "block",
    marginBottom: 3,
    color: "rgba(255,255,255,0.36)",
    fontSize: 11
  },
  previewTitle: {
    display: "block",
    maxWidth: 520,
    color: "rgba(255,255,255,0.82)",
    fontSize: 13,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap"
  },
  previewTime: {
    color: "rgba(255,255,255,0.62)",
    fontFamily: "monospace",
    fontSize: 13,
    flexShrink: 0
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
    background: "#11161a",
    textAlign: "center"
  },
  assetPreviewLabel: {
    padding: "4px 9px",
    borderRadius: 999,
    background: "rgba(47,191,144,0.14)",
    color: "#77ddb9",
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
    width: 460,
    maxWidth: "38vw",
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    background: "#18120f",
    borderLeft: "1px solid rgba(255,255,255,0.07)",
    overflow: "auto"
  },
  analysisPanel: {
    display: "grid",
    gap: 10,
    padding: 12,
    borderBottom: "1px solid rgba(255,255,255,0.07)",
  },
  analysisPanelHeading: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    color: "rgba(255,255,255,0.76)",
    fontSize: 12,
  },
  analysisEyebrow: {
    display: "block",
    marginBottom: 3,
    color: "rgba(255,255,255,0.38)",
    fontSize: 10,
  },
  clipList: {
    display: "flex",
    flexDirection: "column"
  },
  clipRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "9px 12px",
    cursor: "pointer",
    borderBottom: "1px solid rgba(255,255,255,0.04)",
    transition: "background 0.1s",
    textAlign: "left"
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
    width: 32,
    height: 22,
    border: "1px solid rgba(255,255,255,0.15)",
    borderRadius: 4,
    background: "none",
    color: "rgba(255,255,255,0.45)",
    fontSize: 10,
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
  emptyAction: {
    border: "1px solid rgba(255,255,255,0.18)",
    borderRadius: 4,
    background: "rgba(255,255,255,0.08)",
    color: "rgba(255,255,255,0.78)",
    padding: "7px 10px",
    cursor: "pointer",
    fontSize: 12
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
    gap: 10,
    padding: 14,
    borderBottom: "1px solid rgba(255,255,255,0.07)"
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
  inlineActions: {
    display: "grid",
    gridTemplateColumns: "1fr 86px",
    gap: 8
  },
  editActions: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    marginLeft: "auto"
  },
  saveIndicator: {
    minWidth: 72,
    fontSize: 10,
    color: "rgba(255,255,255,0.38)",
    textAlign: "right"
  },
  subtitleRow: {
    display: "grid",
    gridTemplateColumns: "1fr auto",
    gap: 6
  },
  fieldLabel: {
    display: "grid",
    gap: 4,
    fontSize: 11,
    color: "rgba(255,255,255,0.46)"
  },
  grid2: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: 6
  },
  inlineHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8
  },
  miniBtn: {
    height: 24,
    padding: "0 9px",
    border: "1px solid rgba(255,255,255,0.12)",
    borderRadius: 5,
    background: "rgba(255,255,255,0.04)",
    color: "rgba(255,255,255,0.46)",
    fontSize: 11,
    cursor: "pointer"
  },
  savedHighlights: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    paddingTop: 8,
    borderTop: "1px solid rgba(255,255,255,0.07)"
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
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "rgba(255,255,255,0.12)",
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
  },
  outputSummary: {
    display: "flex",
    flexDirection: "column",
    gap: 5,
    padding: 9,
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 5,
    color: "rgba(255,255,255,0.58)",
    fontSize: 11,
    lineHeight: 1.45
  }
};
