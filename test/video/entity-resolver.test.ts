import { describe, expect, test } from "vitest";

import { buildEntityCandidatesFromAnalysis } from "../../src/video/entities/resolver";

describe("entity resolver", () => {
  test("builds ephemeral candidates from stored analysis metadata and multimodal text", () => {
    const candidates = buildEntityCandidatesFromAnalysis({
      analysisId: "video_analysis_valorant",
      classification: {
        contentType: "game",
        confidence: 0.84,
        reasons: ["fps hud and match vocabulary"],
      },
      title: "VALORANT 1v3 clutch on Ascent",
      platformMetadata: {
        gameTitle: "VALORANT",
        channelName: "Daily Valorant Clips",
      },
      transcriptText: "This VALORANT round flips on Ascent when the player wins a 1v3 clutch.",
      ocrText: ["VALORANT", "ASCENT", "13-11"],
      visualSummary: "First-person tactical shooter HUD consistent with VALORANT gameplay on Ascent.",
    });

    expect(candidates[0]).toMatchObject({
      label: "VALORANT",
      entityType: "game",
    });
    expect(candidates[0]?.candidateId).toMatch(/^candidate:/);
    expect(candidates[0]).not.toHaveProperty("domainKey");
    expect(candidates[0]?.confidence ?? 0).toBeGreaterThan(0.8);
    expect(candidates[0]?.mentions).toEqual(
      expect.arrayContaining(["VALORANT", "Valorant"]),
    );
    expect(candidates[0]?.sourceKinds).toEqual(
      expect.arrayContaining([
        "title",
        "platform_metadata",
        "transcript",
        "ocr",
        "visual_summary",
      ]),
    );
  });

  test("falls back to a topic candidate when no specific named entity can be extracted", () => {
    const candidates = buildEntityCandidatesFromAnalysis({
      analysisId: "video_analysis_topic",
      classification: {
        contentType: "knowledge",
        confidence: 0.79,
        reasons: ["educational vocabulary"],
      },
      title: "How to structure a cold outreach script",
      transcriptText: "This lesson explains a cold outreach script, opening line, and follow-up cadence.",
      ocrText: ["cold outreach", "follow-up cadence"],
      visualSummary: "Talking-head tutorial with slides about cold outreach messaging.",
    });

    expect(candidates[0]).toMatchObject({
      label: "cold outreach script",
      entityType: "topic",
    });
    expect(candidates[0]?.candidateId).toMatch(/^candidate:/);
    expect(candidates[0]).not.toHaveProperty("domainKey");
  });

  test("does not turn internal media metadata into entity candidates", () => {
    const candidates = buildEntityCandidatesFromAnalysis({
      analysisId: "video_analysis_local",
      classification: {
        contentType: "game",
        confidence: 0.79,
        reasons: ["视频证据命中关键词：第三人称"],
      },
      platformMetadata: {
        playbackUrl: "/api/video/local-media?videoId=local%3A71715603a0c1",
        sourceId: "local:71715603a0c1",
        mimeType: "video/mp4",
        source: "local",
      },
      visualSummary: "第三人称游戏角色在中世纪城堡区域探索。",
    });

    expect(candidates.map((candidate) => candidate.label)).not.toEqual(
      expect.arrayContaining([
        "/api/video/local-media?videoId=local%3A71715603a0c1",
        "local:71715603a0c1",
        "video/mp4",
        "local",
      ]),
    );
  });

  test("does not turn sparse ASR dialogue into an entity when the file title is not useful", () => {
    const candidates = buildEntityCandidatesFromAnalysis({
      analysisId: "video_analysis_sparse_asr",
      classification: {
        contentType: "game",
        confidence: 0.9,
        reasons: ["第三人称游戏画面"],
      },
      title: "6",
      transcriptText: "... ... ... I've met more clever fools than clever minds today. ... ... ...",
      visualSummary: "第三人称角色在中世纪城堡区域持续移动。",
    });

    expect(candidates).toEqual([]);
  });

  test("uses a structured supporting source as a reviewable entity candidate", () => {
    const candidates = buildEntityCandidatesFromAnalysis({
      analysisId: "video_analysis_supporting_source",
      classification: {
        contentType: "game",
        confidence: 0.82,
        reasons: ["第三人称游戏画面"],
      },
      title: "6",
      transcriptText: "...",
      supportingSources: [{
        entityName: "Bellwright",
        sourceTitle: "Bellwright",
        sourceUrl: "https://store.steampowered.com/app/1812450/",
      }],
    });

    expect(candidates[0]).toMatchObject({
      label: "Bellwright",
      entityType: "game",
      sourceKinds: ["supporting_context"],
    });
    expect(candidates[0]?.confidence).toBeLessThan(0.75);
  });
});
