import React from "react";
import { redirect } from "next/navigation";

import { findVideoAssetBySourceAndPlatformVideoId } from "../../../src/video/asset-store";
import { ingestVideoUrl } from "../../../src/video/ingest";
import { LocalVideoWorkspace } from "../../../src/ui/clip/local-video-workspace";
import { VideoEditor } from "../../../src/ui/clip/video-editor";
import { SignalDeck } from "../../../src/ui/signal-deck";

export const runtime = "nodejs";

type Props = {
  params: Promise<{ videoId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function isVideoAssetEditorPath(videoId: string) {
  return videoId.startsWith("video_asset_");
}

function buildClipRedirectPath(
  assetId: string,
  searchParams: Record<string, string | string[] | undefined>,
) {
  const nextSearchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (typeof value === "string") {
      nextSearchParams.set(key, value);
      continue;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        nextSearchParams.append(key, item);
      }
    }
  }

  const query = nextSearchParams.toString();
  const path = `/clip/${encodeURIComponent(assetId)}`;
  return query ? `${path}?${query}` : path;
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

  if (!isVideoAssetEditorPath(videoId)) {
    const existingAsset = findVideoAssetBySourceAndPlatformVideoId("youtube", videoId);
    if (existingAsset) {
      redirect(buildClipRedirectPath(existingAsset.id, sp));
    }

    const asset = await ingestVideoUrl(`https://www.youtube.com/watch?v=${videoId}`);
    redirect(buildClipRedirectPath(asset.id, sp));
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
