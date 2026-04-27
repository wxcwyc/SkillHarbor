import { getSharedDatabase } from "../db/shared";
import { generateChineseItemDetail } from "../llm/provider";
import { analyzeGithubOpenSourceProject } from "../agents/github-open-source-analysis";
import { fetchGithubRepoFreshness } from "./github-detail-context";
import type { DiscoveryItemDetail } from "./types";
import {
  deleteCachedItemDetail,
  getCachedItemDetail,
  getCachedItemDetailRecord,
  saveCachedItemDetail
} from "../rankings/item-detail-store";

function parseItemId(itemId: string) {
  const [source, rest] = itemId.split(":", 2);
  if (!source || !rest) {
    throw new Error("Invalid item id");
  }

  if (source !== "github" && source !== "youtube") {
    throw new Error("Unsupported item source");
  }

  return {
    source,
    key: rest
  } as const;
}

function dedupeLines(values: string[]) {
  return values.map((value) => value.trim()).filter(Boolean).filter((value, index, all) => all.indexOf(value) === index);
}

function makeEvidence(sourceDescription: string, readmeText: string) {
  return dedupeLines([
    sourceDescription,
    ...readmeText
      .split("\n")
      .map((line) => line.trim())
      .filter(
        (line) =>
          Boolean(line) &&
          !line.startsWith("#") &&
          line !== "```" &&
          line !== "```bash" &&
          !/^npm |^pnpm |^yarn |^npx |^go install|^cargo install/.test(line)
      )
      .slice(0, 3)
  ]);
}

type LoadItemDetailOptions = {
  forceRefresh?: boolean;
  revalidateGithubOnSourceUpdate?: boolean;
  cacheFallback?: boolean;
};

function toEpoch(value: string | undefined) {
  if (!value) {
    return Number.NaN;
  }

  const epoch = Date.parse(value);
  return Number.isNaN(epoch) ? Number.NaN : epoch;
}

function isRemoteGithubNewer(
  cached: {
    sourceUpdatedAt?: string;
    sourcePushedAt?: string;
    detail: DiscoveryItemDetail;
  },
  remote: {
    updatedAt?: string;
    pushedAt?: string;
  }
) {
  const cachedPushedAt =
    cached.sourcePushedAt ??
    (typeof cached.detail.metrics.pushedAt === "string" ? cached.detail.metrics.pushedAt : undefined);
  const cachedUpdatedAt =
    cached.sourceUpdatedAt ??
    (typeof cached.detail.metrics.updatedAt === "string" ? cached.detail.metrics.updatedAt : undefined);

  const remotePushedEpoch = toEpoch(remote.pushedAt);
  const cachedPushedEpoch = toEpoch(cachedPushedAt);
  if (!Number.isNaN(remotePushedEpoch)) {
    if (Number.isNaN(cachedPushedEpoch) || remotePushedEpoch > cachedPushedEpoch) {
      return true;
    }
  }

  const remoteUpdatedEpoch = toEpoch(remote.updatedAt);
  const cachedUpdatedEpoch = toEpoch(cachedUpdatedAt);
  if (!Number.isNaN(remoteUpdatedEpoch)) {
    if (Number.isNaN(cachedUpdatedEpoch) || remoteUpdatedEpoch > cachedUpdatedEpoch) {
      return true;
    }
  }

  return false;
}

async function loadYoutubeItemDetail(videoId: string): Promise<DiscoveryItemDetail> {
  const url = new URL("https://www.googleapis.com/youtube/v3/videos");
  url.searchParams.set("part", "snippet,statistics");
  url.searchParams.set("id", videoId);
  url.searchParams.set(
    "key",
    process.env.YOUTUBE_API_KEY ?? process.env.SKILLHARBOR_YOUTUBE_API_KEY ?? ""
  );

  const response = await fetch(url.toString());
  if (!response.ok) {
    throw new Error(`YouTube video detail failed with ${response.status}`);
  }

  const payload = (await response.json()) as {
    items?: Array<{
      id?: string;
      snippet?: {
        title?: string;
        description?: string;
        channelTitle?: string;
      };
      statistics?: {
        viewCount?: string;
      };
    }>;
  };

  const item = payload.items?.[0];
  if (!item?.id || !item.snippet?.title) {
    throw new Error("YouTube video not found");
  }

  const detail = await generateChineseItemDetail({
    title: item.snippet.title,
    source: "youtube",
    description: item.snippet.description ?? "",
    quickStartCandidates: ["先看视频前 3 到 5 分钟，确认它是否覆盖你当前想解决的问题。"]
  }, {
    db: getSharedDatabase()
  });

  return {
    id: `youtube:${item.id}`,
    kind: "video",
    source: "youtube",
    title: item.snippet.title,
    url: `https://www.youtube.com/watch?v=${item.id}`,
    analysisSource: detail.prompt.startsWith("provider:") ? "llm" : "fallback",
    analysisWarning: detail.prompt.startsWith("provider:")
      ? undefined
      : "LLM detail analysis unavailable",
    valueProposition: detail.valueProposition,
    projectIdeas:
      detail.projectIdeas.length > 0
        ? detail.projectIdeas
        : [
            `围绕 ${item.snippet.title} 做一个更贴近你业务场景的自动化工具。`,
            `把 ${item.snippet.title} 接入现有研发流程，减少重复验证和手工操作。`,
            `基于 ${item.snippet.title} 做一个更易上手的内部产品或模板方案。`
          ],
    reasonsToWatch:
      detail.reasonsToWatch.length > 0
        ? dedupeLines(detail.reasonsToWatch)
        : [
            "它更适合拿来快速判断方向，而不是只停留在标题和简介层面。",
            "如果你正考虑类似方案，这类条目能帮你更快看到实际落地空间。",
            "先用它做一次低成本验证，通常比空想需求边界更有效。"
          ],
    bestFor:
      detail.bestFor.length > 0
        ? detail.bestFor
        : [
            "正在寻找更高杠杆工具的独立开发者或小团队",
            "想快速评估开源项目是否值得引入的工程负责人"
          ],
    quickStart:
      detail.quickStart.length > 0
        ? dedupeLines(detail.quickStart)
        : ["先看视频前 3 到 5 分钟，确认它是否覆盖你当前想解决的问题。"],
    evidence: makeEvidence(item.snippet.description ?? "", item.snippet.description ?? ""),
    sourceDescription: item.snippet.description ?? "",
    metrics: {
      views: item.statistics?.viewCount ? Number.parseInt(item.statistics.viewCount, 10) : 0,
      ...(item.snippet.channelTitle ? { channel: item.snippet.channelTitle } : {})
    }
  };
}

export async function loadItemDetail(
  itemId: string,
  options: LoadItemDetailOptions = {}
): Promise<DiscoveryItemDetail> {
  const parsed = parseItemId(itemId);

  if (!options.forceRefresh && parsed.source === "github" && options.revalidateGithubOnSourceUpdate) {
    const cachedRecord = await getCachedItemDetailRecord(itemId);
    if (cachedRecord) {
      try {
        const freshness = await fetchGithubRepoFreshness(parsed.key);
        if (!isRemoteGithubNewer(cachedRecord, freshness)) {
          return cachedRecord.detail;
        }
      } catch {
        return cachedRecord.detail;
      }
    }
  } else if (!options.forceRefresh) {
    const cached = await getCachedItemDetail(itemId);
    if (cached) {
      return cached;
    }
  } else {
    await deleteCachedItemDetail(itemId);
  }

  const detail =
    parsed.source === "github"
      ? await analyzeGithubOpenSourceProject(parsed.key)
      : await loadYoutubeItemDetail(parsed.key);

  if (detail.analysisSource !== "fallback") {
    await saveCachedItemDetail(
      itemId,
      detail,
      parsed.source === "github"
        ? {
            sourceUpdatedAt:
              typeof detail.metrics.updatedAt === "string" ? detail.metrics.updatedAt : undefined,
            sourcePushedAt:
              typeof detail.metrics.pushedAt === "string" ? detail.metrics.pushedAt : undefined
          }
        : {}
    );
  } else if (options.cacheFallback) {
    await saveCachedItemDetail(
      itemId,
      detail,
      parsed.source === "github"
        ? {
            sourceUpdatedAt:
              typeof detail.metrics.updatedAt === "string" ? detail.metrics.updatedAt : undefined,
            sourcePushedAt:
              typeof detail.metrics.pushedAt === "string" ? detail.metrics.pushedAt : undefined
          }
        : {}
    );
  } else if (options.forceRefresh) {
    await deleteCachedItemDetail(itemId);
  }

  return detail;
}
