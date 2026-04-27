import type { BrowserExtractResult } from "../../browser/types";

export type RecommendationDomain = "food" | "travel" | "shopping";

const DOMAIN_PROFILES: Record<
  RecommendationDomain,
  {
    title: string;
    queryHints: string[];
    preferredHosts: string[];
  }
> = {
  food: {
    title: "餐饮候选结果",
    queryHints: ["餐厅", "推荐"],
    preferredHosts: ["site:dianping.com", "site:meituan.com"]
  },
  travel: {
    title: "出行候选结果",
    queryHints: ["路线", "交通"],
    preferredHosts: ["site:12306.cn", "site:ctrip.com"]
  },
  shopping: {
    title: "购物候选结果",
    queryHints: ["商品", "购买"],
    preferredHosts: ["site:jd.com", "site:tmall.com"]
  }
};

export type RecommendationAdapter = {
  execute: (input: {
    domain: RecommendationDomain;
    optionLabel: string;
    optionRationale: string;
    userMessage: string;
    preferenceSignals?: string[];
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

function buildRecommendationSearchUrl(input: {
  domain: RecommendationDomain;
  optionLabel: string;
  optionRationale: string;
  userMessage: string;
  preferenceSignals?: string[];
}) {
  const profile = DOMAIN_PROFILES[input.domain];
  const queryParts = [
    ...profile.queryHints,
    ...profile.preferredHosts,
    ...(input.preferenceSignals ?? []),
    input.optionLabel,
    input.optionRationale,
    input.userMessage
  ];
  const query = queryParts.filter(Boolean).join(" ");
  return `https://www.bing.com/search?q=${encodeURIComponent(query)}`;
}

function normalizeSource(href: string) {
  try {
    return new URL(href).host;
  } catch {
    return "browser";
  }
}

function scoreDomainSource(domain: RecommendationDomain, href: string) {
  const host = normalizeSource(href);

  if (domain === "food") {
    if (/(dianping|meituan|eleme|amap|gaode)/i.test(host)) {
      return 3;
    }
  }

  if (domain === "travel") {
    if (/(12306|ctrip|qunar|amap|gaode)/i.test(host)) {
      return 3;
    }
  }

  if (domain === "shopping") {
    if (/(jd\.com|taobao|tmall|pinduoduo|suning|amazon)/i.test(host)) {
      return 3;
    }
  }

  return 0;
}

function normalizeBrowserSearchItems(result: BrowserExtractResult, domain: RecommendationDomain) {
  const filtered = result.links
    .filter((link) => /^https?:\/\//i.test(link.href))
    .filter((link) => !/bing\.com/i.test(link.href))
    .map((link, index) => ({
      link,
      index,
      score: scoreDomainSource(domain, link.href)
    }))
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .slice(0, 5);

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

  return filtered.map(({ link }) => ({
    title: link.text || link.href,
    source: normalizeSource(link.href),
    href: link.href,
    summary: result.summary || result.content.slice(0, 120)
  }));
}

export function createBrowserRecommendationAdapter(input: {
  extractPublicPage: (url: string) => Promise<BrowserExtractResult>;
}): RecommendationAdapter {
  return {
    async execute(params) {
      const url = buildRecommendationSearchUrl(params);
      const extracted = await input.extractPublicPage(url);

      return {
        title: DOMAIN_PROFILES[params.domain].title,
        items: normalizeBrowserSearchItems(extracted, params.domain)
      };
    }
  };
}

export async function executeRecommendationOption(input: {
  adapter: RecommendationAdapter;
  domain: RecommendationDomain;
  optionLabel: string;
  optionRationale: string;
  userMessage: string;
  preferenceSignals?: string[];
}) {
  return input.adapter.execute({
    domain: input.domain,
    optionLabel: input.optionLabel,
    optionRationale: input.optionRationale,
    userMessage: input.userMessage,
    preferenceSignals: input.preferenceSignals
  });
}
