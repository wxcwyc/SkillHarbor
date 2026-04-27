import type { BrowserExtractResult } from "../../browser/types";
import { generatePublicLookupPlan, type PublicLookupPlan } from "../llm";

const DIRECT_PUBLIC_SOURCE_RULES = [
  {
    pattern: /(steam).*(热销榜|topsellers|top sellers|charts)|steam商店热销榜/i,
    url: "https://store.steampowered.com/charts/topsellers/",
    title: "Steam 热销榜候选结果"
  },
  {
    pattern: /(youtube).*(热门|trending|前\d+|top\s*\d+)|youtube当前最火|youtube热门/i,
    url: "https://www.youtube.com/feed/trending",
    title: "YouTube 热门候选结果"
  },
  {
    pattern: /(github).*(trending|热门|趋势|排行|排名)|github trending/i,
    url: "https://github.com/trending",
    title: "GitHub Trending 候选结果"
  },
  {
    pattern: /(ai新闻|ai资讯|人工智能新闻|人工智能资讯|latest ai news)/i,
    url: "https://www.artificialintelligence-news.com/",
    title: "AI 新闻候选结果"
  }
] as const;

export type PublicLookupAdapter = {
  execute: (input: {
    query: string;
    preferredSourceUrl?: string;
  }) => Promise<{
    title: string;
    items: Array<{
      title: string;
      source: string;
      href: string;
      summary: string;
    }>;
  }>;
};

type PublicLookupPlanner = (query: string) => Promise<PublicLookupPlan | null>;

export type PublicLookupFollowUpChoice = {
  label: string;
  detail: string;
};

function normalizeSource(href: string) {
  try {
    return new URL(href).host;
  } catch {
    return "browser";
  }
}

function inferPublicLookupTarget(query: string, preferredSourceUrl?: string) {
  if (preferredSourceUrl) {
    return {
      url: preferredSourceUrl,
      title: "公开信息候选结果"
    };
  }

  if (/github/i.test(query) && /trending/i.test(query) && /weekly/i.test(query)) {
    return {
      url: "https://github.com/trending?since=weekly",
      title: "GitHub Trending 候选结果"
    };
  }

  if (/github/i.test(query) && /trending/i.test(query) && /monthly/i.test(query)) {
    return {
      url: "https://github.com/trending?since=monthly",
      title: "GitHub Trending 候选结果"
    };
  }

  if (/github/i.test(query) && /trending/i.test(query) && /daily/i.test(query)) {
    return {
      url: "https://github.com/trending?since=daily",
      title: "GitHub Trending 候选结果"
    };
  }

  if (/youtube/i.test(query) && /(美国|日本|中国|全球|音乐|游戏|科技|综合)/i.test(query)) {
    return {
      url: `https://www.bing.com/search?q=${encodeURIComponent(query)}`,
      title: "YouTube 热门候选结果"
    };
  }

  if (/steam/i.test(query) && /(热门新品|new releases|newreleases)/i.test(query)) {
    return {
      url: "https://store.steampowered.com/charts/newreleases/",
      title: "Steam 热销榜候选结果"
    };
  }

  if (/steam/i.test(query) && /(全球).*(热销榜)|steam全球热销榜/i.test(query)) {
    return {
      url: "https://store.steampowered.com/charts/topsellers/",
      title: "Steam 热销榜候选结果"
    };
  }

  if (/steam/i.test(query) && /(国区|中国区|全球|新品)/i.test(query) && !/(topsellers|top sellers)/i.test(query)) {
    return {
      url: `https://www.bing.com/search?q=${encodeURIComponent(query)}`,
      title: "Steam 热销榜候选结果"
    };
  }

  const matchedRule = DIRECT_PUBLIC_SOURCE_RULES.find((candidate) => candidate.pattern.test(query));
  if (matchedRule) {
    return {
      url: matchedRule.url,
      title: matchedRule.title
    };
  }

  return {
    url: `https://www.bing.com/search?q=${encodeURIComponent(query)}`,
    title: "公开信息候选结果"
  };
}

function buildPublicLookupSearchUrl(query: string) {
  if (/steam/i.test(query)) {
    return `https://www.bing.com/search?q=${encodeURIComponent(`site:store.steampowered.com ${query}`)}`;
  }

  if (/youtube/i.test(query)) {
    return `https://www.bing.com/search?q=${encodeURIComponent(`site:youtube.com ${query}`)}`;
  }

  if (/github/i.test(query) && /trending/i.test(query)) {
    return `https://www.bing.com/search?q=${encodeURIComponent(`site:github.com/trending ${query}`)}`;
  }

  return `https://www.bing.com/search?q=${encodeURIComponent(query)}`;
}

function looksLowQualityPublicPage(result: BrowserExtractResult) {
  const title = `${result.title ?? ""} ${result.summary ?? ""} ${result.content ?? ""}`.toLowerCase();
  const usefulLinks = result.links.filter(
    (link) => /^https?:\/\//i.test(link.href) && !/login|signin|sign in/i.test(`${link.text ?? ""} ${link.href}`)
  );

  if (/sign in|signin|log in|login|please sign in/.test(title)) {
    return true;
  }

  if (usefulLinks.length === 0) {
    return true;
  }

  return false;
}

function normalizePublicLookupItems(result: BrowserExtractResult) {
  const filtered = result.links
    .filter((link) => /^https?:\/\//i.test(link.href))
    .filter((link) => !/(bing|google)\./i.test(link.href))
    .slice(0, 8);

  if (filtered.length === 0) {
    return [
      {
        title: result.title || result.finalUrl,
        source: normalizeSource(result.finalUrl),
        href: result.finalUrl,
        summary: result.summary || result.content.slice(0, 120)
      }
    ];
  }

  return filtered.map((link) => ({
    title: link.text || link.href,
    source: normalizeSource(link.href),
    href: link.href,
    summary: result.summary || result.content.slice(0, 120)
  }));
}

export function createBrowserPublicLookupAdapter(input: {
  extractPublicPage: (url: string) => Promise<BrowserExtractResult>;
  planLookup?: PublicLookupPlanner;
}): PublicLookupAdapter {
  const planLookup = input.planLookup ?? ((query: string) => generatePublicLookupPlan(query));

  return {
    async execute(params) {
      const planned = params.preferredSourceUrl ? null : await planLookup(params.query).catch(() => null);
      const plannedCandidates =
        planned?.candidateUrls.filter((url) => /^https?:\/\//i.test(url)).slice(0, 3) ?? [];
      const fallbackTarget = inferPublicLookupTarget(params.query, params.preferredSourceUrl);
      const candidateUrls = [
        ...(params.preferredSourceUrl ? [params.preferredSourceUrl] : []),
        ...plannedCandidates,
        fallbackTarget.url
      ].filter((url, index, list) => list.indexOf(url) === index);

      let extracted: BrowserExtractResult | null = null;
      let lastTriedUrl = "";

      for (const url of candidateUrls) {
        lastTriedUrl = url;
        const candidate = await input.extractPublicPage(url);

        if (!/bing\.com\/search/i.test(url) && looksLowQualityPublicPage(candidate)) {
          continue;
        }

        extracted = candidate;
        break;
      }

      if (!extracted) {
        extracted = await input.extractPublicPage(buildPublicLookupSearchUrl(params.query));
        lastTriedUrl = buildPublicLookupSearchUrl(params.query);
      } else if (!/bing\.com\/search/i.test(lastTriedUrl) && looksLowQualityPublicPage(extracted)) {
        extracted = await input.extractPublicPage(buildPublicLookupSearchUrl(params.query));
      }

      return {
        title: fallbackTarget.title,
        items: normalizePublicLookupItems(extracted)
      };
    }
  };
}

export function inferPublicLookupFollowUpChoices(query: string): PublicLookupFollowUpChoice[] | null {
  if (/youtube/i.test(query) && !/(全球|美国|日本|中国|综合|音乐|游戏|科技)/i.test(query)) {
    return [
      {
        label: "YouTube 全球综合前10",
        detail: "按全球综合口径继续整理"
      },
      {
        label: "YouTube 美国音乐前10",
        detail: "按美国音乐口径继续整理"
      },
      {
        label: "YouTube 日本综合前10",
        detail: "按日本综合口径继续整理"
      }
    ];
  }

  if (/github/i.test(query) && /trending/i.test(query) && !/(daily|weekly|monthly)/i.test(query)) {
    return [
      {
        label: "GitHub Trending daily",
        detail: "按 daily 口径继续整理"
      },
      {
        label: "GitHub Trending weekly",
        detail: "按 weekly 口径继续整理"
      },
      {
        label: "GitHub Trending monthly",
        detail: "按 monthly 口径继续整理"
      }
    ];
  }

  if (/steam/i.test(query) && /(热销榜|topsellers|top sellers|charts)/i.test(query) && !/(全球|国区|中国区|新品)/i.test(query)) {
    return [
      {
        label: "Steam 全球热销榜",
        detail: "按全球热销口径继续整理"
      },
      {
        label: "Steam 国区热销榜",
        detail: "按国区热销口径继续整理"
      },
      {
        label: "Steam 热门新品",
        detail: "按热门新品口径继续整理"
      }
    ];
  }

  return null;
}
