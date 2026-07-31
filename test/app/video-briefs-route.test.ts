import { beforeEach, describe, expect, test } from "vitest";

import { __resetCreativeBriefStoreForTests } from "../../src/video/brief/store";
import { __resetVideoPortraitStoreForTests, confirmVideoPortrait, createVideoPortrait } from "../../src/video/portrait/store";
import type { CreateVideoPortraitInput } from "../../src/video/portrait/types";

function portraitInput(): CreateVideoPortraitInput {
  return {
    jobId: "videoops_job_api",
    sourceAssetIds: ["video_asset_api"], analysisBundleIds: ["analysis_api"], evidenceIds: [], entityProfileIds: ["entity_api"],
    status: "needs_confirmation",
    contentIdentity: { contentType: "tutorial", entityName: "咖啡拉花", entityType: "topic", confidence: 0.9 },
    summary: "演示拉花步骤", structure: ["准备", "演示", "结果"],
    timelineUnits: [], valueMap: [{ dimension: "clarity", score: 0.8, evidenceIds: [] }], clipOpportunities: [],
    integrityConstraints: ["保留关键步骤"], risks: [], quality: { score: 0.8, completeness: 0.8, timedEvidenceCoverage: 0 },
    degradedReasons: [], missingContext: [], riskBoundaries: [], generation: { mode: "deterministic" },
    dependencySnapshot: { analyses: [], evidence: [], entities: [], confirmations: [] },
  };
}

beforeEach(() => {
  __resetCreativeBriefStoreForTests();
  __resetVideoPortraitStoreForTests();
});

describe("video briefs API", () => {
  test("creates, confirms and restores a versioned brief", async () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);
    const route = await import("../../app/api/video/briefs/route");
    const response = await route.POST(new Request("http://localhost/api/video/briefs", {
      method: "POST",
      body: JSON.stringify({ jobId: "videoops_job_api", videoPortraitId: portrait.id, objective: "education", targetPlatforms: ["douyin"], outputCount: 2 }),
    }));
    const created = await response.json();
    expect(response.status).toBe(201);
    expect(created.brief).toMatchObject({ videoPortraitId: portrait.id, videoPortraitVersion: 1, status: "needs_confirmation", outputCount: 2 });

    const detail = await import("../../app/api/video/briefs/[briefId]/route");
    const confirmed = await detail.PATCH(new Request("http://localhost/api/video/briefs/id", {
      method: "PATCH",
      body: JSON.stringify({ action: "confirm" }),
    }), { params: Promise.resolve({ briefId: created.brief.id }) });
    expect(await confirmed.json()).toMatchObject({ brief: { status: "confirmed" } });

    const listed = await route.GET(new Request("http://localhost/api/video/briefs?jobId=videoops_job_api"));
    expect((await listed.json()).briefs[0]).toMatchObject({ id: created.brief.id, status: "confirmed" });
  });

  test("rejects unsupported reuse and output count values", async () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);
    const { POST } = await import("../../app/api/video/briefs/route");
    for (const body of [
      { reuseMode: "entity" },
      { outputCount: 4 },
    ]) {
      const response = await POST(new Request("http://localhost/api/video/briefs", {
        method: "POST",
        body: JSON.stringify({ jobId: "videoops_job_api", videoPortraitId: portrait.id, objective: "growth", targetPlatforms: ["douyin"], ...body }),
      }));
      expect(response.status).toBe(422);
    }
  });

  test("rejects forged insight ids and multi-platform insight application", async () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);
    const { POST } = await import("../../app/api/video/briefs/route");
    const base = {
      jobId: "videoops_job_api",
      videoPortraitId: portrait.id,
      objective: "growth",
      strategyConnectionId: "connection_1",
      strategyFormat: "short-vertical",
      strategyInsightIds: ["missing_insight"],
    };

    const forged = await POST(new Request("http://localhost/api/video/briefs", {
      method: "POST",
      body: JSON.stringify({ ...base, targetPlatforms: ["youtube"] }),
    }));
    expect(forged.status).toBe(422);

    const crossPlatform = await POST(new Request("http://localhost/api/video/briefs", {
      method: "POST",
      body: JSON.stringify({
        ...base,
        targetPlatforms: ["youtube", "douyin"],
      }),
    }));
    expect(crossPlatform.status).toBe(422);
  });
});
