import { describe, expect, it } from "vitest";
import { buildFfmpegRenderPlan, buildOutputPlanFfmpegRenderPlan } from "../../../src/youtube/highlights/render-ffmpeg";
import type { OutputPlan } from "../../../src/video/output-plan/types";
import type { YoutubeCompositionPlan } from "../../../src/youtube/highlights/composer-types";

function makePlan(): YoutubeCompositionPlan {
  return {
    id: "plan-1",
    videoId: "local:vid1",
    profileId: "genre.fps.default",
    timelineId: "timeline-1",
    clips: [
      { sourceVideoId: "local:vid1", startMs: 5_000, endMs: 10_000, title: "First" },
      { sourceVideoId: "local:vid1", startMs: 20_000, endMs: 26_000, title: "Second" }
    ],
    audioTracks: [{ kind: "original", volumeDb: 0, fadeOutMs: 300 }],
    renderTarget: { format: "mp4", width: 1920, height: 1080, fps: 30 },
    aspectRatio: "16:9",
    exportTarget: "local",
    createdAt: "2026-06-05T00:00:00.000Z"
  };
}

describe("buildFfmpegRenderPlan", () => {
  it("builds source clip commands and concat command for a composition plan", () => {
    const renderPlan = buildFfmpegRenderPlan({
      plan: makePlan(),
      sourcePathByVideoId: { "local:vid1": "/tmp/source.mp4" },
      workDir: "/tmp/render-work",
      outputPath: "/tmp/output.mp4"
    });

    expect(renderPlan.available).toBe(true);
    if (!renderPlan.available) return;
    expect(renderPlan.commands).toHaveLength(3);
    expect(renderPlan.concatListPath).toBe("/tmp/render-work/concat.txt");
    expect(renderPlan.commands[0].args).toContain("-ss");
    expect(renderPlan.commands[0].args).toContain("5");
    expect(renderPlan.commands[0].args).toContain("-t");
    expect(renderPlan.commands[0].args).toContain("5");
    expect(renderPlan.commands[2].args).toContain("/tmp/output.mp4");
  });

  it("returns unavailable when a source path is missing", () => {
    const renderPlan = buildFfmpegRenderPlan({
      plan: makePlan(),
      sourcePathByVideoId: {},
      workDir: "/tmp/render-work",
      outputPath: "/tmp/output.mp4"
    });

    expect(renderPlan.available).toBe(false);
    if (renderPlan.available) return;
    expect(renderPlan.reason).toContain("local:vid1");
  });

  it("normalizes multi-source vertical clips and adds subtitle and BGM processing", () => {
    const outputPlan = {
      id: "output_1", campaignId: "campaign_1", campaignVersion: 1, jobId: "job_1", revision: 4, schemaVersion: 1, status: "active",
      sourceAssetIds: ["asset_a", "asset_b"], angle: "对比", hypothesis: "测试", targetPlatform: "douyin", hook: "钩子", storyline: [], caption: "文案", cta: "关注", riskNotes: [], diversityNotes: [],
      activeLanguage: "zh-CN", narrationVariants: {},
      timeline: { schemaVersion: 1, clips: [
        { id: "clip_a", candidateId: "candidate_a", sourceAssetId: "asset_a", videoPortraitId: "portrait_1", portraitTimelineUnitIds: ["unit_a"], evidenceIds: ["evidence_a"], startMs: 0, endMs: 4_000, role: "hook", title: "A", reason: "", riskFlags: [], enabled: true },
        { id: "clip_b", candidateId: "candidate_b", sourceAssetId: "asset_b", videoPortraitId: "portrait_1", portraitTimelineUnitIds: ["unit_b"], evidenceIds: ["evidence_b"], startMs: 8_000, endMs: 12_000, role: "proof", title: "B", reason: "", riskFlags: [], enabled: true },
      ], subtitles: [{ id: "subtitle_1", startMs: 500, endMs: 2_000, text: "关键时刻", stylePreset: "emphasis" }], narration: [
        { id: "narration_1", startMs: 500, endMs: 2_500, text: "关键操作", evidenceIds: ["evidence_a"], voiceover: { status: "ready", artifactId: "voice_1", storagePath: "/voice.mp3", durationMs: 1_000, playbackRate: 0.91, startOffsetMs: 250 } },
      ], audio: { originalVolume: 0.8, voiceoverVolume: 0.9, bgm: { url: "/music.mp3", volume: 0.25, startMs: 1_000, endMs: 6_000, fadeInMs: 500, fadeOutMs: 800 } },
      subtitleStyle: {
        preset: "emphasis",
        fontColor: "#FFE066",
        backgroundColor: "#101010",
        position: "bottom",
        fontSize: 42,
        effect: "shadow",
        marginV: 96,
      } },
      delivery: { title: "文案", description: "文案", tags: [], aspectRatio: "9:16", subtitleMode: "burn_in", publicationChecklist: [] },
      createdAt: "2026-07-16T00:00:00.000Z", updatedAt: "2026-07-16T00:00:00.000Z",
    } satisfies OutputPlan;
    const renderPlan = buildOutputPlanFfmpegRenderPlan({ outputPlan, aspectRatio: "9:16", subtitleMode: "burn_in", sourcePathByAssetId: { asset_a: "/a.mp4", asset_b: "/b.mp4" }, workDir: "/render", outputPath: "/render/output.mp4" });
    expect(renderPlan.available).toBe(true);
    if (!renderPlan.available) return;
    expect(renderPlan.commands[0].args.join(" ")).toContain("scale=1080:1920");
    expect(renderPlan.commands[0].args.join(" ")).toContain("crop=1080:1920");
    expect(renderPlan.commands[0].args.join(" ")).not.toContain("afade=");
    expect(renderPlan.commands[1].args).toContain("/b.mp4");
    const postProcessArgs = renderPlan.commands.at(-1)?.args.join(" ") ?? "";
    expect(postProcessArgs).toContain("-i /voice.mp3");
    expect(postProcessArgs).toContain("volume=0.9");
    expect(postProcessArgs).toContain("atempo=0.91");
    expect(postProcessArgs).toContain("adelay=750|750");
    expect(postProcessArgs).toContain("amix=inputs=3");
    expect(postProcessArgs).toContain("atrim=start=0:end=5");
    expect(postProcessArgs).toContain("adelay=1000|1000");
    expect(renderPlan.commands.at(-1)?.args.join(" ")).toContain("subtitles=");
    expect(renderPlan.commands.at(-1)?.args.join(" ")).toContain("subtitles.ass");
    const assFile = renderPlan.generatedFiles?.find((file) => file.path === "/render/subtitles.ass");
    expect(assFile?.content).toContain("PlayResX: 1080");
    expect(assFile?.content).toContain("PlayResY: 1920");
    expect(assFile?.content).toContain("Style: Default,Arial,58,&H0066E0FF");
    expect(assFile?.content).toContain(",1,1,3,2,");
    expect(assFile?.content).toContain(",220,1");
    expect(renderPlan.generatedFiles?.[0]).toMatchObject({ path: "/render/subtitles.srt" });
    expect(renderPlan.generatedFiles?.[0]?.content).toContain("关键时刻");

    const materializedPlan = buildOutputPlanFfmpegRenderPlan({
      outputPlan,
      aspectRatio: "9:16",
      subtitleMode: "burn_in",
      sourcePathByAssetId: {},
      clipMediaInputByClipId: {
        clip_a: { clipId: "clip_a", storagePath: "/segments/a.mp4", sourceOriginMs: 0, inputStartMs: 0, inputEndMs: 4_000 },
        clip_b: { clipId: "clip_b", storagePath: "/segments/b.mp4", sourceOriginMs: 5_000, inputStartMs: 3_000, inputEndMs: 7_000 },
      },
      workDir: "/render-materialized",
      outputPath: "/render-materialized/output.mp4",
    });
    expect(materializedPlan.available).toBe(true);
    if (!materializedPlan.available) return;
    expect(materializedPlan.commands[1].args).toContain("/segments/b.mp4");
    expect(materializedPlan.commands[1].args).toContain("3");
    expect(materializedPlan.commands[1].args).toContain("4");

    const horizontalPlan = buildOutputPlanFfmpegRenderPlan({
      outputPlan,
      aspectRatio: "16:9",
      subtitleMode: "burn_in",
      sourcePathByAssetId: { asset_a: "/a.mp4", asset_b: "/b.mp4" },
      workDir: "/render-horizontal",
      outputPath: "/render-horizontal/output.mp4",
    });
    expect(horizontalPlan.available).toBe(true);
    if (!horizontalPlan.available) return;
    const horizontalAssFile = horizontalPlan.generatedFiles?.find(
      (file) => file.path === "/render-horizontal/subtitles.ass",
    );
    expect(horizontalAssFile?.content).toContain("Style: Default,Arial,42,&H0066E0FF");
    expect(horizontalAssFile?.content).toContain(",96,1");
    const horizontalAss = horizontalPlan.generatedFiles?.find(
      (file) => file.path === "/render-horizontal/subtitles.ass",
    );
    expect(horizontalAss?.content).toContain("PlayResX: 1920");
    expect(horizontalAss?.content).toContain("PlayResY: 1080");
    expect(horizontalAss?.content).toContain("Style: Default,Arial,42,&H0066E0FF");
  });

  it("ignores persisted voiceover artifacts when the plan uses original audio", () => {
    const outputPlan = {
      id: "output_original", campaignId: "campaign_1", campaignVersion: 1, jobId: "job_1", revision: 1, schemaVersion: 1, status: "active",
      sourceAssetIds: ["asset_a"], angle: "教学", hypothesis: "保留讲解", targetPlatform: "youtube", hook: "", storyline: [], caption: "", cta: "", riskNotes: [], diversityNotes: [],
      activeLanguage: "zh-CN", narrationVariants: {},
      timeline: { schemaVersion: 1, clips: [{ id: "clip_a", candidateId: "candidate_a", sourceAssetId: "asset_a", videoPortraitId: "portrait_1", portraitTimelineUnitIds: ["unit_a"], evidenceIds: ["evidence_a"], startMs: 0, endMs: 4_000, role: "proof", title: "教学", reason: "", riskFlags: [], enabled: true }], subtitles: [], narration: [{ id: "narration_1", startMs: 0, endMs: 4_000, text: "不应混入", evidenceIds: ["evidence_a"], voiceover: { status: "ready", artifactId: "voice_1", storagePath: "/voice.mp3" } }], audio: { originalVolume: 1, voiceoverVolume: 0, voiceoverMode: "original", bgm: null } },
      delivery: { title: "教学", description: "", tags: [], aspectRatio: "16:9", subtitleMode: "burn_in", publicationChecklist: [] },
      createdAt: "2026-07-16T00:00:00.000Z", updatedAt: "2026-07-16T00:00:00.000Z",
    } satisfies OutputPlan;

    const renderPlan = buildOutputPlanFfmpegRenderPlan({ outputPlan, aspectRatio: "16:9", subtitleMode: "burn_in", sourcePathByAssetId: { asset_a: "/a.mp4" }, workDir: "/render-original", outputPath: "/render-original/output.mp4" });

    expect(renderPlan.available).toBe(true);
    if (!renderPlan.available) return;
    expect(renderPlan.commands.flatMap((command) => command.args)).not.toContain("/voice.mp3");
  });
});
