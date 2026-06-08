import React from "react";

import { VideoEditor } from "../../../src/ui/clip/video-editor";

type Props = {
  params: Promise<{ videoId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ClipEditorPage({ params, searchParams }: Props) {
  const [{ videoId: encodedVideoId }, sp] = await Promise.all([params, searchParams]);
  const videoId = decodeURIComponent(encodedVideoId);
  const keywords = typeof sp.keywords === "string" ? sp.keywords : undefined;
  const game = typeof sp.game === "string" ? sp.game : undefined;
  return <VideoEditor videoId={videoId} initialKeywords={keywords} initialGame={game} />;
}
