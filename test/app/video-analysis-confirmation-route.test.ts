import { beforeEach, describe, expect, test } from "vitest";

import { __resetVideoAnalysisStoreForTests, saveVideoAnalysisBundle } from "../../src/video/analysis-store";
import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";
import {
  __resetEntityProfileStoreForTests,
  __resetVideoAnalysisConfirmationStoreForTests,
  confirmAnalysisEntity,
  getEntityProfile,
  getVideoAnalysisConfirmation,
} from "../../src/video/entities/store";
import { buildEntityCandidatesFromAnalysis } from "../../src/video/entities/resolver";
import { __resetVideoOpsJobStoreForTests } from "../../src/video/job-store";
import type { VideoAnalysisBundle } from "../../src/video/types";
import { __resetEvidenceStoreForTests, createEvidenceRecord } from "../../src/video/evidence/store";

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoAnalysisStoreForTests();
  __resetVideoOpsJobStoreForTests();
  __resetEntityProfileStoreForTests();
  __resetVideoAnalysisConfirmationStoreForTests();
  __resetEvidenceStoreForTests();
});

function makeBundle(assetId: string, overrides: Partial<VideoAnalysisBundle> = {}): VideoAnalysisBundle {
  return {
    assetId,
    metadata: {
      title: "VALORANT 1v3 clutch on Ascent",
      description: "High rank tactical shooter round",
      durationMs: 60_000,
      source: "youtube",
    },
    transcriptText: "This VALORANT round flips on Ascent when the player wins a 1v3 clutch.",
    ocrText: ["VALORANT", "ASCENT", "13-11"],
    visualSummary: "First-person tactical shooter HUD consistent with VALORANT gameplay on Ascent.",
    signals: [],
    classification: {
      contentType: "game",
      confidence: 0.86,
      objective: "growth",
      reasons: ["game vocabulary"],
      selectedProfileId: "content.game.default",
    },
    riskSignals: [],
    createdAt: "2026-07-17T00:00:00.000Z",
    ...overrides,
  };
}

describe("video analysis confirmation api", () => {
  test("creates a stable entity profile only after confirmation and persists classification correction", async () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      title: "VALORANT 1v3 clutch on Ascent",
      platformMetadata: {
        gameTitle: "VALORANT",
        channelName: "Daily Valorant Clips",
      },
    });
    const bundle = saveVideoAnalysisBundle(makeBundle(asset.id));
    const candidates = buildEntityCandidatesFromAnalysis({
      analysisId: bundle.id,
      classification: bundle.classification,
      title: bundle.metadata.title,
      platformMetadata: asset.platformMetadata,
      transcriptText: bundle.transcriptText,
      ocrText: bundle.ocrText,
      visualSummary: bundle.visualSummary,
    });
    const valorant = candidates[0];
    const { GET, PATCH } = await import("../../app/api/video/analyses/[analysisId]/confirmation/route");

    const candidatesResponse = await GET(new Request("http://localhost/api/video/analyses/confirmation"), {
      params: Promise.resolve({ analysisId: bundle.id }),
    });
    expect(candidatesResponse.status).toBe(200);
    const candidatesBody = await candidatesResponse.json();
    expect(candidatesBody.candidates[0]).toMatchObject({ candidateId: valorant?.candidateId });
    expect(candidatesBody.candidates[0]).not.toHaveProperty("domainKey");
    expect(candidatesBody.confirmation).toBeNull();

    const response = await PATCH(new Request("http://localhost/api/video/analyses/confirmation", {
      method: "PATCH",
      body: JSON.stringify({
        classification: {
          contentType: "tutorial",
          objective: "education",
          reasons: ["user corrected from game clip to coaching breakdown"],
        },
        entity: {
          candidateId: valorant?.candidateId,
          aliases: ["Valorant"],
          officialSourceUrls: ["https://playvalorant.com/"],
        },
        confirmedBy: "tester",
      }),
    }), {
      params: Promise.resolve({ analysisId: bundle.id }),
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.entityProfile).toMatchObject({
      canonicalName: "VALORANT",
      type: "game",
      status: "confirmed",
      reuseScope: "entity",
      officialSourceUrls: ["https://playvalorant.com/"],
    });
    expect(body.entityProfile.id).toMatch(/^entity_profile_/);
    expect(body.entityProfile.domainKey).toBe(`entity:${body.entityProfile.id}`);
    expect(body.confirmation).toMatchObject({
      analysisId: bundle.id,
      assetId: asset.id,
      classification: {
        contentType: "tutorial",
        objective: "education",
      },
      entityProfileId: body.entityProfile.id,
      domainKey: body.entityProfile.domainKey,
    });

    expect(getEntityProfile(body.entityProfile.id)).toEqual(body.entityProfile);
    expect(getVideoAnalysisConfirmation(bundle.id)).toMatchObject({
      analysisId: bundle.id,
      classification: {
        contentType: "tutorial",
        objective: "education",
      },
      entityProfileId: body.entityProfile.id,
    });

    const secondResponse = await PATCH(new Request("http://localhost/api/video/analyses/confirmation", {
      method: "PATCH",
      body: JSON.stringify({
        classification: {
          contentType: "tutorial",
          objective: "education",
          reasons: ["same analysis re-confirmed"],
        },
        entity: {
          label: "VALORANT",
          entityType: "game",
          aliases: ["VAL", "Valorant"],
          officialSourceUrls: ["https://valorantesports.com/"],
        },
        confirmedBy: "reviewer",
      }),
    }), {
      params: Promise.resolve({ analysisId: bundle.id }),
    });

    expect(secondResponse.status).toBe(200);
    const secondBody = await secondResponse.json();
    expect(secondBody.entityProfile.id).toBe(body.entityProfile.id);
    expect(secondBody.entityProfile.aliases).toEqual(expect.arrayContaining(["VAL", "Valorant"]));
    expect(secondBody.entityProfile.officialSourceUrls).toEqual(
      expect.arrayContaining(["https://playvalorant.com/", "https://valorantesports.com/"]),
    );
  });

  test("rejects confirmation when the stored analysis is missing or the candidate id is invalid", async () => {
    const { PATCH } = await import("../../app/api/video/analyses/[analysisId]/confirmation/route");

    const missing = await PATCH(new Request("http://localhost/api/video/analyses/confirmation", {
      method: "PATCH",
      body: JSON.stringify({
        classification: { contentType: "game", reasons: ["unchanged"] },
        entity: { label: "VALORANT", entityType: "game" },
      }),
    }), {
      params: Promise.resolve({ analysisId: "video_analysis_missing" }),
    });
    expect(missing.status).toBe(404);

    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      platformMetadata: {
        gameTitle: "VALORANT",
      },
    });
    const bundle = saveVideoAnalysisBundle(makeBundle(asset.id));
    const invalidCandidate = await PATCH(new Request("http://localhost/api/video/analyses/confirmation", {
      method: "PATCH",
      body: JSON.stringify({
        classification: { contentType: "game", reasons: ["unchanged"] },
        entity: { candidateId: "candidate:missing", entityType: "game" },
      }),
    }), {
      params: Promise.resolve({ analysisId: bundle.id }),
    });

    expect(invalidCandidate.status).toBe(422);
    await expect(invalidCandidate.json()).resolves.toEqual({
      error: "Entity candidate does not match stored analysis",
    });
  });

  test("rejects unsafe official source urls", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
    });
    const bundle = saveVideoAnalysisBundle(makeBundle(asset.id));
    const { PATCH } = await import("../../app/api/video/analyses/[analysisId]/confirmation/route");
    const response = await PATCH(new Request("http://localhost/api/video/analyses/confirmation", {
      method: "PATCH",
      body: JSON.stringify({
        entity: {
          label: "VALORANT",
          entityType: "game",
          officialSourceUrls: ["http://127.0.0.1/admin"],
        },
      }),
    }), { params: Promise.resolve({ analysisId: bundle.id }) });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Invalid official source URL" });
  });

  test("keeps low-confidence entity confirmation scoped to the current asset", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
    });
    const bundle = saveVideoAnalysisBundle(makeBundle(asset.id, {
      metadata: { title: "boss fight", durationMs: 20_000, source: "local" },
      transcriptText: "a difficult encounter near the end",
      ocrText: [],
      visualSummary: undefined,
    }));
    const candidates = buildEntityCandidatesFromAnalysis({
      analysisId: bundle.id,
      classification: bundle.classification,
      title: bundle.metadata.title,
      transcriptText: bundle.transcriptText,
    });
    expect(candidates[0]?.confidence).toBeLessThan(0.75);

    const { PATCH } = await import("../../app/api/video/analyses/[analysisId]/confirmation/route");
    const response = await PATCH(new Request("http://localhost/api/video/analyses/confirmation", {
      method: "PATCH",
      body: JSON.stringify({ entity: { candidateId: candidates[0]?.candidateId } }),
    }), { params: Promise.resolve({ analysisId: bundle.id }) });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.entityProfile.reuseScope).toBe("asset");
    expect(body.confirmation.reuseScope).toBe("asset");
  });

  test("reports candidate, validated, and key-event counts separately", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
    });
    const bundle = saveVideoAnalysisBundle(makeBundle(asset.id, {
      signals: [],
      eventCandidates: [{
        id: "candidate_1",
        partitionId: "partition_1",
        startMs: 1_000,
        peakMs: 2_000,
        endMs: 3_000,
        score: 0.8,
        signalScores: { scene: 0.8 },
        reasons: ["scene"],
        evidenceIds: ["frame_1"],
      }],
      localEventObservations: [
        {
          id: "local_event_1",
          eventCandidateId: "candidate_1",
          partitionId: "partition_1",
          startMs: 1_000,
          peakMs: 2_000,
          endMs: 3_000,
          subject: "玩家角色",
          action: "沿石板路移动",
          result: "进入城堡区域",
          evidenceIds: ["frame_1", "frame_2"] as [string, ...string[]],
          frameReferences: [
            { timestampMs: 1_000, role: "before", evidenceIds: ["frame_1"] as [string, ...string[]] },
            { timestampMs: 2_000, role: "peak", evidenceIds: ["frame_2"] as [string, ...string[]] },
          ],
          confidence: 0.86,
          uncertainty: [],
        },
        {
          id: "local_event_incomplete",
          eventCandidateId: "candidate_1",
          partitionId: "partition_1",
          startMs: 1_000,
          peakMs: 2_000,
          endMs: 3_000,
          subject: "玩家角色",
          action: "",
          result: "进入城堡区域",
          evidenceIds: ["frame_1"] as [string, ...string[]],
          frameReferences: [
            { timestampMs: 2_000, role: "peak", evidenceIds: ["frame_1"] as [string, ...string[]] },
          ],
          confidence: 0.8,
          uncertainty: [],
        },
        {
          id: "local_event_low_confidence",
          eventCandidateId: "candidate_2",
          partitionId: "partition_1",
          startMs: 4_000,
          peakMs: 5_000,
          endMs: 6_000,
          subject: "玩家角色",
          action: "靠近大厅出口",
          result: "可能进入室外区域",
          evidenceIds: ["frame_2"] as [string, ...string[]],
          frameReferences: [
            { timestampMs: 5_000, role: "peak", evidenceIds: ["frame_2"] as [string, ...string[]] },
          ],
          confidence: 0.62,
          uncertainty: ["画面被遮挡"],
        },
      ],
      globalUnderstanding: {
        status: "completed",
        theme: "角色进入城堡区域",
        contentStructure: ["移动", "到达"],
        entities: ["玩家角色"],
        keyEventIds: ["local_event_1", "local_event_incomplete", "local_event_low_confidence"],
        valueOpportunities: ["环境展示"],
        missingContext: [],
        risks: [],
        evidenceIds: ["frame_1"],
        confidence: 0.8,
      },
    }));
    const { GET } = await import("../../app/api/video/analyses/[analysisId]/confirmation/route");

    const response = await GET(new Request("http://localhost/api/video/analyses/confirmation"), {
      params: Promise.resolve({ analysisId: bundle.id }),
    });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.information).toMatchObject({
      visualCandidates: 1,
      validatedVisualEvents: 2,
      keyEvents: 1,
    });
  });

  test("uses an associated supporting source title as an entity candidate", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "6",
    });
    const bundle = saveVideoAnalysisBundle(makeBundle(asset.id, {
      metadata: { title: "6", durationMs: 60_000, source: "local" },
      transcriptText: "... I've met more clever fools than clever minds today. ...",
      ocrText: [],
      visualSummary: "第三人称角色在中世纪城堡区域探索。",
    }));
    createEvidenceRecord({
      assetId: asset.id,
      kind: "user",
      sourceTitle: "Bellwright",
      sourceUrl: "https://store.steampowered.com/app/1812450/",
      text: "资料摘要\n这是一款中世纪角色扮演游戏。",
      capturedAt: "2026-07-23T00:00:00.000Z",
      factKind: "context",
    });
    createEvidenceRecord({
      assetId: asset.id,
      kind: "user",
      entityName: "local:technical-id",
      sourceTitle: "local:technical-id",
      sourceUrl: "https://example.com/technical",
      text: "内部技术标识不能作为实体。",
      capturedAt: "2026-07-23T00:00:00.000Z",
      factKind: "context",
    });
    const { GET } = await import("../../app/api/video/analyses/[analysisId]/confirmation/route");

    const response = await GET(new Request("http://localhost/api/video/analyses/confirmation"), {
      params: Promise.resolve({ analysisId: bundle.id }),
    });
    const body = await response.json();

    expect(body.candidates[0]).toMatchObject({
      label: "Bellwright",
      entityType: "game",
      sourceKinds: ["supporting_context"],
    });
  });

  test("does not use job-only evidence as an entity candidate for every asset in the job", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "6",
    });
    const bundle = saveVideoAnalysisBundle(makeBundle(asset.id, {
      metadata: { title: "6", durationMs: 60_000, source: "local" },
      transcriptText: "...",
      ocrText: [],
      visualSummary: "第三人称角色在场景中移动。",
      technicalMetadata: { analysisJobId: "job_shared" },
    }));
    createEvidenceRecord({
      jobId: "job_shared",
      kind: "user",
      entityName: "Unrelated Product",
      sourceTitle: "Unrelated Product",
      sourceUrl: "https://example.com/product",
      text: "另一个素材的产品资料。",
      capturedAt: "2026-07-23T00:00:00.000Z",
      factKind: "context",
    });
    createEvidenceRecord({
      assetId: asset.id,
      kind: "user",
      sourceTitle: "notes.txt",
      text: "用户补充的视频背景，不包含结构化对象名称。",
      capturedAt: "2026-07-23T00:00:00.000Z",
      factKind: "context",
    });
    const { GET } = await import("../../app/api/video/analyses/[analysisId]/confirmation/route");

    const response = await GET(new Request("http://localhost/api/video/analyses/confirmation"), {
      params: Promise.resolve({ analysisId: bundle.id }),
    });
    const body = await response.json();

    expect(body.candidates).toEqual([]);
    expect(body.information.entityReferenceSources).toBe(0);
  });

  test("requires reconfirmation when a persisted entity label is ASR noise", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "6",
    });
    const bundle = saveVideoAnalysisBundle(makeBundle(asset.id, {
      metadata: { title: "6", durationMs: 60_000, source: "local" },
      transcriptText: "...",
      transcriptSegments: [
        { id: "noise", startMs: 0, endMs: 1_000, text: "... ...", source: "asr" },
        { id: "speech", startMs: 2_000, endMs: 3_000, text: "向前走", source: "asr" },
      ],
      ocrText: [],
      visualSummary: "第三人称角色在场景中移动。",
    }));
    confirmAnalysisEntity({
      analysisId: bundle.id,
      assetId: asset.id,
      classification: bundle.classification,
      entity: {
        label: "... ... ... I've met more clever fools than clever minds today. ... ... ...",
        entityType: "game",
        confidence: 0.72,
      },
    });
    const { GET } = await import("../../app/api/video/analyses/[analysisId]/confirmation/route");

    const response = await GET(new Request("http://localhost/api/video/analyses/confirmation"), {
      params: Promise.resolve({ analysisId: bundle.id }),
    });
    const body = await response.json();

    expect(body.confirmation).toBeNull();
    expect(body.confirmationNeedsReview).toBe(true);
    expect(body.information.meaningfulTranscriptSegments).toBe(1);
  });

  test("uses the global video theme instead of concatenated event descriptions for the confirmation summary", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
    });
    const bundle = saveVideoAnalysisBundle(makeBundle(asset.id, {
      semanticSegments: [{
        id: "event_1",
        startMs: 1_000,
        endMs: 3_000,
        summary: "玩家角色向前移动，随后继续向前移动",
        evidenceIds: ["frame_1"],
      }],
      globalUnderstanding: {
        status: "completed",
        theme: "一段以中世纪城堡环境探索为主的第三人称游戏视频。",
        contentStructure: ["角色依次穿过城堡内外区域"],
        entities: ["玩家角色"],
        keyEventIds: ["event_1"],
        valueOpportunities: ["环境展示"],
        missingContext: [],
        risks: [],
        evidenceIds: ["frame_1"],
        confidence: 0.82,
      },
    }));
    const { GET } = await import("../../app/api/video/analyses/[analysisId]/confirmation/route");

    const response = await GET(new Request("http://localhost/api/video/analyses/confirmation"), {
      params: Promise.resolve({ analysisId: bundle.id }),
    });
    const body = await response.json();

    expect(body.information.summary).toBe("一段以中世纪城堡环境探索为主的第三人称游戏视频。");
  });
});
