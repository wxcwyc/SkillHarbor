import type { YoutubeCompositionPlan } from "./composer-types";
import type { YoutubeHighlightTimelineRecord } from "../types";

export type BuildCompositionPlanOptions = {
  now?: string;
};

export function buildCompositionPlanFromTimeline(
  timeline: YoutubeHighlightTimelineRecord,
  options: BuildCompositionPlanOptions = {}
): YoutubeCompositionPlan {
  const createdAt = options.now ?? new Date().toISOString();
  const clips = [...timeline.items]
    .filter((item) => item.enabled && item.endMs > item.startMs)
    .sort((a, b) => a.order - b.order)
    .map((item) => ({
      sourceVideoId: timeline.videoId,
      startMs: item.startMs,
      endMs: item.endMs,
      title: item.title,
      transition: { kind: "cut" as const }
    }));

  return {
    id: `composition:${timeline.videoId}:${timeline.id}`,
    videoId: timeline.videoId,
    profileId: timeline.profileId,
    timelineId: timeline.id,
    clips,
    audioTracks: [{ kind: "original", volumeDb: 0, fadeOutMs: 300 }],
    renderTarget: { format: "mp4", width: 1920, height: 1080, fps: 30 },
    aspectRatio: "16:9",
    exportTarget: "local",
    createdAt
  };
}
