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
      eyebrow="YouTube"
      title="视频详情"
      lede="先看播放器、短摘要和字幕，再决定是否继续翻译或生成高光。"
    >
      <VideoWorkspace model={model} />
    </SignalDeck>
  );
}
