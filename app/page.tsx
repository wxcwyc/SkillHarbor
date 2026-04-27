import React from "react";
import { fetchGithubTrendingResult } from "../src/discovery/github";
import { fetchYoutubeHotVideosResult } from "../src/discovery/youtube";
import { HomeView } from "../src/ui/home/home-view";

type HomePageProps = {
  searchParams?: Promise<{
    since?: string;
  }>;
};

export default async function HomePage({ searchParams }: HomePageProps) {
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const since =
    resolvedSearchParams?.since === "weekly" || resolvedSearchParams?.since === "monthly"
      ? resolvedSearchParams.since
      : "daily";
  const [trendingResult, videosResult] = await Promise.all([
    fetchGithubTrendingResult(since),
    fetchYoutubeHotVideosResult()
  ]);
  const trending = trendingResult.items;
  const videos = videosResult.items;

  return (
    <HomeView
      since={since}
      trending={trending}
      trendingError={trendingResult.error}
      videos={videos}
      videosError={videosResult.error}
    />
  );
}
