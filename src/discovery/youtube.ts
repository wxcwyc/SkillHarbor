import type { DiscoveryCard } from "./types";
import {
  makeDiscoveryFailure,
  mapUpstreamStatus,
  type DiscoveryResult
} from "./status";
import { enrichYoutubeCardSummaries } from "./youtube-summary-cli";

type YoutubeSearchItem = {
  id?: {
    videoId?: string;
  };
  snippet?: {
    title?: string;
    description?: string;
    channelTitle?: string;
    publishedAt?: string;
  };
};

type YoutubeVideoItem = {
  id?: string;
  snippet?: {
    title?: string;
    description?: string;
    channelTitle?: string;
    publishedAt?: string;
  };
  statistics?: {
    viewCount?: string;
    likeCount?: string;
  };
};

type YoutubeSearchOrder = "date" | "relevance" | "viewCount";

const YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3";
const AI_HOT_QUERY =
  "AI OR LLM OR \"artificial intelligence\" OR \"open source AI\" OR ChatGPT OR agent";
const AI_HOT_WINDOW_DAYS = 30;
const PROJECT_RELATED_WINDOW_DAYS = 365;

function getYoutubeApiKey() {
  return process.env.YOUTUBE_API_KEY ?? process.env.SKILLHARBOR_YOUTUBE_API_KEY ?? "";
}

function summarizeYoutubeValue(input: {
  title: string;
  summary: string;
  channelTitle?: string;
  publishedAt?: string;
  views?: number;
  likes?: number;
}) {
  const normalized = input.summary.trim().replace(/\s+/g, " ");
  const isPlaceholderSummary =
    !normalized ||
    /^(popular youtube video|youtube video result|project related youtube video)\.?$/i.test(
      normalized
    );
  const excerpt = isPlaceholderSummary
    ? `视频标题：${input.title}`
    : normalized.slice(0, 72).trimEnd();

  const factParts = [
    input.publishedAt ? `发布时间 ${input.publishedAt.slice(0, 10)}` : null,
    typeof input.views === "number" ? `播放 ${input.views}` : null,
    typeof input.likes === "number" ? `点赞 ${input.likes}` : null,
    input.channelTitle ? `频道 ${input.channelTitle}` : null
  ].filter((value): value is string => Boolean(value));

  return [
    `结论：先看这条，快速判断是否值得深入。`,
    `关键信息：${factParts.length > 0 ? factParts.join("，") : "暂无公开互动指标"}。`,
    `事实摘录：${excerpt}${!isPlaceholderSummary && normalized.length > excerpt.length ? "..." : ""}`,
    `来源：${input.channelTitle ? `${input.channelTitle} / YouTube` : "YouTube"}`
  ].join(" ");
}

function withActionHint(message: string, context: "search" | "hot" | "related") {
  if (context === "hot") {
    return `分析判断：${message} 可执行下一步：先看前 3 分钟，再决定是否完整观看。`;
  }
  if (context === "related") {
    return `分析判断：${message} 可执行下一步：对照项目 README，把视频中的关键步骤跑一遍。`;
  }
  return `分析判断：${message} 可执行下一步：先看目录与演示片段，确认匹配你的目标。`;
}

function parseYoutubeCount(value: string | undefined) {
  if (!value) {
    return undefined;
  }

  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function buildYoutubeReason(input: {
  views?: number;
  likes?: number;
  context?: "search" | "hot" | "related";
}) {
  const context = input.context ?? "search";

  if (input.context === "hot") {
    if (
      typeof input.views === "number" &&
      input.views >= 100000 &&
      typeof input.likes === "number" &&
      input.likes >= 2000
    ) {
      return withActionHint(
        "近 30 天播放和点赞都高，通常说明这条视频不只是短期噱头。",
        context
      );
    }

    if (typeof input.views === "number" && input.views >= 50000) {
      return withActionHint(
        "近 30 天播放量已经较高，适合优先看是否能给你带来直接启发。",
        context
      );
    }

    return withActionHint(
      "近 30 天播放和互动都有一定规模，适合先看几分钟判断是否值得完整投入。",
      context
    );
  }

  if (input.context === "related") {
    if (typeof input.views === "number" && input.views >= 50000) {
      return withActionHint("围绕这个项目的实战内容里，这条视频播放量较高，适合先看。", context);
    }

    if (typeof input.likes === "number" && input.likes >= 1000) {
      return withActionHint("互动数据不错，通常代表内容具备一定实操价值。", context);
    }

    return withActionHint("可作为项目落地前的实战参考，先看核心步骤再决定是否深入。", context);
  }

  if (typeof input.views === "number" && input.views >= 100000) {
    return withActionHint("播放量已经很高，通常说明它不只是标题党内容。", context);
  }

  if (typeof input.views === "number" && input.views >= 10000) {
    return withActionHint("已经有一定观看规模，适合先看它能不能帮你缩短理解成本。", context);
  }

  return withActionHint("适合先花几分钟判断它讲的是不是你现在最关心的问题。", context);
}

function normalizeYoutubeCard(input: {
  id: string;
  title: string;
  summary: string;
  channelTitle?: string;
  publishedAt?: string;
  views?: number;
  likes?: number;
  recommendationReason: string;
}): DiscoveryCard {
  const meta = [];

  if (input.channelTitle) {
    meta.push(input.channelTitle);
  }
  if (input.publishedAt) {
    meta.push(input.publishedAt.slice(0, 10));
  }
  if (input.views !== undefined) {
    meta.push(`Views ${input.views}`);
  }
  if (input.likes !== undefined) {
    meta.push(`Likes ${input.likes}`);
  }

  return {
    id: `youtube:${input.id}`,
    kind: "video",
    source: "youtube",
    title: input.title,
    url: `https://www.youtube.com/watch?v=${input.id}`,
    summary: summarizeYoutubeValue({
      title: input.title,
      summary: input.summary,
      channelTitle: input.channelTitle,
      publishedAt: input.publishedAt,
      views: input.views,
      likes: input.likes
    }),
    recommendationReason: input.recommendationReason,
    meta,
    metrics: {
      ...(input.views !== undefined ? { views: input.views } : {}),
      ...(input.likes !== undefined ? { likes: input.likes } : {}),
      ...(input.publishedAt ? { publishedAt: input.publishedAt } : {})
    }
  };
}

function buildPublishedAfter(days: number) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

type SearchYoutubeVideoCandidatesOptions = {
  query: string;
  maxResults: number;
  order?: YoutubeSearchOrder;
  publishedAfter?: string;
  regionCode?: string;
};

async function searchYoutubeVideoCandidates({
  query,
  maxResults,
  order = "relevance",
  publishedAfter,
  regionCode
}: SearchYoutubeVideoCandidatesOptions): Promise<YoutubeSearchItem[]> {
  const url = new URL(`${YOUTUBE_API_BASE}/search`);
  url.searchParams.set("part", "snippet");
  url.searchParams.set("type", "video");
  url.searchParams.set("q", query);
  url.searchParams.set("maxResults", String(Math.min(Math.max(maxResults, 1), 25)));
  url.searchParams.set("order", order);
  if (publishedAfter) {
    url.searchParams.set("publishedAfter", publishedAfter);
  }
  if (regionCode) {
    url.searchParams.set("regionCode", regionCode);
  }
  url.searchParams.set("key", getYoutubeApiKey());

  const response = await fetch(url.toString());
  if (!response.ok) {
    throw new Error(`YouTube search failed with ${response.status}`);
  }

  const payload = (await response.json()) as { items?: YoutubeSearchItem[] };
  return payload.items ?? [];
}

async function fetchYoutubeVideosByIds(videoIds: string[]): Promise<YoutubeVideoItem[]> {
  if (videoIds.length === 0) {
    return [];
  }

  const url = new URL(`${YOUTUBE_API_BASE}/videos`);
  url.searchParams.set("part", "snippet,statistics");
  url.searchParams.set("id", videoIds.join(","));
  url.searchParams.set("maxResults", String(Math.min(videoIds.length, 25)));
  url.searchParams.set("key", getYoutubeApiKey());

  const response = await fetch(url.toString());
  if (!response.ok) {
    throw new Error(`YouTube videos failed with ${response.status}`);
  }

  const payload = (await response.json()) as { items?: YoutubeVideoItem[] };
  return payload.items ?? [];
}

function sortByPopularity(cards: DiscoveryCard[]) {
  return cards.sort((left, right) => {
    const leftViews = typeof left.metrics.views === "number" ? left.metrics.views : 0;
    const rightViews = typeof right.metrics.views === "number" ? right.metrics.views : 0;
    const leftLikes = typeof left.metrics.likes === "number" ? left.metrics.likes : 0;
    const rightLikes = typeof right.metrics.likes === "number" ? right.metrics.likes : 0;
    return rightViews + rightLikes * 25 - (leftViews + leftLikes * 25);
  });
}

export async function searchYoutubeVideos(
  query: string,
  maxResults = 10
): Promise<DiscoveryCard[]> {
  const items = await searchYoutubeVideoCandidates({
    query,
    maxResults: Math.min(maxResults, 10)
  });

  const cards = items.flatMap((item) => {
    const videoId = item.id?.videoId;
    const snippet = item.snippet;
    if (!videoId || !snippet?.title) {
      return [];
    }

    return [
      normalizeYoutubeCard({
        id: videoId,
        title: snippet.title,
        summary: snippet.description ?? "YouTube video result.",
        channelTitle: snippet.channelTitle,
        publishedAt: snippet.publishedAt,
        recommendationReason: buildYoutubeReason({
          context: "search"
        })
      })
    ];
  });

  return enrichYoutubeCardSummaries(cards, { context: "search" });
}

export async function searchYoutubeVideosResult(
  query: string,
  maxResults = 10
): Promise<DiscoveryResult<DiscoveryCard>> {
  if (!getYoutubeApiKey()) {
    return {
      items: [],
      error: makeDiscoveryFailure("youtube", "missing_api_key")
    };
  }

  try {
    return {
      items: await searchYoutubeVideos(query, maxResults),
      error: null
    };
  } catch (error) {
    const statusMatch =
      error instanceof Error ? error.message.match(/with (\d+)/) : null;
    const status = statusMatch?.[1] ? Number.parseInt(statusMatch[1], 10) : 500;

    return {
      items: [],
      error: makeDiscoveryFailure("youtube", mapUpstreamStatus(status))
    };
  }
}

export async function fetchYoutubeHotVideos(
  regionCode = "US",
  maxResults = 10
): Promise<DiscoveryCard[]> {
  const candidateItems = await searchYoutubeVideoCandidates({
    query: AI_HOT_QUERY,
    maxResults: Math.min(Math.max(maxResults * 3, 15), 25),
    order: "viewCount",
    publishedAfter: buildPublishedAfter(AI_HOT_WINDOW_DAYS),
    regionCode
  });
  const candidateIds = candidateItems
    .map((item) => item.id?.videoId)
    .filter((value): value is string => Boolean(value))
    .filter((value, index, all) => all.indexOf(value) === index);
  const detailItems = await fetchYoutubeVideosByIds(candidateIds);
  const detailMap = new Map(
    detailItems
      .filter((item) => Boolean(item.id))
      .map((item) => [item.id as string, item])
  );

  const normalized = candidateIds.flatMap((videoId) => {
    const item = detailMap.get(videoId);
    if (!item?.id || !item.snippet?.title) {
      return [];
    }

    const views = parseYoutubeCount(item.statistics?.viewCount);
    const likes = parseYoutubeCount(item.statistics?.likeCount);

    return [
      normalizeYoutubeCard({
        id: item.id,
        title: item.snippet.title,
        summary: item.snippet.description ?? "Popular YouTube video.",
        channelTitle: item.snippet.channelTitle,
        publishedAt: item.snippet.publishedAt,
        views,
        likes,
        recommendationReason: buildYoutubeReason({
          views,
          likes,
          context: "hot"
        })
      })
    ];
  });

  const ranked = sortByPopularity(normalized).slice(0, Math.min(maxResults, 10));
  return enrichYoutubeCardSummaries(ranked, { context: "hot" });
}

export async function fetchYoutubeHotVideosResult(
  regionCode = "US",
  maxResults = 10
): Promise<DiscoveryResult<DiscoveryCard>> {
  if (!getYoutubeApiKey()) {
    return {
      items: [],
      error: makeDiscoveryFailure("youtube", "missing_api_key")
    };
  }

  try {
    return {
      items: await fetchYoutubeHotVideos(regionCode, maxResults),
      error: null
    };
  } catch (error) {
    const statusMatch =
      error instanceof Error ? error.message.match(/with (\d+)/) : null;
    const status = statusMatch?.[1] ? Number.parseInt(statusMatch[1], 10) : 500;

    return {
      items: [],
      error: makeDiscoveryFailure("youtube", mapUpstreamStatus(status))
    };
  }
}

function buildProjectVideoQuery(projectName: string) {
  const normalized = projectName
    .trim()
    .replace(/^github:/i, "")
    .replace(/[^\w/-]+/g, " ")
    .replace(/\s+/g, " ");

  if (!normalized) {
    return "open source project tutorial";
  }

  return `${normalized} tutorial walkthrough setup`;
}

export async function fetchYoutubeProjectRelatedVideos(
  projectName: string,
  maxResults = 6
): Promise<DiscoveryCard[]> {
  const candidateItems = await searchYoutubeVideoCandidates({
    query: buildProjectVideoQuery(projectName),
    maxResults: Math.min(Math.max(maxResults * 2, 8), 25),
    order: "relevance",
    publishedAfter: buildPublishedAfter(PROJECT_RELATED_WINDOW_DAYS)
  });
  const candidateIds = candidateItems
    .map((item) => item.id?.videoId)
    .filter((value): value is string => Boolean(value))
    .filter((value, index, all) => all.indexOf(value) === index);
  const detailItems = await fetchYoutubeVideosByIds(candidateIds);
  const detailMap = new Map(
    detailItems
      .filter((item) => Boolean(item.id))
      .map((item) => [item.id as string, item])
  );

  const normalized = candidateIds.flatMap((videoId) => {
    const item = detailMap.get(videoId);
    if (!item?.id || !item.snippet?.title) {
      return [];
    }

    const views = parseYoutubeCount(item.statistics?.viewCount);
    const likes = parseYoutubeCount(item.statistics?.likeCount);

    return [
      normalizeYoutubeCard({
        id: item.id,
        title: item.snippet.title,
        summary: item.snippet.description ?? "Project related YouTube video.",
        channelTitle: item.snippet.channelTitle,
        publishedAt: item.snippet.publishedAt,
        views,
        likes,
        recommendationReason: buildYoutubeReason({
          views,
          likes,
          context: "related"
        })
      })
    ];
  });

  const ranked = sortByPopularity(normalized).slice(0, Math.min(maxResults, 8));
  return enrichYoutubeCardSummaries(ranked, { context: "related" });
}

export async function fetchYoutubeProjectRelatedVideosResult(
  projectName: string,
  maxResults = 6
): Promise<DiscoveryResult<DiscoveryCard>> {
  if (!getYoutubeApiKey()) {
    return {
      items: [],
      error: makeDiscoveryFailure("youtube", "missing_api_key")
    };
  }

  try {
    return {
      items: await fetchYoutubeProjectRelatedVideos(projectName, maxResults),
      error: null
    };
  } catch (error) {
    const statusMatch =
      error instanceof Error ? error.message.match(/with (\d+)/) : null;
    const status = statusMatch?.[1] ? Number.parseInt(statusMatch[1], 10) : 500;

    return {
      items: [],
      error: makeDiscoveryFailure("youtube", mapUpstreamStatus(status))
    };
  }
}
