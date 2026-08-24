import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import type { OutputPlan } from "../../../src/video/output-plan/types";
import { buildOutputPlanFfmpegRenderPlan } from "../../../src/youtube/highlights/render-ffmpeg";
import { executeFfmpegRenderPlan } from "../../../src/youtube/highlights/render-runner";

const run = promisify(execFile);
let workDir = "";
let sourcePath = "";
let bgmPath = "";

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "skillharbor-render-"));
  sourcePath = join(workDir, "source.mp4");
  bgmPath = join(workDir, "bgm.m4a");
  await run("ffmpeg", ["-f", "lavfi", "-i", "color=c=blue:s=320x180:r=24:d=3", "-f", "lavfi", "-i", "sine=frequency=440:duration=3", "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-y", sourcePath]);
  await run("ffmpeg", ["-f", "lavfi", "-i", "sine=frequency=220:duration=3", "-c:a", "aac", "-y", bgmPath]);
}, 20_000);

afterAll(async () => {
  if (workDir) await rm(workDir, { recursive: true, force: true });
});

describe("OutputPlan FFmpeg integration", () => {
  test("renders a vertical MP4 with mixed audio and burned subtitles", async () => {
    const outputPlan = {
      id: "output_fixture", campaignId: "campaign_fixture", campaignVersion: 1, jobId: "job_fixture", revision: 1, schemaVersion: 1, status: "active",
      sourceAssetIds: ["asset_fixture"], angle: "测试", hypothesis: "测试", targetPlatform: "douyin", hook: "", storyline: [], caption: "", cta: "", riskNotes: [], diversityNotes: [],
      activeLanguage: "zh-CN", narrationVariants: {},
      timeline: { schemaVersion: 1, clips: [
        { id: "clip_1", candidateId: "candidate_1", sourceAssetId: "asset_fixture", videoPortraitId: "portrait_1", portraitTimelineUnitIds: ["unit_1"], evidenceIds: ["evidence_1"], startMs: 0, endMs: 1_000, role: "hook", title: "一", reason: "", riskFlags: [], enabled: true },
        { id: "clip_2", candidateId: "candidate_2", sourceAssetId: "asset_fixture", videoPortraitId: "portrait_1", portraitTimelineUnitIds: ["unit_2"], evidenceIds: ["evidence_2"], startMs: 1_000, endMs: 2_200, role: "proof", title: "二", reason: "", riskFlags: [], enabled: true },
      ], subtitles: [{ id: "subtitle_1", startMs: 100, endMs: 900, text: "关键时刻", stylePreset: "clean" }], narration: [
        { id: "narration_1", startMs: 200, endMs: 1_200, text: "关键操作", evidenceIds: ["evidence_1"], voiceover: { status: "ready", artifactId: "voice_fixture", storagePath: bgmPath } },
      ], audio: { originalVolume: 0.8, voiceoverVolume: 0.9, bgm: { url: bgmPath, volume: 0.2, startMs: 300, endMs: 1_800, fadeInMs: 100, fadeOutMs: 200 } } },
      delivery: { title: "测试", description: "", tags: [], aspectRatio: "9:16", subtitleMode: "burn_in", publicationChecklist: [] },
      createdAt: "2026-07-20T00:00:00.000Z", updatedAt: "2026-07-20T00:00:00.000Z",
    } satisfies OutputPlan;
    const renderDir = join(workDir, "render");
    const outputPath = join(renderDir, "output.mp4");
    const plan = buildOutputPlanFfmpegRenderPlan({ outputPlan, aspectRatio: "9:16", subtitleMode: "burn_in", sourcePathByAssetId: { asset_fixture: sourcePath }, workDir: renderDir, outputPath });
    const result = await executeFfmpegRenderPlan(plan);
    expect(result).toEqual({ status: "rendered", outputPath });

    const durations = await Promise.all([join(renderDir, "clip-0001.mp4"), join(renderDir, "clip-0002.mp4"), join(renderDir, "joined.mp4")].map(async (path) => {
      const value = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", path]);
      return Number(value.stdout.trim());
    }));
    expect(durations[0]).toBeGreaterThan(0.9);
    expect(durations[1]).toBeGreaterThan(1.1);
    expect(durations[2]).toBeGreaterThan(2.0);

    const probe = await run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", outputPath]);
    const metadata = JSON.parse(probe.stdout) as { streams: Array<{ codec_type: string; width?: number; height?: number }>; format: { duration: string } };
    expect(metadata.streams.find((stream) => stream.codec_type === "video")).toMatchObject({ width: 1080, height: 1920 });
    expect(metadata.streams.some((stream) => stream.codec_type === "audio")).toBe(true);
    expect(Number(metadata.format.duration)).toBeGreaterThan(1.8);
    expect(Number(metadata.format.duration)).toBeLessThan(2.6);
  }, 30_000);
});
