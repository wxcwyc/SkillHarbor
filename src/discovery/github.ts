import type { DiscoveryCard } from "./types";
import {
  makeDiscoveryFailure,
  mapUpstreamStatus,
  type DiscoveryResult
} from "./status";

export type GithubTrendingWindow = "daily" | "weekly" | "monthly";

type GithubSearchItem = {
  id: number;
  full_name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
  language?: string | null;
  updated_at?: string;
};

function normalizeRepoCard(input: {
  id: string;
  title: string;
  url: string;
  summary: string;
  recommendationReason: string;
  meta: string[];
  stars?: number;
}): DiscoveryCard {
  return {
    id: input.id,
    kind: "project",
    source: "github",
    title: input.title,
    url: input.url,
    summary: input.summary,
    recommendationReason: input.recommendationReason,
    meta: input.meta,
    metrics: input.stars ? { stars: input.stars } : {}
  };
}

function normalizeRepoName(raw: string) {
  return raw.replace(/\s+/g, "").replace("/", "/").trim();
}

function parseStarCount(raw: string) {
  const normalized = raw.replace(/,/g, "").trim();
  const parsed = Number.parseInt(normalized, 10);
  return Number.isNaN(parsed) ? undefined : parsed;
}

export function parseGithubTrendingHtml(html: string): DiscoveryCard[] {
  const articles = html.match(/<article[\s\S]*?class="Box-row"[\s\S]*?<\/article>/g) ?? [];

  return articles.flatMap((article, index) => {
    const headingMatch = article.match(/<h2[\s\S]*?>([\s\S]*?)<\/h2>/);
    const linkMatch = headingMatch?.[1]?.match(/<a[^>]*href="\/([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!linkMatch) {
      return [];
    }

    const path = linkMatch[1]?.trim();
    if (!path) {
      return [];
    }

    const title = path.replace(/\s+/g, "");
    const summaryMatch = article.match(/<p\b[^>]*>([\s\S]*?)<\/p>/);
    const summary = summaryMatch?.[1]?.replace(/<[^>]+>/g, "").trim() ?? "";
    const languageMatch = article.match(
      /<span[^>]*itemprop="programmingLanguage"[^>]*>([\s\S]*?)<\/span>/
    );
    const starsMatch = article.match(/\/stargazers"[^>]*>([\d,]+)<\/a>/);
    const stars = starsMatch?.[1] ? parseStarCount(starsMatch[1]) : undefined;
    const meta = [`Rank ${index + 1}`];

    if (languageMatch?.[1]) {
      meta.push(languageMatch[1].trim());
    }
    if (stars) {
      meta.push(`Stars ${stars}`);
    }

    return [
      normalizeRepoCard({
        id: `github:${path}`,
        title: normalizeRepoName(title),
        url: `https://github.com/${path}`,
        summary,
        recommendationReason: "",
        meta,
        stars
      })
    ];
  });
}

export function buildGithubTrendingUrl(window: GithubTrendingWindow = "daily") {
  return `https://github.com/trending?since=${window}`;
}

export async function fetchGithubTrending(
  window: GithubTrendingWindow = "daily"
): Promise<DiscoveryCard[]> {
  const response = await fetch(buildGithubTrendingUrl(window), {
    headers: {
      Accept: "text/html,application/xhtml+xml"
    }
  });

  if (!response.ok) {
    throw new Error(`GitHub Trending failed with ${response.status}`);
  }

  const html = await response.text();
  return parseGithubTrendingHtml(html);
}

export async function searchGithubRepositories(
  query: string,
  maxResults = 10
): Promise<DiscoveryCard[]> {
  const response = await fetch(
    `https://api.github.com/search/repositories?q=${encodeURIComponent(
      query
    )}&sort=stars&order=desc&per_page=${Math.min(maxResults, 10)}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        ...(process.env.GITHUB_TOKEN
          ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
          : {})
      }
    }
  );

  if (!response.ok) {
    throw new Error(`GitHub search failed with ${response.status}`);
  }

  const payload = (await response.json()) as { items?: GithubSearchItem[] };

  return (payload.items ?? []).map((item) =>
    normalizeRepoCard({
      id: `github:${item.full_name}`,
      title: item.full_name,
      url: item.html_url,
      summary: item.description ?? "",
      recommendationReason:
        item.stargazers_count >= 10000
          ? "热度已经够高，适合先判断它是否能直接帮你省下一段重复开发。"
          : "搜索相关性和热度都不错，适合快速评估是否值得继续展开。",
      meta: [
        item.language ?? "Unknown",
        `Stars ${item.stargazers_count}`,
        item.updated_at ? `Updated ${item.updated_at.slice(0, 10)}` : "Updated unknown"
      ],
      stars: item.stargazers_count
    })
  );
}

export async function searchGithubRepositoriesResult(
  query: string,
  maxResults = 10
): Promise<DiscoveryResult<DiscoveryCard>> {
  try {
    return {
      items: await searchGithubRepositories(query, maxResults),
      error: null
    };
  } catch (error) {
    const statusMatch =
      error instanceof Error ? error.message.match(/with (\d+)/) : null;
    const status = statusMatch?.[1] ? Number.parseInt(statusMatch[1], 10) : 500;

    return {
      items: [],
      error: makeDiscoveryFailure("github", mapUpstreamStatus(status))
    };
  }
}

export async function fetchGithubTrendingResult(
  window: GithubTrendingWindow = "daily"
): Promise<DiscoveryResult<DiscoveryCard>> {
  try {
    return {
      items: await fetchGithubTrending(window),
      error: null
    };
  } catch (error) {
    const statusMatch =
      error instanceof Error ? error.message.match(/with (\d+)/) : null;
    const status = statusMatch?.[1] ? Number.parseInt(statusMatch[1], 10) : 500;

    return {
      items: [],
      error: makeDiscoveryFailure("github", mapUpstreamStatus(status))
    };
  }
}
