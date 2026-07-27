import type { OutputPlan, OutputSubtitle } from "./types";

type CaptionTimeline = Pick<OutputPlan["timeline"], "narration" | "subtitles" | "subtitleStyle">;

export function narrationCaptions(plan: { timeline: CaptionTimeline }): OutputSubtitle[] {
  if (!plan.timeline.narration.length) return structuredClone(plan.timeline.subtitles);
  const stylePreset = plan.timeline.subtitleStyle?.preset ?? "clean";
  return plan.timeline.narration.map((item) => ({
    id: `caption_${item.id}`,
    clipId: item.clipId,
    startMs: item.startMs,
    endMs: item.endMs,
    text: item.text,
    stylePreset,
  }));
}
