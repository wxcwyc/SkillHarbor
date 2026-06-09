import React from "react";

import { LocalVideoWorkspace } from "../../../src/ui/clip/local-video-workspace";
import { VideoEditor } from "../../../src/ui/clip/video-editor";
import { SignalDeck } from "../../../src/ui/signal-deck";
import { VideoWorkspace } from "../../../src/ui/youtube/video-workspace";
import { loadYoutubeVideoPageModel } from "../../../src/youtube/view-model";

export const runtime = "nodejs";

type Props = {
  params: Promise<{ videoId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function shouldUseLegacyClipEditor(videoId: string) {
  return videoId.startsWith("video_asset_");
}

export default async function ClipEditorPage({ params, searchParams }: Props) {
  const [{ videoId: encodedVideoId }, sp] = await Promise.all([params, searchParams]);
  const videoId = decodeURIComponent(encodedVideoId);
  if (videoId.startsWith("local:")) {
    return (
      <SignalDeck
        eyebrow="VideoOps · Local"
        title="本地视频运营剪辑"
        lede="本地上传视频直接生成高光、配置片段组合、BGM、画幅与发布目标。"
      >
        <LocalVideoWorkspace videoId={videoId} />
      </SignalDeck>
    );
  }

  if (!shouldUseLegacyClipEditor(videoId)) {
    const model = await loadYoutubeVideoPageModel(videoId);
    return (
      <SignalDeck
        eyebrow="VideoOps · YouTube"
        title="视频运营分析"
        lede="小窗播放保留上下文，主体空间用于摘要、字幕、搜索、高光和剪辑决策。"
      >
        <VideoWorkspace model={model} />
      </SignalDeck>
    );
  }

  const keywords = typeof sp.keywords === "string" ? sp.keywords : undefined;
  const game = typeof sp.game === "string" ? sp.game : undefined;
  const contentType = typeof sp.contentType === "string" ? sp.contentType : game;
  const objective = typeof sp.objective === "string" ? sp.objective : undefined;
  const targetPlatform = typeof sp.targetPlatform === "string" ? sp.targetPlatform : undefined;
  return (
    <VideoEditor
      videoId={videoId}
      initialKeywords={keywords}
      initialGame={contentType}
      initialObjective={objective}
      initialTargetPlatform={targetPlatform}
    />
  );
}
