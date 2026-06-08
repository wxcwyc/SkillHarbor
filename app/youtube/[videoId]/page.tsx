import React from "react";

import { SignalDeck } from "../../../src/ui/signal-deck";
import { VideoWorkspace } from "../../../src/ui/youtube/video-workspace";
import { loadYoutubeVideoPageModel } from "../../../src/youtube/view-model";

export const runtime = "nodejs";

type YoutubeVideoPageProps = {
  params: Promise<{
    videoId: string;
  }>;
};

export default async function YoutubeVideoPage({ params }: YoutubeVideoPageProps) {
  const { videoId } = await params;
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
