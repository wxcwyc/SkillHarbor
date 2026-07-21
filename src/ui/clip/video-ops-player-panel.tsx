import React from "react";
import { VideoPreview } from "./video-preview";
import { YoutubePlayer } from "../youtube/youtube-player";

export type VideoOpsPreview = { kind: "video" | "youtube"; src: string };

export function VideoOpsPlayerPanel(props: {
  preview?: VideoOpsPreview | null;
  videoRef?: React.RefObject<HTMLVideoElement | null>;
  youtubeStartAt?: number;
  youtubeAutoplay?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <section className="videoops-player-panel" aria-label="视频预览">
      <div className="videoops-panel-header">
        <p className="videoops-panel-label">Viewer</p>
        <span>源视频</span>
      </div>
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
