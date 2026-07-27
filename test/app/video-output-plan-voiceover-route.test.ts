import { mkdir, writeFile } from "node:fs/promises";

import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  __resetOutputPlanStoreForTests,
  createOutputPlansForCampaign,
  updateOutputPlanVoiceovers,
} from "../../src/video/output-plan/store";
import { videoOpsStorePath } from "../../src/video/persistence";
import { createNarrationVoiceoverFingerprint } from "../../src/video/voiceover/service";
import { __resetVoiceoverGenerationForTests } from "../../src/video/voiceover/generation";
import type { CampaignPlan } from "../../src/video/campaign/types";

function campaign(): CampaignPlan {
  return {
    id: "campaign_voiceover_route",
    jobId: "job_voiceover_route",
    version: 1,
    status: "ready",
    videoPortraitId: "portrait_voiceover_route",
    videoPortraitVersion: 1,
    creativeBriefId: "brief_voiceover_route",
    creativeBriefVersion: 1,
    candidateIds: ["candidate_voiceover_route"],
    generation: { mode: "deterministic" },
    degradedReasons: [],
    outputs: [{
      id: "output_voiceover_route",
      angle: "操作视角",
      hypothesis: "更利于理解",
      targetPlatform: "douyin",
      durationTargetMs: 10_000,
      timeline: [{
        candidateId: "candidate_voiceover_route",
        sourceAssetId: "asset_voiceover_route",
        videoPortraitId: "portrait_voiceover_route",
        portraitTimelineUnitIds: ["unit_voiceover_route"],
        evidenceIds: ["evidence_voiceover_route"],
        startMs: 1_000,
        endMs: 11_000,
        role: "hook",
        title: "关键操作",
        reason: "冲突强",
        riskFlags: [],
      }],
      narration: [{
        candidateId: "candidate_voiceover_route",
        text: "关键操作出现，局面从这里发生变化。",
      }],
      hook: "先看结果",
      storyline: ["hook"],
      caption: "关键操作",
      cta: "关注复盘",
      riskNotes: [],
      diversityNotes: [],
    }],
    createdAt: "2026-07-16T00:00:00.000Z",
    updatedAt: "2026-07-16T00:00:00.000Z",
  };
}

beforeEach(() => {
  __resetOutputPlanStoreForTests();
  __resetVoiceoverGenerationForTests();
  vi.resetModules();
  vi.restoreAllMocks();
});

describe("video output plan voiceover API", () => {
  test("POST returns 202 with queued narration ids", async () => {
    const plan = createOutputPlansForCampaign(campaign())[0]!;
    const queueOutputPlanVoiceovers = vi.fn().mockReturnValue({ outputPlan: plan, queuedNarrationIds: [plan.timeline.narration[0]!.id] });
    vi.doMock("../../src/video/voiceover/generation", () => ({
      __resetVoiceoverGenerationForTests,
      queueOutputPlanVoiceovers,
    }));

    const route = await import("../../app/api/video/output-plans/[outputPlanId]/voiceover/route");
    const response = await route.POST(new Request("http://localhost/api/video/output-plans/output_voiceover_route/voiceover", {
      method: "POST",
      body: JSON.stringify({ expectedRevision: 1 }),
    }), { params: Promise.resolve({ outputPlanId: plan.id }) });

    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({
      outputPlan: { id: plan.id },
      queuedNarrationIds: [plan.timeline.narration[0]!.id],
    });
  });

  test("POST maps not found, revision conflicts and validation errors to clear statuses", async () => {
    const plan = createOutputPlansForCampaign(campaign())[0]!;
    vi.doMock("../../src/video/voiceover/generation", () => ({
      __resetVoiceoverGenerationForTests,
      queueOutputPlanVoiceovers: vi.fn()
        .mockImplementationOnce(() => { throw new Error("Output plan not found"); })
        .mockImplementationOnce(() => { throw new Error("Output plan revision conflict: expected 1, current 2"); })
        .mockImplementationOnce(() => { throw new Error("Narration id is outside the output plan boundary: forged"); }),
    }));

    const route = await import("../../app/api/video/output-plans/[outputPlanId]/voiceover/route");
    const missing = await route.POST(new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({ expectedRevision: 1 }),
    }), { params: Promise.resolve({ outputPlanId: "missing_output_plan" }) });
    const conflict = await route.POST(new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({ expectedRevision: 1 }),
    }), { params: Promise.resolve({ outputPlanId: plan.id }) });
    const invalid = await route.POST(new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({ expectedRevision: 1, narrationIds: ["forged"] }),
    }), { params: Promise.resolve({ outputPlanId: plan.id }) });

    expect(missing.status).toBe(404);
    expect(conflict.status).toBe(409);
    expect(invalid.status).toBe(422);
  });

  test("GET streams ready voiceovers with range support and content-type", async () => {
    const plan = createOutputPlansForCampaign(campaign())[0]!;
    const narration = plan.timeline.narration[0]!;
    const fingerprint = createNarrationVoiceoverFingerprint(narration, plan.timeline.audio.voice);
    const generationId = "generation_route";
    const generating = updateOutputPlanVoiceovers(plan.id, {
      expectedRevision: plan.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: fingerprint,
        voiceover: { status: "generating", generationId },
      }],
    })!;
    const storagePath = videoOpsStorePath(`media/voiceovers/${plan.id}/${narration.id}.mp3`);
    await mkdir(videoOpsStorePath(`media/voiceovers/${plan.id}`), { recursive: true });
    await writeFile(storagePath, Buffer.from("voiceover-audio"));
    updateOutputPlanVoiceovers(generating.id, {
      expectedRevision: generating.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: fingerprint,
        expectedGenerationId: generationId,
        voiceover: { status: "ready", artifactId: "artifact_route", storagePath },
      }],
    })!;

    const route = await import("../../app/api/video/output-plans/[outputPlanId]/voiceover/[narrationId]/route");
    const response = await route.GET(new Request("http://localhost", {
      headers: { range: "bytes=0-4" },
    }), { params: Promise.resolve({ outputPlanId: plan.id, narrationId: narration.id }) });

    expect(response.status).toBe(206);
    expect(response.headers.get("content-type")).toBe("audio/mpeg");
    expect(response.headers.get("content-range")).toBe("bytes 0-4/15");
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe("voice");
  });

  test("GET rejects forged storage paths outside the plan voiceover directory", async () => {
    const routePath = "../../app/api/video/output-plans/[outputPlanId]/voiceover/[narrationId]/route";
    vi.doMock("../../src/video/output-plan/store", () => ({
      getOutputPlan: () => ({
        id: "output_voiceover_route",
        timeline: {
          narration: [{
            id: "narration_output_voiceover_route",
            voiceover: { status: "ready", artifactId: "artifact_route", storagePath: "/etc/passwd" },
          }],
        },
      }),
    }));

    const route = await import(routePath);
    const response = await route.GET(new Request("http://localhost"), {
      params: Promise.resolve({ outputPlanId: "output_voiceover_route", narrationId: "narration_output_voiceover_route" }),
    });

    expect(response.status).toBe(404);
  });
});
