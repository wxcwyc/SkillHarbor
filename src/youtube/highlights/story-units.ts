import type { YoutubeHighlightTimelineRecord } from "../types";

export type StoryUnitRole = "setup" | "buildup" | "reveal" | "payoff" | "cliffhanger" | "neutral";

export type StoryUnit = {
  id: string;
  videoId: string;
  startMs: number;
  endMs: number;
  title: string;
  role: StoryUnitRole;
  preserveDialogue: boolean;
};

function inferRole(title: string): StoryUnitRole {
  const lower = title.toLowerCase();
  if (lower.includes("setup") || lower.includes("铺垫")) return "setup";
  if (lower.includes("reveal") || lower.includes("真相") || lower.includes("身份")) return "reveal";
  if (lower.includes("payoff") || lower.includes("打脸") || lower.includes("爽点")) return "payoff";
  if (lower.includes("cliff") || lower.includes("悬念")) return "cliffhanger";
  if (lower.includes("buildup") || lower.includes("冲突")) return "buildup";
  return "neutral";
}

export function buildStoryUnitsFromTimeline(timeline: YoutubeHighlightTimelineRecord): StoryUnit[] {
  return [...timeline.items]
    .filter((item) => item.enabled && item.endMs > item.startMs)
    .sort((a, b) => a.order - b.order)
    .map((item) => {
      const role = inferRole(item.title);
      return {
        id: `${timeline.id}:${item.candidateId}`,
        videoId: timeline.videoId,
        startMs: item.startMs,
        endMs: item.endMs,
        title: item.title,
        role,
        preserveDialogue: role !== "neutral"
      };
    });
}
