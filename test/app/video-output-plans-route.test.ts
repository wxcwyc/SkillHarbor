import { beforeEach, describe, expect, test } from "vitest";

import { __resetOutputPlanStoreForTests, createOutputPlansForCampaign } from "../../src/video/output-plan/store";
import type { CampaignPlan } from "../../src/video/campaign/types";

beforeEach(() => __resetOutputPlanStoreForTests());

function arrange() {
  const campaign = {
    id: "campaign_api", jobId: "job_api", version: 1, status: "ready", videoPortraitId: "portrait_api", videoPortraitVersion: 1,
    creativeBriefId: "brief_api", creativeBriefVersion: 1, candidateIds: ["candidate_api"], generation: { mode: "deterministic" }, degradedReasons: [],
    outputs: [{ id: "output_api", angle: "视角", hypothesis: "假设", targetPlatform: "douyin", durationTargetMs: 10_000,
      timeline: [{ candidateId: "candidate_api", sourceAssetId: "asset_api", videoPortraitId: "portrait_api", portraitTimelineUnitIds: ["unit_api"], evidenceIds: ["evidence_api"], startMs: 1_000, endMs: 11_000, role: "hook", title: "片段", reason: "理由", riskFlags: [] }],
      hook: "钩子", storyline: ["hook"], caption: "文案", cta: "关注", riskNotes: [], diversityNotes: [] }],
    createdAt: "2026-07-16T00:00:00.000Z", updatedAt: "2026-07-16T00:00:00.000Z",
  } as CampaignPlan;
  return createOutputPlansForCampaign(campaign)[0]!;
}

describe("video output plans API", () => {
  test("loads, revision-updates and versions an output plan", async () => {
    const plan = arrange();
    const detail = await import("../../app/api/video/output-plans/[outputPlanId]/route");
    const loaded = await detail.GET(new Request("http://localhost"), { params: Promise.resolve({ outputPlanId: plan.id }) });
    expect((await loaded.json()).outputPlan.revision).toBe(1);

    const updated = await detail.PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ expectedRevision: 1, caption: "新文案" }) }), { params: Promise.resolve({ outputPlanId: plan.id }) });
    expect(await updated.json()).toMatchObject({ outputPlan: { revision: 2, caption: "新文案" } });

    const conflict = await detail.PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ expectedRevision: 1, caption: "旧文案" }) }), { params: Promise.resolve({ outputPlanId: plan.id }) });
    expect(conflict.status).toBe(409);

    const versions = await import("../../app/api/video/output-plans/[outputPlanId]/versions/route");
    const versioned = await versions.POST(new Request("http://localhost", { method: "POST", body: JSON.stringify({ expectedRevision: 2 }) }), { params: Promise.resolve({ outputPlanId: plan.id }) });
    const version = (await versioned.json()).version;
    expect(version).toMatchObject({ version: 1, revision: 2 });

    const root = await import("../../app/api/video/output-plans/route");
    const listed = await root.GET(new Request("http://localhost/api/video/output-plans?campaignId=campaign_api"));
    expect((await listed.json()).outputPlans).toHaveLength(1);

    const duplicateRoute = await import("../../app/api/video/output-plans/[outputPlanId]/duplicate/route");
    const duplicated = await duplicateRoute.POST(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ outputPlanId: plan.id }) });
    const duplicate = (await duplicated.json()).outputPlan;
    expect(duplicate).toMatchObject({ revision: 1, campaignId: "campaign_api" });

    const deleted = await detail.DELETE(new Request("http://localhost", { method: "DELETE", body: JSON.stringify({ expectedRevision: 1 }) }), { params: Promise.resolve({ outputPlanId: duplicate.id }) });
    expect(await deleted.json()).toMatchObject({ outputPlan: { status: "deleted", revision: 2 } });

    const restoreRoute = await import("../../app/api/video/output-plans/[outputPlanId]/versions/[versionId]/restore/route");
    const restored = await restoreRoute.POST(new Request("http://localhost", { method: "POST", body: JSON.stringify({ expectedRevision: 2 }) }), {
      params: Promise.resolve({ outputPlanId: plan.id, versionId: version.id })
    });
    expect(await restored.json()).toMatchObject({ outputPlan: { revision: 3, caption: "新文案" } });
  });
});
