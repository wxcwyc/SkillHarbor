import React from "react";
import { Panel, SignalCard, SignalDeck } from "../signal-deck";
import type { DiscoveryFailure } from "../../discovery/status";
import type { DiscoveryCard, DiscoveryItemDetail } from "../../discovery/types";
import { getYoutubeWorkspaceHref } from "../../youtube/routes";

type ItemDetailViewProps = {
  item: DiscoveryItemDetail;
  relatedVideos?: DiscoveryCard[];
  relatedVideosError?: DiscoveryFailure | null;
  refreshHref?: string;
};

function formatMetricLabel(key: string) {
  switch (key) {
    case "stars":
      return "GitHub Stars";
    case "language":
      return "主要语言";
    case "projectType":
      return "项目类型";
    case "views":
      return "播放量";
    case "channel":
      return "频道";
    default:
      return key;
  }
}

function cleanEvidenceText(entry: string) {
  return entry
    .replace(/<\/?br\s*\/?>/gi, " ")
    .replace(/<\/?(em|strong|code)>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildSignalHighlights(item: DiscoveryItemDetail) {
  return item.evidence
    .map(cleanEvidenceText)
    .filter(Boolean)
    .filter((entry, index, all) => all.indexOf(entry) === index)
    .filter((entry) => entry !== item.sourceDescription?.trim())
    .slice(0, 3);
}

function buildMaturitySignals(item: DiscoveryItemDetail) {
  const entries: string[] = [];

  const stars = typeof item.metrics.stars === "number" ? item.metrics.stars : null;
  if (typeof stars === "number") {
    if (stars >= 10000) {
      entries.push(`已经有 ${stars} 个 GitHub Stars，说明它不只是小范围试验项目。`);
    } else if (stars >= 1000) {
      entries.push(`已有 ${stars} 个 GitHub Stars，说明它已经被不少开发者实际关注和验证。`);
    } else if (stars > 0) {
      entries.push(`目前有 ${stars} 个 GitHub Stars，已经有早期采用者在关注这条路线。`);
    }
  }

  const language = typeof item.metrics.language === "string" ? item.metrics.language : null;
  if (language) {
    entries.push(`主实现语言是 ${language}，技术栈判断会更直接。`);
  }

  if (item.analysisSource === "llm") {
    entries.push("解析里已经识别了 README、根目录和关键入口文件，不是只看标题做判断。");
  }

  return entries.slice(0, 3);
}

function buildAdoptionSignals(item: DiscoveryItemDetail) {
  const entries = item.quickStart
    .map((step) => step.trim())
    .filter(Boolean)
    .slice(0, 2)
    .map((step) => `可以直接从这一步开始验证：${step}`);

  if (item.source === "github") {
    entries.push("点开仓库后可以直接核对 README、目录结构和安装方式，接入成本相对透明。");
  } else if (item.source === "youtube") {
    entries.push("先看前几分钟就能判断它讲的是不是你当前最关心的问题。");
  }

  return entries.slice(0, 3);
}

function clampSummary(text: string, maxLength = 96) {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength).trimEnd()}...`;
}

function orderVideoMeta(item: DiscoveryCard) {
  const unique = item.meta.filter((entry, index, all) => all.indexOf(entry) === index);
  const popularity = unique.filter((entry) => /^(Views|Likes)\s+/i.test(entry));
  const rest = unique.filter((entry) => !/^(Views|Likes)\s+/i.test(entry));
  return [...popularity, ...rest];
}

export function ItemDetailView({
  item,
  relatedVideos = [],
  relatedVideosError = null,
  refreshHref
}: ItemDetailViewProps) {
  const metricEntries = Object.entries(item.metrics);
  const signalHighlights = buildSignalHighlights(item);
  const maturitySignals = buildMaturitySignals(item);
  const adoptionSignals = buildAdoptionSignals(item);

  return (
    <SignalDeck
      eyebrow="Item Detail"
      title="条目详情"
      lede="先看它能带来什么结果，再决定要不要深入阅读、安装或收藏。"
    >
      <Panel title="快速操作">
        <div className="meta-row">
          <a href={item.url} target="_blank" rel="noreferrer" className="meta-chip">
            打开原始链接
          </a>
          <a href="/projects" className="meta-chip">
            返回解析项目库
          </a>
          <a href="/search" className="meta-chip">
            去搜索页
          </a>
          {refreshHref ? (
            <a href={refreshHref} className="meta-chip active-chip">
              重新分析
            </a>
          ) : null}
        </div>
      </Panel>
      {item.source === "github" ? (
        <Panel title="相关实战视频">
          {relatedVideos.length > 0 ? (
            <div className="signal-list">
              {relatedVideos.map((video, index) => (
                <SignalCard
                  key={video.id}
                  badge="YouTube"
                  rank={`Rank ${index + 1}`}
                  title={video.title}
                  summary={clampSummary(video.summary)}
                  reason={video.recommendationReason}
                  meta={orderVideoMeta(video)}
                  href={getYoutubeWorkspaceHref(video.url)}
                  compact
                />
              ))}
            </div>
          ) : (
            <p>{relatedVideosError?.message ?? "暂时没有可展示的相关视频。"}</p>
          )}
        </Panel>
      ) : null}
      {item.analysisSource === "fallback" ? (
        <Panel title="解析状态">
          <p>当前展示的是规则化解析结果，不是大模型结构化分析。</p>
          {item.analysisWarning ? <p>{item.analysisWarning}</p> : null}
        </Panel>
      ) : item.analysisSource === "llm" ? (
        <Panel title="解析状态">
          <p>当前结果来自大模型结构化分析，并结合了 README、根目录和关键入口文件。</p>
        </Panel>
      ) : null}
      <div className="grid two">
        <Panel title="一句话价值">
          <p>{item.valueProposition}</p>
        </Panel>
        <Panel title="为什么值得看">
          <ul>
            {item.reasonsToWatch.map((reason, index) => (
              <li key={`reason-${index}-${reason}`}>{reason}</li>
            ))}
          </ul>
        </Panel>
      </div>
      <div className="grid two">
        <Panel title="可以做出的东西">
          <ul>
            {item.projectIdeas.map((idea, index) => (
              <li key={`project-idea-${index}-${idea}`}>{idea}</li>
            ))}
          </ul>
        </Panel>
        <Panel title="适合谁">
          <ul>
            {item.bestFor.map((entry, index) => (
              <li key={`best-for-${index}-${entry}`}>{entry}</li>
            ))}
          </ul>
        </Panel>
      </div>
      <div className="grid two">
        <Panel title="最快开始方式">
          <ul>
            {item.quickStart.map((step, index) => (
              <li key={`quick-start-${index}-${step}`}>{step}</li>
            ))}
          </ul>
        </Panel>
        <Panel title="关键信号">
          <p>
            <a href={item.url} target="_blank" rel="noreferrer">
              {item.title}
            </a>
          </p>
          <p>来源：{item.source}</p>
          <p>类型：{item.kind}</p>
          {maturitySignals.length > 0 ? (
            <>
              <p>项目成熟度</p>
              <ul>
                {maturitySignals.map((entry, index) => (
                  <li key={`maturity-${index}-${entry}`}>{entry}</li>
                ))}
              </ul>
            </>
          ) : null}
          {adoptionSignals.length > 0 ? (
            <>
              <p>接入成本</p>
              <ul>
                {adoptionSignals.map((entry, index) => (
                  <li key={`adoption-${index}-${entry}`}>{entry}</li>
                ))}
              </ul>
            </>
          ) : null}
          {signalHighlights.length > 0 ? (
            <>
              <p>落地线索</p>
              <ul>
                {signalHighlights.map((entry, index) => (
                  <li key={`signal-${index}-${entry}`}>{entry}</li>
                ))}
              </ul>
            </>
          ) : null}
          {metricEntries.length > 0 ? (
            <>
              <p>原始指标</p>
              <ul>
                {metricEntries.map(([key, value]) => (
                  <li key={`metric-${key}-${value}`}>
                    {formatMetricLabel(key)}: {value}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </Panel>
      </div>
    </SignalDeck>
  );
}
