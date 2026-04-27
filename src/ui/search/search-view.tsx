import React from "react";
import Link from "next/link";
import { Panel, SignalCard, SignalDeck } from "../signal-deck";
import type { DiscoveryCard } from "../../discovery/types";
import type { DiscoveryFailure } from "../../discovery/status";
import { getYoutubeWorkspaceHref } from "../../youtube/routes";

type SearchViewProps = {
  query: string;
  topic?: "all" | "skill" | "project" | "video";
  results: DiscoveryCard[];
  sourceErrors?: DiscoveryFailure[];
};

const TOPIC_OPTIONS = [
  { value: "all", label: "全部" },
  { value: "skill", label: "Skills" },
  { value: "project", label: "Projects" },
  { value: "video", label: "Videos" }
] as const;

function clampSummary(text: string, maxLength = 120) {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength).trimEnd()}...`;
}

function countBySource(results: DiscoveryCard[]) {
  let github = 0;
  let youtube = 0;
  let browser = 0;

  for (const item of results) {
    if (item.source === "github") {
      github += 1;
    } else if (item.source === "youtube") {
      youtube += 1;
    } else if (item.source === "browser") {
      browser += 1;
    }
  }

  return { github, youtube, browser };
}

export function SearchView({
  query,
  topic = "all",
  results,
  sourceErrors = []
}: SearchViewProps) {
  const sourceCount = countBySource(results);

  return (
    <SignalDeck
      eyebrow="Signal Deck"
      title="即时探索搜索"
      lede="同时搜索 GitHub 和 YouTube，用统一结果卡片帮助你快速判断哪些 skill、项目和视频值得深入。"
    >
      <div className="split">
        <section className="panel search-box">
          <form action="/search" className="search-box">
            <label htmlFor="query">搜索意图</label>
            <input id="query" name="q" defaultValue={query} aria-label="搜索意图" />
            <div className="meta-row">
              {TOPIC_OPTIONS.map((option) => (
                <label key={option.value} className="meta-chip">
                  <input
                    type="radio"
                    name="topic"
                    value={option.value}
                    defaultChecked={topic === option.value}
                  />
                  {" "}
                  {option.label}
                </label>
              ))}
            </div>
            <button type="submit">立即探索</button>
          </form>
        </section>
        <Panel title="当前策略">
          <p>
            先按来源拿真实结果，再统一整理成中文可读卡片。当前优先支持 GitHub skill/项目和 YouTube 视频。
          </p>
          <p>如果直接粘贴公开网页 URL，系统会改用 Lightpanda 抽取页面正文和链接。</p>
          <div className="meta-row">
            <span className="meta-chip">总结果 {results.length}</span>
            <span className="meta-chip">GitHub {sourceCount.github}</span>
            <span className="meta-chip">YouTube {sourceCount.youtube}</span>
            <span className="meta-chip">网页 {sourceCount.browser}</span>
          </div>
        </Panel>
      </div>
      {results.length > 0 ? (
        <div className="signal-list">
          {results.map((result, index) => (
            <SignalCard
              key={result.id}
              badge={result.source}
              rank={`Rank 0${index + 1}`}
              title={result.title}
              summary={clampSummary(result.summary || result.recommendationReason)}
              reason={result.recommendationReason}
              meta={result.meta}
              href={
                result.source === "github"
                  ? `/item/${encodeURIComponent(result.id)}`
                  : result.source === "youtube"
                    ? getYoutubeWorkspaceHref(result.url)
                    : result.url
              }
              external={result.source === "browser"}
            />
          ))}
        </div>
      ) : (
        <Panel title="搜索结果">
          <p>没有找到结果</p>
          <p>可以换一个更具体的关键词，或者切换到其他分类继续探索。</p>
        </Panel>
      )}
      {sourceErrors.length > 0 ? (
        <Panel title="来源状态">
          <ul>
            {sourceErrors.map((error) => (
              <li key={`${error.source}:${error.code}`}>{error.message}</li>
            ))}
          </ul>
        </Panel>
      ) : null}
      <Panel title="继续操作">
        <p>GitHub 和 YouTube 结果进入站内详情页；网页结果仍然直达原始地址。</p>
        <Link href="/admin/model">管理模型连接</Link>
      </Panel>
    </SignalDeck>
  );
}
