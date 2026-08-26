import type { NarrationItem, OutputAudioSettings, OutputSubtitle, OutputTimelineV1, VoiceoverMode } from "../../video/output-plan/types";

function clone(timeline: OutputTimelineV1) {
  return structuredClone(timeline);
}

function redistributeNarrationToSubtitles(text: string, subtitles: OutputSubtitle[]) {
  if (!text.trim() || subtitles.length === 0) return subtitles;
  const characters = [...text.trim()];
  const durations = subtitles.map((item) => Math.max(1, item.endMs - item.startMs));
  const totalDuration = durations.reduce((sum, duration) => sum + duration, 0);
  const boundaries = [0];
  let elapsed = 0;
  const canKeepEveryCueNonEmpty = characters.length >= subtitles.length;
  for (let index = 0; index < subtitles.length - 1; index += 1) {
    elapsed += durations[index]!;
    const minimum = boundaries.at(-1)! + (canKeepEveryCueNonEmpty ? 1 : 0);
    const maximum = characters.length - (canKeepEveryCueNonEmpty ? subtitles.length - index - 1 : 0);
    let boundary = Math.max(minimum, Math.min(maximum, Math.round((elapsed / totalDuration) * characters.length)));
    for (let distance = 0; distance <= 12; distance += 1) {
      const after = boundary + distance;
      const before = boundary - distance;
      if (after <= maximum && /[。！？；，]/.test(characters[after - 1] ?? "")) {
        boundary = after;
        break;
      }
      if (before >= minimum && /[。！？；，]/.test(characters[before - 1] ?? "")) {
        boundary = before;
        break;
      }
    }
    boundaries.push(boundary);
  }
  boundaries.push(characters.length);
  return subtitles.map((subtitle, index) => ({
    ...subtitle,
    text: characters.slice(boundaries[index], boundaries[index + 1]).join(""),
  }));
}

function retimeBoundTracks(timeline: OutputTimelineV1) {
  let cursorMs = 0;
  const bounds = new Map<string, { startMs: number; endMs: number }>();
  for (const clip of timeline.clips) {
    if (!clip.enabled) continue;
    const startMs = cursorMs;
    cursorMs += Math.max(0, clip.endMs - clip.startMs);
    bounds.set(clip.id, { startMs, endMs: cursorMs });
  }
  timeline.subtitles = timeline.subtitles.map((item) => {
    const range = item.clipId ? bounds.get(item.clipId) : null;
    return range ? { ...item, ...range } : item;
  });
  timeline.narration = timeline.narration.map((item) => {
    const range = item.clipId ? bounds.get(item.clipId) : null;
    if (range) return { ...item, ...range };
    return timeline.narration.length === 1
      ? { ...item, startMs: 0, endMs: cursorMs }
      : item;
  });
  return timeline;
}

export function reorderClip(timeline: OutputTimelineV1, clipId: string, targetId: string) {
  const next = clone(timeline);
  const from = next.clips.findIndex((clip) => clip.id === clipId);
  const to = next.clips.findIndex((clip) => clip.id === targetId);
  if (from < 0 || to < 0 || from === to) return next;
  const [clip] = next.clips.splice(from, 1);
  next.clips.splice(to, 0, clip!);
  return retimeBoundTracks(next);
}

export function trimClip(timeline: OutputTimelineV1, clipId: string, update: { startMs?: number; endMs?: number }) {
  const next = clone(timeline);
  const clip = next.clips.find((item) => item.id === clipId);
  if (!clip) return next;
  const startMs = Math.max(0, update.startMs ?? clip.startMs);
  const endMs = update.endMs ?? clip.endMs;
  if (endMs - startMs < 500) return next;
  clip.startMs = startMs;
  clip.endMs = endMs;
  return retimeBoundTracks(next);
}

export function splitClip(timeline: OutputTimelineV1, clipId: string, atMs: number) {
  const next = clone(timeline);
  const index = next.clips.findIndex((clip) => clip.id === clipId);
  if (index < 0) return next;
  const clip = next.clips[index]!;
  if (atMs - clip.startMs < 500 || clip.endMs - atMs < 500) throw new Error("Split point must leave at least 500ms on both sides");
  const suffix = Math.round(atMs);
  next.clips.splice(index, 1,
    { ...clip, id: `${clip.id}_a_${suffix}`, endMs: atMs, title: `${clip.title} A` },
    { ...clip, id: `${clip.id}_b_${suffix}`, startMs: atMs, title: `${clip.title} B` },
  );
  const firstId = next.clips[index]!.id;
  next.subtitles = next.subtitles.map((item) => item.clipId === clipId ? { ...item, clipId: firstId } : item);
  next.narration = next.narration.map((item) => item.clipId === clipId ? { ...item, clipId: firstId } : item);
  return retimeBoundTracks(next);
}

export function deleteClip(timeline: OutputTimelineV1, clipId: string) {
  const next = clone(timeline);
  next.clips = next.clips.filter((clip) => clip.id !== clipId);
  next.subtitles = next.subtitles.filter((item) => item.clipId !== clipId);
  next.narration = next.narration.filter((item) => item.clipId !== clipId);
  return retimeBoundTracks(next);
}

export function toggleClipEnabled(timeline: OutputTimelineV1, clipId: string) {
  const next = clone(timeline);
  const clip = next.clips.find((item) => item.id === clipId);
  if (clip) clip.enabled = !clip.enabled;
  return retimeBoundTracks(next);
}

export function addSubtitle(timeline: OutputTimelineV1, subtitle: Omit<OutputSubtitle, "id">) {
  if (!subtitle.text.trim() || subtitle.endMs <= subtitle.startMs) throw new Error("Subtitle text and time range are required");
  const next = clone(timeline);
  next.subtitles.push({ ...subtitle, text: subtitle.text.trim(), id: `subtitle_${Math.random().toString(36).slice(2, 10)}` });
  return next;
}

export function updateSubtitle(timeline: OutputTimelineV1, id: string, update: Partial<Omit<OutputSubtitle, "id">>) {
  const next = clone(timeline);
  const subtitle = next.subtitles.find((item) => item.id === id);
  if (!subtitle) return next;
  Object.assign(subtitle, update);
  return next;
}

export function deleteSubtitle(timeline: OutputTimelineV1, id: string) {
  const next = clone(timeline);
  next.subtitles = next.subtitles.filter((subtitle) => subtitle.id !== id);
  return next;
}

export function addNarration(timeline: OutputTimelineV1, narration: Omit<NarrationItem, "id" | "voiceover">) {
  if (!narration.text.trim() || narration.endMs <= narration.startMs || narration.evidenceIds.length === 0) throw new Error("Narration text, time range and evidence are required");
  const next = clone(timeline);
  next.narration.push({
    ...structuredClone(narration),
    text: narration.text.trim(),
    evidenceIds: [...new Set(narration.evidenceIds)],
    id: `narration_${Math.random().toString(36).slice(2, 10)}`,
    voiceover: { status: "queued" },
  });
  return next;
}

export function updateNarration(timeline: OutputTimelineV1, id: string, update: Partial<Pick<NarrationItem, "text" | "startMs" | "endMs">>) {
  const next = clone(timeline);
  const narration = next.narration.find((item) => item.id === id);
  if (!narration) return next;
  Object.assign(narration, update, { voiceover: { status: "queued" } });
  if (typeof update.text === "string" && next.narration.length === 1) {
    next.subtitles = redistributeNarrationToSubtitles(update.text, next.subtitles);
  }
  return next;
}

export function deleteNarration(timeline: OutputTimelineV1, id: string) {
  const next = clone(timeline);
  next.narration = next.narration.filter((item) => item.id !== id);
  return next;
}

export function updateAudio(timeline: OutputTimelineV1, update: Partial<OutputAudioSettings>) {
  const next = clone(timeline);
  next.audio = {
    originalVolume: update.originalVolume ?? next.audio.originalVolume,
    voiceoverVolume: update.voiceoverVolume ?? next.audio.voiceoverVolume,
    voiceoverMode: update.voiceoverMode ?? next.audio.voiceoverMode,
    voiceoverStrategy: update.voiceoverStrategy === undefined
      ? next.audio.voiceoverStrategy
      : structuredClone(update.voiceoverStrategy),
    voice: update.voice === undefined ? next.audio.voice : structuredClone(update.voice),
    bgm: update.bgm === undefined ? next.audio.bgm : structuredClone(update.bgm),
  };
  return next;
}

export function updateVoiceoverMode(timeline: OutputTimelineV1, mode: VoiceoverMode) {
  const next = clone(timeline);
  const currentStrategy = next.audio.voiceoverStrategy;
  next.audio.voiceoverMode = mode;
  next.audio.voiceoverStrategy = {
    source: "user_override",
    version: currentStrategy?.version ?? "voiceover-policy-v1",
    contentType: currentStrategy?.contentType ?? "unknown",
    objective: currentStrategy?.objective ?? "growth",
    reason: `用户在成片编辑中选择${mode === "original" ? "保留原声" : mode === "commentary" ? "短评配音" : "连续配音"}`,
  };
  if (mode === "original") {
    next.audio.originalVolume = 1;
    next.audio.voiceoverVolume = 0;
    next.subtitles = [];
    next.narration = [];
  } else if (mode === "commentary") {
    next.audio.originalVolume = 0.8;
    next.audio.voiceoverVolume = 0.9;
  } else {
    next.audio.originalVolume = 0.2;
    next.audio.voiceoverVolume = 1;
  }
  return next;
}
