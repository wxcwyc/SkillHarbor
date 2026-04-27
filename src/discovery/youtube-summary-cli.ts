import type { DiscoveryCard } from "./types";
import { getYoutubeSummary, __resetYoutubeSummaryServiceStateForTests } from "../youtube/summary-service";

type YoutubeSummaryContext = "search" | "hot" | "related";

type EnrichYoutubeCardSummariesOptions = {
  context?: YoutubeSummaryContext;
};

function parsePositiveIntEnv(name: string, fallback: number, min: number, max: number) {
  const raw = process.env[name];
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  if (Number.isNaN(parsed)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, parsed));
}

function getSummaryLimit(context: YoutubeSummaryContext) {
  if (context === "hot") {
    return parsePositiveIntEnv("SKILLHARBOR_YOUTUBE_SUMMARIZE_MAX_HOT", 4, 0, 10);
  }

  if (context === "related") {
    return parsePositiveIntEnv("SKILLHARBOR_YOUTUBE_SUMMARIZE_MAX_RELATED", 3, 0, 8);
  }

  return parsePositiveIntEnv("SKILLHARBOR_YOUTUBE_SUMMARIZE_MAX_SEARCH", 2, 0, 10);
}

export async function enrichYoutubeCardSummaries(
  cards: DiscoveryCard[],
  options: EnrichYoutubeCardSummariesOptions = {}
) {
  if (cards.length === 0) {
    return cards;
  }

  const context = options.context ?? "search";
  const limit = Math.min(getSummaryLimit(context), cards.length);
  if (limit <= 0) {
    return cards;
  }

  const next = [...cards];
  await Promise.all(
    next.slice(0, limit).map(async (card, index) => {
      if (card.source !== "youtube" || !/^https:\/\/(www\.)?youtube\.com\/watch\?/i.test(card.url)) {
        return;
      }

      const summarized = await getYoutubeSummary({
        url: card.url,
        title: card.title,
        description: card.summary
      });
      if (summarized) {
        next[index] = {
          ...card,
          summary: summarized
        };
      }
    })
  );

  return next;
}

export function __resetYoutubeSummaryCliStateForTests() {
  __resetYoutubeSummaryServiceStateForTests();
}
