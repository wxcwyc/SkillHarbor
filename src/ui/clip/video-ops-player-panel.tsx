import React from "react";
import { VideoPreview } from "./video-preview";
import { YoutubePlayer } from "../youtube/youtube-player";

export type VideoOpsPreview = { kind: "video" | "youtube"; src: string };

export type VideoOpsPlayerSource = {
  id: string;
  title?: string;
  source?: string;
  metadataStatus?: string;
  transcriptStatus?: string;
  mediaStatus?: string;
};

const SOURCE_LABELS: Record<string, string> = {
  youtube: "YouTube",
  bilibili: "B站",
  douyin: "抖音",
  tiktok: "TikTok",
  xiaohongshu: "小红书",
  local: "本地",
};

function sourceLabel(source?: string) {
  if (!source) return "未知来源";
  return SOURCE_LABELS[source.toLowerCase()] ?? source;
}

function availabilityLabel(kind: "metadata" | "transcript" | "media", status?: string) {
  const ready = status === "ready";
  if (kind === "metadata") return ready ? "元数据可用" : "元数据不可用";
  if (kind === "transcript") return ready ? "字幕可用" : "字幕不可用";
  return ready ? "媒体可用" : "媒体不可用";
}

export function VideoOpsPlayerPanel(props: {
  preview?: VideoOpsPreview | null;
  videoRef?: React.RefObject<HTMLVideoElement | null>;
  youtubeStartAt?: number;
  youtubeAutoplay?: boolean;
  source?: VideoOpsPlayerSource | null;
  sources?: VideoOpsPlayerSource[];
  onSourceChange?: (assetId: string) => void;
  children?: React.ReactNode;
}) {
  const source = props.source;
  const sources = props.sources ?? [];

  return (
    <section className="videoops-player-panel" aria-label="视频预览">
      <header className="videoops-source-header">
        <div className="videoops-source-heading">
          <p className="videoops-panel-label">源视频</p>
          <strong className="videoops-source-title">{source?.title ?? source?.id ?? "等待来源"}</strong>
          {source ? <span className="videoops-source-id">{source.id}</span> : null}
        </div>
        {source ? (
          <div className="videoops-source-controls">
            {sources.length > 1 ? (
              <select
                aria-label="源视频素材"
                className="videoops-source-select"
                value={source.id}
                onChange={(event) => props.onSourceChange?.(event.target.value)}
              >
                {sources.map((item) => <option key={item.id} value={item.id}>{item.title ?? item.id}</option>)}
              </select>
            ) : null}
            <div className="videoops-source-statuses" aria-label="来源能力">
              <span className="videoops-source-platform">{sourceLabel(source.source)}</span>
              <span>{availabilityLabel("metadata", source.metadataStatus)}</span>
              <span>{availabilityLabel("transcript", source.transcriptStatus)}</span>
              <span>{availabilityLabel("media", source.mediaStatus)}</span>
            </div>
          </div>
        ) : null}
      </header>
      <div className="videoops-player-stage">
        {props.children ? props.children : props.preview?.kind === "youtube" ? (
          <YoutubePlayer
            key={`${props.youtubeStartAt ?? 0}:${props.youtubeAutoplay ?? false}`}
            videoId={props.preview.src}
            startAtSec={props.youtubeStartAt ?? 0}
            autoplay={props.youtubeAutoplay ?? false}
          />
        ) : props.preview?.kind === "video" ? (
          <VideoPreview src={props.preview.src} label="视频画像预览" title="当前源视频" videoRef={props.videoRef} />
        ) : (
          <p className="videoops-player-empty">正在准备视频预览…</p>
        )}
      </div>
    </section>
  );
}
