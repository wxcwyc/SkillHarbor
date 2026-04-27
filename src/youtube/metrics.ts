import { mergeTokenUsages, type LlmTokenUsage } from "../llm/token-usage";

export type YoutubeMetricName =
  | "summary_generation"
  | "transcript_ingest"
  | "translation_hit"
  | "translation_miss"
  | "highlight_hit"
  | "highlight_miss";

export type YoutubeMetricEvent = {
  name: YoutubeMetricName;
  at: string;
  videoId?: string;
  lang?: string;
  model?: string;
  usage?: LlmTokenUsage | null;
};

const counters = new Map<YoutubeMetricName, number>();
const events: YoutubeMetricEvent[] = [];

export function recordYoutubeMetric(
  name: YoutubeMetricName,
  input: Omit<YoutubeMetricEvent, "name" | "at"> & { at?: Date } = {}
) {
  counters.set(name, (counters.get(name) ?? 0) + 1);
  events.push({
    name,
    at: (input.at ?? new Date()).toISOString(),
    videoId: input.videoId,
    lang: input.lang,
    model: input.model,
    usage: input.usage ?? null
  });
}

export function getYoutubeMetricsSnapshot() {
  const counterSnapshot = Object.fromEntries(counters.entries()) as Partial<Record<YoutubeMetricName, number>>;
  return {
    counters: counterSnapshot,
    events: [...events],
    tokenUsage: mergeTokenUsages(events.map((event) => event.usage))
  };
}

export function __resetYoutubeMetricsForTests() {
  counters.clear();
  events.length = 0;
}
