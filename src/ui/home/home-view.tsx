"use client";

import React, { useState } from "react";
import Link from "next/link";
import { SignalCard, SignalDeck } from "../signal-deck";
import type { DiscoveryCard } from "../../discovery/types";
import type { DiscoveryFailure } from "../../discovery/status";
import type { GithubTrendingWindow } from "../../discovery/github";
import { getYoutubeWorkspaceHref } from "../../youtube/routes";

type HomeViewProps = {
  since: GithubTrendingWindow;
  trending: DiscoveryCard[];
  trendingError: DiscoveryFailure | null;
  videos: DiscoveryCard[];
  videosError: DiscoveryFailure | null;
};

const TRENDING_WINDOWS = [
  { value: "daily", label: "日榜" },
  { value: "weekly", label: "周榜" },
  { value: "monthly", label: "月榜" }
] as const;

const HOME_TABS = [
  { value: "github", label: "GitHub 榜单" },
  { value: "youtube", label: "YouTube AI 热门" }
] as const;

type HomeTab = (typeof HOME_TABS)[number]["value"];

function clampSummary(text: string, maxLength = 110) {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength).trimEnd()}...`;
}

function orderHomeMeta(item: DiscoveryCard) {
  const unique = item.meta.filter((entry, index, all) => all.indexOf(entry) === index);
  const withoutRank = unique.filter((entry) => !/^Rank\s+\d+/i.test(entry));

  if (item.source === "github") {
    const stars = withoutRank.filter((entry) => /^Stars\s+/i.test(entry));
    const language = withoutRank.filter((entry) => !/^Stars\s+/i.test(entry));
    return [...stars, ...language];
  }

  if (item.source === "youtube") {
    const popularity = withoutRank.filter((entry) => /^(Views|Likes)\s+/i.test(entry));
    const rest = withoutRank.filter((entry) => !/^(Views|Likes)\s+/i.test(entry));
    return [...popularity, ...rest];
  }

  return withoutRank;
}

export function HomeView({
  since,
  trending,
  trendingError,
  videos,
  videosError
}: HomeViewProps) {
  const [activeTab, setActiveTab] = useState<HomeTab>("github");

  return (
    <SignalDeck
      eyebrow="Signal Deck"
      title="SkillHarbor"
      lede="先看 GitHub 榜单，再切到 YouTube AI 热门。首页只展示各来源最有判断价值的榜单，不把不同信号混成一锅。"
    >
      <section className="panel home-tabs-panel">
        <div className="home-tabs-header">
          <div>
            <h3>发现榜单</h3>
            <p className="home-tabs-copy">GitHub 看日/周/月榜；YouTube 聚焦 AI 近 30 天热度内容，方便快速判断下一步要深挖什么。</p>
          </div>
          <div className="home-tab-row" role="tablist" aria-label="首页内容切换">
            {HOME_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.value}
                className={activeTab === tab.value ? "home-tab active" : "home-tab"}
                onClick={() => setActiveTab(tab.value)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {activeTab === "github" ? (
          <div className="home-tab-panel" role="tabpanel" aria-label="GitHub 榜单">
            <div className="home-tab-toolbar">
              <div className="meta-row">
                {TRENDING_WINDOWS.map((option) => (
                  <Link
                    key={option.value}
                    className={since === option.value ? "meta-chip active-chip" : "meta-chip"}
                    href={`/?since=${option.value}`}
                  >
                    {option.label}
                  </Link>
                ))}
              </div>
              <p className="home-count-copy">当前展示 {trending.length} 个 GitHub Trending 条目</p>
            </div>
            {trending.length > 0 ? (
              <div className="signal-list home-card-grid">
                {trending.map((item, index) => (
                  <SignalCard
                    key={item.id}
                    badge="GitHub"
                    rank={`Rank ${index + 1}`}
                    title={item.title}
                    summary={clampSummary(item.summary)}
                    reason={item.recommendationReason}
                    meta={orderHomeMeta(item)}
                    href={`/item/${encodeURIComponent(item.id)}`}
                    compact
                  />
                ))}
              </div>
            ) : (
              <p>{trendingError?.message ?? "GitHub Trending 暂时不可用。"}</p>
            )}
          </div>
        ) : (
          <div className="home-tab-panel" role="tabpanel" aria-label="YouTube AI 热门">
            <div className="home-tab-toolbar">
              <p className="home-count-copy">当前展示 {videos.length} 个 AI 相关近 30 天热视频（按播放与点赞综合排序）</p>
              <p className="home-video-hint">点击卡片进入站内分析页，再决定是否打开原视频。</p>
            </div>
            {videos.length > 0 ? (
              <div className="signal-list home-video-list">
                {videos.map((item, index) => (
                  <SignalCard
                    key={item.id}
                    badge="YouTube"
                    rank={`Rank ${index + 1}`}
                    title={item.title}
                    summary={clampSummary(item.summary, 96)}
                    reason={item.recommendationReason}
                    meta={orderHomeMeta(item)}
                    href={getYoutubeWorkspaceHref(item.url)}
                    compact
                  />
                ))}
              </div>
            ) : (
              <p>{videosError?.message ?? "热点视频暂时不可用。"}</p>
            )}
          </div>
        )}
      </section>
    </SignalDeck>
  );
}
