import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getYouTubeConnections } from "../../app/api/youtube/connections/route";
import {
  GET as getPublicationPerformanceRoute,
} from "../../app/api/video/publications/[publicationId]/performance/route";
import {
  GET as listPublicationsRoute,
  POST as createPublicationRoute,
} from "../../app/api/video/publications/route";
import { POST as acceptInsightRoute } from "../../app/api/video/strategy-insights/[insightId]/accept/route";
import { GET as listInsightsRoute } from "../../app/api/video/strategy-insights/route";
import { createCreativeBrief } from "../../src/video/brief/service";
import {
  __resetCreativeBriefStoreForTests,
  confirmCreativeBrief,
  getCreativeBrief,
} from "../../src/video/brief/store";
import { createCampaignPlan, __resetCampaignPlanStoreForTests } from "../../src/video/campaign/store";
import {
  openPublishingDatabase,
  type PublishingDatabase,
} from "../../src/video/publishing/database";
import {
  createEvaluationService,
  createPublishingEvaluationRepository,
} from "../../src/video/publishing/evaluation-service";
import {
  createPerformanceService,
  PERFORMANCE_WINDOWS,
} from "../../src/video/publishing/performance-service";
import {
  getOutputPlan,
  createOutputPlansForCampaign,
  updateOutputPlan,
  __resetOutputPlanStoreForTests,
} from "../../src/video/output-plan/store";
import {
  getPublicationRouteService,
} from "../../src/video/publishing/publication-route-service";
import { createPublishingJobQueue } from "../../src/video/publishing/job-queue";
import { createPublishingWorker } from "../../src/video/publishing/worker";
import {
  createPublishingStrategyInsightRepository,
  createStrategyInsightService,
} from "../../src/video/publishing/strategy-insights";
import { closeSharedPublishingDatabase, resetSharedPublishingDatabaseForTests } from "../../src/video/publishing/shared-database";
import type {
  PerformanceMetrics,
  PerformanceSnapshot,
  Publication,
  PublicationMetadataSnapshot,
  PublicationStrategySnapshot,
} from "../../src/video/publishing/types";
import {
  YOUTUBE_ANALYTICS_SCOPE,
  collectYouTubeAnalytics,
} from "../../src/video/publishing/youtube-analytics";
import {
  YOUTUBE_REQUIRED_SCOPES,
  createYouTubeOAuthService,
} from "../../src/video/publishing/youtube-oauth";
import { uploadToYouTube } from "../../src/video/publishing/youtube-upload";
import { __resetVideoPortraitStoreForTests, confirmVideoPortrait, createVideoPortrait } from "../../src/video/portrait/store";
import type { CreateVideoPortraitInput } from "../../src/video/portrait/types";
import {
  createRenderArtifact,
  createRenderJob,
  updateRenderJob,
  __resetRenderStoreForTests,
} from "../../src/video/render/store";
import { replacePortraitSlices, __resetPortraitSliceStoreForTests } from "../../src/video/slices/store";
import type { SavePortraitSliceInput } from "../../src/video/slices/types";

const baseNow = "2026-07-31T08:00:00.000Z";
const processingCompletedAt = "2026-07-31T08:01:02.000Z";
const redirectUri = "https://skillharbor.test/api/youtube/oauth/callback";
const clientSecret = "youtube-client-secret-sensitive";
const authorizationCode = "oauth-code-sensitive";
const refreshToken = "refresh-token-sensitive";
const resumableSessionUrl =
  "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session-secret";
const forbiddenSurfaceTerms = [
  "refresh_token",
  "access_token",
  "client_secret",
  refreshToken,
  clientSecret,
  authorizationCode,
  resumableSessionUrl,
];

type WindowName = PerformanceSnapshot["window"];

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      "content-type": "application/json",
      ...init.headers,
    },
  });
}

function portraitInput(
  jobId: string,
  overrides: Partial<CreateVideoPortraitInput> = {},
): CreateVideoPortraitInput {
  return {
    jobId,
    sourceAssetIds: ["video_asset_1"],
    analysisBundleIds: ["analysis_1"],
    evidenceIds: ["evidence_1", "evidence_2"],
    entityProfileIds: ["entity_valorant"],
    status: "needs_confirmation",
    contentIdentity: {
      contentType: "game",
      entityName: "Valorant",
      entityType: "game",
      confidence: 0.95,
    },
    summary: "一局排位中的残局反杀",
    structure: ["setup", "conflict", "payoff"],
    timelineUnits: [
      {
        id: "unit_hook",
        sourceAssetId: "video_asset_1",
        analysisBundleId: "analysis_1",
        semanticSegmentIds: ["segment_1"],
        startMs: 1_000,
        endMs: 8_000,
        role: "hook",
        summary: "突然遭遇强敌",
        evidenceIds: ["evidence_1"],
        valueDimensions: ["emotion", "novelty"],
        riskFlags: [],
      },
      {
        id: "unit_proof",
        sourceAssetId: "video_asset_1",
        analysisBundleId: "analysis_1",
        semanticSegmentIds: ["segment_2"],
        startMs: 8_000,
        endMs: 18_000,
        role: "proof",
        summary: "连续精准操作",
        evidenceIds: ["evidence_2"],
        valueDimensions: ["skill", "proof"],
        riskFlags: [],
      },
      {
        id: "unit_payoff",
        sourceAssetId: "video_asset_1",
        analysisBundleId: "analysis_1",
        semanticSegmentIds: ["segment_3"],
        startMs: 18_000,
        endMs: 28_000,
        role: "payoff",
        summary: "完成残局反杀",
        evidenceIds: ["evidence_2"],
        valueDimensions: ["emotion", "skill"],
        riskFlags: [],
      },
    ],
    valueMap: [
      { dimension: "emotion", score: 0.91, evidenceIds: ["evidence_1"] },
      { dimension: "novelty", score: 0.85, evidenceIds: ["evidence_1"] },
      { dimension: "skill", score: 0.95, evidenceIds: ["evidence_2"] },
      { dimension: "proof", score: 0.82, evidenceIds: ["evidence_2"] },
    ],
    clipOpportunities: [
      {
        id: "opportunity_1",
        timelineUnitIds: ["unit_hook"],
        role: "hook",
        reason: "开场冲突明确",
        evidenceIds: ["evidence_1"],
        score: 0.93,
      },
      {
        id: "opportunity_2",
        timelineUnitIds: ["unit_proof"],
        role: "proof",
        reason: "能证明操作价值",
        evidenceIds: ["evidence_2"],
        score: 0.9,
      },
      {
        id: "opportunity_3",
        timelineUnitIds: ["unit_payoff"],
        role: "payoff",
        reason: "结果足够强",
        evidenceIds: ["evidence_2"],
        score: 0.88,
      },
    ],
    integrityConstraints: ["保留交战上下文"],
    risks: [],
    quality: { score: 0.9, completeness: 1, timedEvidenceCoverage: 1 },
    degradedReasons: [],
    missingContext: [],
    riskBoundaries: [],
    generation: { mode: "deterministic" },
    dependencySnapshot: { analyses: [], evidence: [], entities: [], confirmations: [] },
    ...overrides,
  };
}

function portraitSliceInput(
  portrait: { id: string; jobId: string; version: number },
  input: Pick<
    SavePortraitSliceInput,
    | "sourceAssetId"
    | "portraitTimelineUnitIds"
    | "startMs"
    | "endMs"
    | "role"
    | "semanticSummary"
    | "evidenceIds"
    | "suggestedUses"
  >,
): SavePortraitSliceInput {
  return {
    jobId: portrait.jobId,
    videoPortraitId: portrait.id,
    videoPortraitVersion: portrait.version,
    valueDimensions: ["emotion", "skill"],
    valueScores: [],
    enabled: true,
    qualityScore: 0.85,
    integrityRisk: { constraints: [], riskFlags: [], avoidReasons: [] },
    ...input,
  };
}

function performanceMetrics(
  views: number,
  overrides: Partial<PerformanceMetrics> = {},
): PerformanceMetrics {
  return {
    views,
    engagedViews: null,
    averageViewDuration: 22,
    averageViewPercentage: 64,
    estimatedMinutesWatched: 40,
    likes: 11,
    comments: 3,
    shares: 4,
    subscribersGained: 6,
    subscribersLost: 1,
    ...overrides,
  };
}

function snapshotForWindow(
  publicationId: string,
  window: WindowName,
  metrics: PerformanceMetrics,
): PerformanceSnapshot {
  return {
    id: `snapshot-${publicationId}-${window}`,
    publicationId,
    window,
    capturedAt: "2026-07-24T08:00:00.000Z",
    dataThroughDate: "2026-07-23",
    status: "ready",
    metrics,
    rawResponseRef: `sha256:${publicationId}-${window}`,
  };
}

function scanNoSecrets(values: unknown[], context: string): void {
  const serialized = values
    .map((value) =>
      typeof value === "string" ? value : JSON.stringify(value),
    )
    .join("\n");
  for (const term of forbiddenSurfaceTerms) {
    expect(
      serialized,
      `${context} unexpectedly exposed secret material: ${term}`,
    ).not.toContain(term);
  }
}

function publishingPublication(
  id: string,
  connectionId: string,
  strategyOverrides: Partial<PublicationStrategySnapshot> = {},
  metadataOverrides: Partial<PublicationMetadataSnapshot> = {},
): Publication {
  return {
    id,
    outputPlanId: `output-plan-${id}`,
    outputPlanRevision: 1,
    renderArtifactId: `artifact-${id}`,
    renderArtifactFingerprint: `render-path-${id}`,
    connectionId,
    platform: "youtube",
    metadataSnapshot: {
      title: `标题 ${id}`,
      description: `描述 ${id}`,
      tags: ["Valorant", "残局"],
      coverText: "残局判断",
      pinnedComment: "订阅频道继续看后续复盘",
      ...metadataOverrides,
    },
    strategySnapshot: {
      objective: "growth",
      strategy: "尽早说明残局价值并引导订阅",
      targetAudience: "Valorant玩家",
      contentType: "game",
      entityId: "entity_valorant",
      entityName: "Valorant",
      segmentStructure: [],
      narration: "冻结的旧视频解说",
      cta: "订阅频道继续看后续复盘",
      titleAngle: "残局判断",
      format: "short-vertical",
      aspectRatio: "9:16",
      enabledClipRoles: ["hook", "proof", "payoff"],
      narrationStyle: { language: "zh-CN", voice: "alloy", speed: 1 },
      durationMs: 28_000,
      renderFingerprint: `fingerprint-${id}`,
      ...strategyOverrides,
    },
    privacyStatus: "public",
    scheduledAt: null,
    publishedAt: "2026-07-16T08:00:00.000Z",
    providerVideoId: `video-${id}`,
    providerUrl: `https://youtube.example/watch?v=video-${id}`,
    status: "published",
    idempotencyKey: `key-${id}`,
    createdAt: "2026-07-16T08:00:00.000Z",
    updatedAt: "2026-07-16T08:00:00.000Z",
  };
}

class FakeYouTubeProvider {
  readonly logs: string[] = [];

  private uploadChunkRequests = 0;
  private uploadInterruptionThrown = false;
  private providerVideoId = "youtube-video-target";
  private processingChecks = 0;
  private refreshedTokenIndex = 0;

  async fetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(String(input));
    this.logs.push(`${init?.method ?? "GET"} ${url.origin}${url.pathname}${url.search}`);
    if (url.origin === "https://oauth2.googleapis.com" && url.pathname === "/token") {
      const body = new URLSearchParams(String(init?.body ?? ""));
      const grantType = body.get("grant_type");
      if (grantType === "authorization_code") {
        expect(body.get("code")).toBe(authorizationCode);
        expect(body.get("client_secret")).toBe(clientSecret);
        return jsonResponse({
          access_token: "oauth-access-token-secret",
          expires_in: 3600,
          refresh_token: refreshToken,
          scope: YOUTUBE_REQUIRED_SCOPES.join(" "),
          token_type: "Bearer",
        });
      }
      if (grantType === "refresh_token") {
        expect(body.get("refresh_token")).toBe(refreshToken);
        expect(body.get("client_secret")).toBe(clientSecret);
        this.refreshedTokenIndex += 1;
        return jsonResponse({
          access_token: `oauth-refreshed-token-${this.refreshedTokenIndex}`,
          expires_in: 1800,
          scope: YOUTUBE_REQUIRED_SCOPES.join(" "),
          token_type: "Bearer",
        });
      }
    }

    if (
      url.origin === "https://www.googleapis.com" &&
      url.pathname === "/youtube/v3/channels"
    ) {
      return jsonResponse({
        items: [{ id: "channel-1", snippet: { title: "Valorant Channel" } }],
      });
    }

    if (
      url.origin === "https://www.googleapis.com" &&
      url.pathname === "/upload/youtube/v3/videos" &&
      init?.method === "POST"
    ) {
      return new Response(null, {
        status: 200,
        headers: { location: resumableSessionUrl },
      });
    }

    if (
      url.origin === "https://www.googleapis.com" &&
      url.pathname === "/upload/youtube/v3/videos" &&
      init?.method === "PUT"
    ) {
      const contentRange = new Headers(init.headers).get("content-range");
      if (contentRange?.startsWith("bytes */")) {
        return new Response(null, {
          status: 308,
          headers: { range: "bytes=0-524287" },
        });
      }
      this.uploadChunkRequests += 1;
      if (this.uploadChunkRequests === 1) {
        return new Response(null, {
          status: 308,
          headers: { range: "bytes=0-524287" },
        });
      }
      if (!this.uploadInterruptionThrown) {
        this.uploadInterruptionThrown = true;
        throw new TypeError("simulated network interruption");
      }
      return jsonResponse({ id: this.providerVideoId }, { status: 200 });
    }

    if (
      url.origin === "https://www.googleapis.com" &&
      url.pathname === "/youtube/v3/videos"
    ) {
      const part = url.searchParams.get("part");
      if (part === "status,processingDetails") {
        if (this.processingChecks === 0) {
          this.processingChecks += 1;
          return jsonResponse({
            items: [
              {
                id: this.providerVideoId,
                processingDetails: { processingStatus: "processing" },
              },
            ],
          });
        }
        return jsonResponse({
          items: [
            {
              id: this.providerVideoId,
              status: {
                uploadStatus: "processed",
              },
              processingDetails: { processingStatus: "succeeded" },
            },
          ],
        });
      }
      return jsonResponse({
        items: [
          {
            statistics: {
              viewCount: "150",
              likeCount: null,
              commentCount: "6",
            },
          },
        ],
      });
    }

    if (url.origin === "https://youtubeanalytics.googleapis.com") {
      const metrics = url.searchParams.get("metrics") ?? "";
      if (url.searchParams.get("dimensions") === "day") {
        return jsonResponse({
          columnHeaders: [{ name: "day" }, { name: "views" }],
          rows: [[url.searchParams.get("endDate"), 150]],
        });
      }
      if (metrics === "engagedViews") {
        return jsonResponse(
          {
            error: {
              code: 400,
              errors: [{ reason: "metricUnavailable" }],
            },
          },
          { status: 400 },
        );
      }

      const endDate = url.searchParams.get("endDate");
      const views =
        endDate === "2026-08-07" ? 420 : endDate === "2026-08-03" ? 280 : 180;
      const subscribersGained =
        endDate === "2026-08-07" ? 12 : endDate === "2026-08-03" ? 8 : 6;

      return jsonResponse({
        columnHeaders: [
          { name: "video" },
          { name: "views" },
          { name: "averageViewDuration" },
          { name: "averageViewPercentage" },
          { name: "estimatedMinutesWatched" },
          { name: "likes" },
          { name: "comments" },
          { name: "shares" },
          { name: "subscribersGained" },
          { name: "subscribersLost" },
        ],
        rows: [[
          this.providerVideoId,
          views,
          22,
          64,
          40,
          11,
          3,
          4,
          subscribersGained,
          1,
        ]],
      });
    }

    throw new Error(`Unexpected provider request: ${init?.method ?? "GET"} ${url.toString()}`);
  }
}

async function readJson(response: Response): Promise<unknown> {
  return response.json();
}

async function runScenario() {
  let now = new Date(baseNow);
  const provider = new FakeYouTubeProvider();
  const apiSurfaces: unknown[] = [];
  const logEntries: string[] = [];

  const consoleSpies = [
    vi.spyOn(console, "log").mockImplementation((...args) => {
      logEntries.push(args.map(String).join(" "));
    }),
    vi.spyOn(console, "warn").mockImplementation((...args) => {
      logEntries.push(args.map(String).join(" "));
    }),
    vi.spyOn(console, "error").mockImplementation((...args) => {
      logEntries.push(args.map(String).join(" "));
    }),
  ];

  const directory = mkdtempSync(join(tmpdir(), "youtube-publishing-e2e-"));
  const databasePath = join(directory, "publishing.sqlite");
  const videoPath = join(directory, "render.mp4");
  writeFileSync(videoPath, Buffer.alloc(700_000, 7));

  const database = openPublishingDatabase({ path: databasePath });
  let restartedDatabase: PublishingDatabase | null = null;
  process.env.VIDEOOPS_PUBLISHING_DB_PATH = databasePath;
  process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");
  process.env.YOUTUBE_CLIENT_ID = "youtube-client-id";
  process.env.YOUTUBE_CLIENT_SECRET = clientSecret;
  process.env.YOUTUBE_REDIRECT_URI = redirectUri;
  resetSharedPublishingDatabaseForTests();

  try {
    let oauth = createYouTubeOAuthService({
      db: database,
      fetch: provider.fetch.bind(provider),
      now: () => now,
      randomBytes: (size) => Buffer.alloc(size, 4),
      clientId: process.env.YOUTUBE_CLIENT_ID,
      clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
      redirectUri: process.env.YOUTUBE_REDIRECT_URI,
    });

    const start = oauth.start();
    apiSurfaces.push(start);
    const state = new URL(start.authorizationUrl).searchParams.get("state");
    expect(state).toBeTruthy();

    const connection = await oauth.completeCallback({
      code: authorizationCode,
      state,
    });
    expect(connection.channelId).toBe("channel-1");

    const connectionsResponse = await getYouTubeConnections(
      new Request("http://localhost/api/youtube/connections"),
    );
    const connectionsBody = await readJson(connectionsResponse);
    apiSurfaces.push(connectionsBody);
    expect(connectionsBody).toEqual({
      connections: [
        expect.objectContaining({
          id: connection.id,
          channelId: "channel-1",
          channelTitle: "Valorant Channel",
          hasRefreshToken: true,
          status: "active",
        }),
      ],
    });

    for (let index = 0; index < 5; index += 1) {
      const baselineId = `baseline-${index + 1}`;
      database.publications.insert(
        publishingPublication(baselineId, connection.id, {}, {
          title: `历史样本 ${index + 1}`,
        }),
      );
      database.snapshots.insert(
        snapshotForWindow(
          baselineId,
          "7d",
          performanceMetrics(210 + index * 5, {
            subscribersGained: 5,
            subscribersLost: 2,
          }),
        ),
      );
    }

    const oldJobId = "videoops_job_old";
    const oldPortrait = createVideoPortrait(portraitInput(oldJobId));
    confirmVideoPortrait(oldPortrait.id);
    replacePortraitSlices(oldPortrait.id, [
      portraitSliceInput(oldPortrait, {
        sourceAssetId: "video_asset_1",
        portraitTimelineUnitIds: ["unit_hook"],
        startMs: 1_000,
        endMs: 8_000,
        role: "hook",
        semanticSummary: "开场冲突",
        evidenceIds: ["evidence_1"],
        suggestedUses: ["hook"],
      }),
      portraitSliceInput(oldPortrait, {
        sourceAssetId: "video_asset_1",
        portraitTimelineUnitIds: ["unit_proof"],
        startMs: 8_000,
        endMs: 18_000,
        role: "proof",
        semanticSummary: "操作证明",
        evidenceIds: ["evidence_2"],
        suggestedUses: ["proof"],
      }),
      portraitSliceInput(oldPortrait, {
        sourceAssetId: "video_asset_1",
        portraitTimelineUnitIds: ["unit_payoff"],
        startMs: 18_000,
        endMs: 28_000,
        role: "payoff",
        semanticSummary: "结果收束",
        evidenceIds: ["evidence_2"],
        suggestedUses: ["payoff"],
      }),
    ]);

    const oldBrief = createCreativeBrief({
      jobId: oldJobId,
      videoPortraitId: oldPortrait.id,
      objective: "growth",
      targetPlatforms: ["youtube"],
      audience: "Valorant玩家",
      outputCount: 1,
      durationRangeMs: { min: 20_000, max: 30_000 },
      tone: "紧凑、可信",
      cta: "订阅频道继续看后续复盘",
    });
    confirmCreativeBrief(oldBrief.id);

    const campaign = createCampaignPlan({
      jobId: oldJobId,
      status: "ready",
      videoPortraitId: oldPortrait.id,
      videoPortraitVersion: oldPortrait.version,
      creativeBriefId: oldBrief.id,
      creativeBriefVersion: 1,
      candidateIds: ["candidate_1", "candidate_2", "candidate_3"],
      outputs: [
        {
          id: "campaign_output_old",
          angle: "残局判断",
          hypothesis: "尽早说明残局价值能提升订阅转化",
          targetPlatform: "youtube",
          durationTargetMs: 28_000,
          hook: "残局真正拉开差距的，是这一秒的判断。",
          storyline: ["开场冲突", "操作证明", "结果收束"],
          timeline: [
            {
              candidateId: "candidate_1",
              sourceAssetId: "video_asset_1",
              videoPortraitId: oldPortrait.id,
              portraitTimelineUnitIds: ["unit_hook"],
              evidenceIds: ["evidence_1"],
              startMs: 1_000,
              endMs: 8_000,
              role: "hook",
              title: "开场冲突",
              reason: "一开始就有明确风险",
              riskFlags: [],
            },
            {
              candidateId: "candidate_2",
              sourceAssetId: "video_asset_1",
              videoPortraitId: oldPortrait.id,
              portraitTimelineUnitIds: ["unit_proof"],
              evidenceIds: ["evidence_2"],
              startMs: 8_000,
              endMs: 18_000,
              role: "proof",
              title: "操作证明",
              reason: "价值最明确",
              riskFlags: [],
            },
            {
              candidateId: "candidate_3",
              sourceAssetId: "video_asset_1",
              videoPortraitId: oldPortrait.id,
              portraitTimelineUnitIds: ["unit_payoff"],
              evidenceIds: ["evidence_2"],
              startMs: 18_000,
              endMs: 28_000,
              role: "payoff",
              title: "结果收束",
              reason: "结局完整",
              riskFlags: [],
            },
          ],
          narration: [
            { candidateId: "candidate_1", text: "残局真正拉开差距的，是这一秒的判断。" },
            { candidateId: "candidate_2", text: "先说明价值，再让操作去证明。" },
            { candidateId: "candidate_3", text: "订阅频道继续看后续复盘。" },
          ],
          fullNarration: "残局真正拉开差距的，是这一秒的判断。先说明价值，再让操作去证明。订阅频道继续看后续复盘。",
          narrationGeneration: {
            status: "succeeded",
            mode: "llm",
            promptVersion: "narration-test",
            attemptCount: 1,
            validationErrors: [],
          },
          voice: { language: "zh-CN", voice: "alloy", speed: 1 },
          caption: "残局判断值得复盘",
          cta: "订阅频道继续看后续复盘",
          riskNotes: [],
          diversityNotes: [],
        },
      ],
      generation: { mode: "deterministic" },
      degradedReasons: [],
    });
    const [createdOutputPlan] = createOutputPlansForCampaign(campaign);
    const outputPlan = updateOutputPlan(
      createdOutputPlan!.id,
      createdOutputPlan!.revision,
      {
        delivery: {
          ...createdOutputPlan!.delivery,
          title: "Valorant 残局判断",
          description: "一场完整的残局判断与操作复盘。",
          tags: ["Valorant", "残局复盘"],
          coverText: "残局判断",
          pinnedComment: "订阅频道继续看后续复盘",
          aspectRatio: "9:16",
          generation: {
            status: "succeeded",
            promptVersion: "publication-v1",
            validationErrors: [],
          },
        },
      },
    )!;
    const renderJob = createRenderJob({
      outputPlanId: outputPlan!.id,
      outputPlanRevision: outputPlan!.revision,
      jobId: oldJobId,
      fingerprint: "render-fingerprint-old",
      aspectRatio: "9:16",
      subtitleMode: "burn_in",
      status: "completed",
      stage: "completed",
      progress: 1,
      retryable: false,
      artifactId: undefined,
      artifactIds: undefined,
    });
    const renderArtifact = createRenderArtifact({
      kind: "video",
      renderId: renderJob.id,
      outputPlanId: outputPlan!.id,
      outputPlanRevision: outputPlan!.revision,
      storagePath: videoPath,
      mimeType: "video/mp4",
      sizeBytes: statSync(videoPath).size,
      durationMs: 28_000,
      width: 1080,
      height: 1920,
    });

    updateRenderJob(renderJob.id, {
      artifactId: renderArtifact.id,
      artifactIds: [renderArtifact.id],
    });

    const createPublicationResponse = await createPublicationRoute(
      new Request("http://localhost/api/video/publications", {
        method: "POST",
        body: JSON.stringify({
          connectionId: connection.id,
          outputPlanId: outputPlan!.id,
          expectedRevision: outputPlan!.revision,
          renderArtifactId: renderArtifact.id,
          privacyStatus: "private",
        }),
      }),
    );
    const createPublicationBody = await readJson(createPublicationResponse);
    apiSurfaces.push(createPublicationBody);
    expect(
      createPublicationResponse.status,
      JSON.stringify(createPublicationBody),
    ).toBe(201);

    const createdPublicationId = (createPublicationBody as {
      publication: { id: string };
    }).publication.id;
    now = new Date(
      (createPublicationBody as { job: { nextAttemptAt: string } }).job
        .nextAttemptAt,
    );

    const queue = createPublishingJobQueue({
      path: databasePath,
      workerId: "worker-a",
      leaseDurationMs: 30_000,
      now: () => now,
      random: () => 0,
    });

    const performanceService = createPerformanceService({
      path: databasePath,
      now: () => now,
      generateId: (() => {
        let index = 0;
        return () => `snapshot-${++index}`;
      })(),
      collect: (input) =>
        collectYouTubeAnalytics(input, {
          fetch: provider.fetch.bind(provider),
          getAccessToken: async () =>
            (await oauth.getAccessToken(connection.id)).accessToken,
        }),
    });

    const makeWorker = (workerId: string) =>
      createPublishingWorker({
        queue: createPublishingJobQueue({
          path: databasePath,
          workerId,
          leaseDurationMs: 30_000,
          now: () => now,
          random: () => 0,
        }),
        now: () => now,
        sleep: async () => undefined,
        leaseRenewIntervalMs: 60_000,
        processingCheckDelayMs: 1_000,
        generateJobId: (() => {
          let index = 0;
          return () => `${workerId}-generated-${++index}`;
        })(),
        upload: async ({ publication, job, checkpoint }) =>
          uploadToYouTube(
            {
              filePath: videoPath,
              mimeType: "video/mp4",
              chunkSizeBytes: 524_288,
              providerVideoId: publication.providerVideoId,
              resumableSessionUrl: job.resumableSessionUrl,
              metadata: {
                title: publication.metadataSnapshot.title,
                description: publication.metadataSnapshot.description,
                tags: publication.metadataSnapshot.tags,
                categoryId: "20",
                privacyStatus: publication.privacyStatus,
                publishAt: publication.scheduledAt ?? undefined,
              },
            },
            {
              fetch: provider.fetch.bind(provider),
              getAccessToken: async (input) =>
                (
                  await oauth.getAccessToken(connection.id)
                ).accessToken,
              statFile: async (path) => ({ size: statSync(path).size }),
              readFileChunk: async (path, start, endExclusive) =>
                new Uint8Array(
                  readFileSync(path).subarray(start, endExclusive),
                ),
              persistSessionUrl: async (value) => {
                await checkpoint({ stage: "uploading", resumableSessionUrl: value });
              },
              persistProviderVideoId: async (value) => {
                await checkpoint({ stage: "uploading", providerVideoId: value });
              },
              onProgress: async (progress) => {
                await checkpoint({
                  stage: "uploading",
                  progress: progress.acknowledgedBytes / progress.totalBytes,
                });
              },
            },
          ).then((result) => ({
            providerVideoId: result.providerVideoId,
            providerUrl: `https://youtube.example/watch?v=${result.providerVideoId}`,
            processingStatus: result.processingStatus,
          })),
        checkProcessing: async ({ publication }) => {
          const response = await provider.fetch(
            `https://www.googleapis.com/youtube/v3/videos?part=status,processingDetails&id=${publication.providerVideoId}`,
            { method: "GET" },
          );
          const payload = (await response.json()) as {
            items?: Array<{ processingDetails?: { processingStatus?: string } }>;
          };
          const status = payload.items?.[0]?.processingDetails?.processingStatus;
          if (status === "succeeded") {
            return {
              state: "completed" as const,
              providerUrl: `https://youtube.example/watch?v=${publication.providerVideoId}`,
              publishedAt: processingCompletedAt,
            };
          }
          return {
            state: "processing" as const,
            retryAfterMs: 1_000,
          };
        },
        syncPerformance: async ({ publication, window, signal, job, assertLease }) => {
          const result = await performanceService.syncWindow(publication.id, window, {
            signal,
            assertCanPersist: assertLease,
            lease: {
              jobId: job.id,
              leaseOwner: job.leaseOwner ?? workerId,
            },
          });
          if (result.status === "data_pending") {
            return { state: "data_pending" as const, retryAfterMs: result.retryAfterMs };
          }
          return { state: "ready" as const };
        },
      });

    await makeWorker("worker-a").runOnce();

    const retryWaitState = await getPublicationRouteService().get(
      createdPublicationId,
    );
    expect(
      retryWaitState?.jobs.some((job) => job.status === "retry_wait"),
      JSON.stringify(retryWaitState),
    ).toBe(true);
    expect(retryWaitState?.jobs[0]?.resumableSessionUrl).toBe(
      resumableSessionUrl,
    );

    database.close();
    resetSharedPublishingDatabaseForTests();
    restartedDatabase = openPublishingDatabase({ path: databasePath });
    oauth = createYouTubeOAuthService({
      db: restartedDatabase,
      fetch: provider.fetch.bind(provider),
      now: () => now,
      randomBytes: (size) => Buffer.alloc(size, 4),
      clientId: process.env.YOUTUBE_CLIENT_ID,
      clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
      redirectUri: process.env.YOUTUBE_REDIRECT_URI,
    });

    now = new Date(now.getTime() + 30_001);
    const restartedWorker = makeWorker("worker-b");
    await restartedWorker.runOnce();
    now = new Date(now.getTime() + 1_000);
    await restartedWorker.runOnce();

    const publishedState = await getPublicationRouteService().get(
      createdPublicationId,
    );
    expect(
      publishedState?.publication,
      JSON.stringify(publishedState),
    ).toMatchObject({
      status: "published",
      providerVideoId: "youtube-video-target",
      publishedAt: processingCompletedAt,
    });

    const frozenPublicationBeforeLearning = structuredClone(
      publishedState!.publication,
    );
    const frozenOutputPlanBeforeLearning = structuredClone(getOutputPlan(outputPlan!.id));

    now = new Date("2026-08-01T08:01:02.000Z");
    await restartedWorker.runOnce();
    now = new Date("2026-08-03T08:01:02.000Z");
    await restartedWorker.runOnce();
    now = new Date("2026-08-07T08:01:02.000Z");
    await restartedWorker.runOnce();

    const publicationPerformanceResponse = await getPublicationPerformanceRoute(
      new Request(
        `http://localhost/api/video/publications/${createdPublicationId}/performance`,
      ),
      { params: Promise.resolve({ publicationId: createdPublicationId }) },
    );
    const publicationPerformanceBody = await readJson(publicationPerformanceResponse);
    apiSurfaces.push(publicationPerformanceBody);
    expect(publicationPerformanceResponse.status).toBe(200);
    expect((publicationPerformanceBody as { snapshots: PerformanceSnapshot[] }).snapshots.map(
      (item) => item.window,
    )).toEqual(PERFORMANCE_WINDOWS);
    expect(
      (publicationPerformanceBody as { snapshots: PerformanceSnapshot[] }).snapshots[0]?.metrics.engagedViews,
    ).toBeNull();

    const reopenedDatabase = restartedDatabase;
    const evaluationService = createEvaluationService({
      repository: createPublishingEvaluationRepository(reopenedDatabase),
      now: () => now,
      generateId: () => "evaluation-target-7d",
    });
    const evaluation = evaluationService.evaluate(createdPublicationId, "7d");
    expect(evaluation.status).toBe("evaluable");
    expect(evaluation.baselineSampleSize).toBe(5);

    const insightService = createStrategyInsightService({
      repository: createPublishingStrategyInsightRepository(reopenedDatabase),
      now: () => now,
      generateId: () => "insight-target-7d",
      writer: async () => ({
        finding: "该样本相对同范围基线有更高的净订阅率。",
        recommendation: "下一条新视频在开场先说明残局价值，再用结果镜头承接。",
        variablesToChange: [
          {
            variable: "narration",
            currentObservation: "价值说明出现在较后位置。",
            nextVideoChange: "下一条新视频开场先说明残局价值，再用结果镜头承接。",
          },
        ],
        confidenceExplanation: "基线样本达到 5 条，可以作为可评测方向继续测试。",
      }),
    });
    const insight = await insightService.generate(evaluation.id);
    expect(insight).toMatchObject({
      id: "insight-target-7d",
      status: "proposed",
      supportingPublicationIds: expect.arrayContaining([
        createdPublicationId,
        "baseline-1",
      ]),
    });

    const listedInsightsResponse = await listInsightsRoute(
      new Request("http://localhost/api/video/strategy-insights?status=proposed"),
    );
    const listedInsightsBody = await readJson(listedInsightsResponse);
    apiSurfaces.push(listedInsightsBody);
    expect(listedInsightsResponse.status).toBe(200);

    const acceptedInsightResponse = await acceptInsightRoute(
      new Request(
        `http://localhost/api/video/strategy-insights/${insight!.id}/accept`,
        { method: "POST" },
      ),
      { params: Promise.resolve({ insightId: insight!.id }) },
    );
    const acceptedInsightBody = await readJson(acceptedInsightResponse);
    apiSurfaces.push(acceptedInsightBody);
    expect(acceptedInsightResponse.status).toBe(200);

    const newJobId = "videoops_job_new";
    const newPortraitBase = portraitInput(newJobId);
    const newPortrait = createVideoPortrait(
      portraitInput(newJobId, {
        sourceAssetIds: ["video_asset_2"],
        analysisBundleIds: ["analysis_2"],
        summary: "另一局新录制的残局反杀",
        timelineUnits: newPortraitBase.timelineUnits.map((unit) => ({
          ...unit,
          sourceAssetId: "video_asset_2",
          analysisBundleId: "analysis_2",
        })),
      }),
    );
    confirmVideoPortrait(newPortrait.id);
    replacePortraitSlices(newPortrait.id, [
      portraitSliceInput(newPortrait, {
        sourceAssetId: "video_asset_2",
        portraitTimelineUnitIds: ["unit_hook"],
        startMs: 2_000,
        endMs: 9_000,
        role: "hook",
        semanticSummary: "新开场冲突",
        evidenceIds: ["evidence_1"],
        suggestedUses: ["hook"],
      }),
      portraitSliceInput(newPortrait, {
        sourceAssetId: "video_asset_2",
        portraitTimelineUnitIds: ["unit_proof"],
        startMs: 9_000,
        endMs: 19_000,
        role: "proof",
        semanticSummary: "新操作证明",
        evidenceIds: ["evidence_2"],
        suggestedUses: ["proof"],
      }),
      portraitSliceInput(newPortrait, {
        sourceAssetId: "video_asset_2",
        portraitTimelineUnitIds: ["unit_payoff"],
        startMs: 19_000,
        endMs: 29_000,
        role: "payoff",
        semanticSummary: "新结果收束",
        evidenceIds: ["evidence_2"],
        suggestedUses: ["payoff"],
      }),
    ]);

    const learnedBrief = createCreativeBrief(
      {
        jobId: newJobId,
        videoPortraitId: newPortrait.id,
        objective: "growth",
        targetPlatforms: ["youtube"],
        audience: "Valorant玩家",
        strategyConnectionId: connection.id,
        strategyFormat: "short-vertical",
        strategyInsightIds: [insight!.id],
      },
      {
        strategyInsights: [
          (acceptedInsightBody as { insight: NonNullable<typeof insight> }).insight,
        ],
      },
    );

    expect(learnedBrief.videoPortraitId).toBe(newPortrait.id);
    expect(learnedBrief.videoPortraitId).not.toBe(oldBrief.videoPortraitId);
    expect(learnedBrief.appliedStrategyInsightIds).toEqual([insight!.id]);
    expect(learnedBrief.strategyLearningSummary).toContain("开场先说明残局价值");
    expect(learnedBrief.operationStrategy).toContain("历史表现实验");

    const listPublicationsResponse = await listPublicationsRoute(
      new Request("http://localhost/api/video/publications"),
    );
    const listPublicationsBody = await readJson(listPublicationsResponse);
    apiSurfaces.push(listPublicationsBody);

    const publishedPublicationAfter = (
      await getPublicationRouteService().get(createdPublicationId)
    )!.publication;

    return {
      apiSurfaces,
      logEntries,
      publishedPublication: frozenPublicationBeforeLearning,
      publishedPublicationAfter,
      outputPlanBeforeLearning: frozenOutputPlanBeforeLearning,
      outputPlanAfterLearning: getOutputPlan(outputPlan!.id),
      learnedBrief: getCreativeBrief(learnedBrief.id),
      cleanup: () => {
        reopenedDatabase.close();
        queue.close();
        consoleSpies.forEach((spy) => spy.mockRestore());
        resetSharedPublishingDatabaseForTests();
        closeSharedPublishingDatabase();
        rmSync(directory, { recursive: true, force: true });
      },
    };
  } catch (error) {
    consoleSpies.forEach((spy) => spy.mockRestore());
    resetSharedPublishingDatabaseForTests();
    closeSharedPublishingDatabase();
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}

describe("youtube publishing e2e", () => {
  beforeEach(() => {
    __resetVideoPortraitStoreForTests();
    __resetPortraitSliceStoreForTests();
    __resetCreativeBriefStoreForTests();
    __resetCampaignPlanStoreForTests();
    __resetOutputPlanStoreForTests();
    __resetRenderStoreForTests();
    resetSharedPublishingDatabaseForTests();
  });

  afterEach(() => {
    delete process.env.VIDEOOPS_PUBLISHING_DB_PATH;
    delete process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY;
    delete process.env.YOUTUBE_CLIENT_ID;
    delete process.env.YOUTUBE_CLIENT_SECRET;
    delete process.env.YOUTUBE_REDIRECT_URI;
    closeSharedPublishingDatabase();
    vi.restoreAllMocks();
  });

  it("recovers an interrupted publication, records the analytics windows, learns an accepted insight, and keeps the published source frozen", async () => {
    const scenario = await runScenario();
    try {
      expect(scenario.publishedPublicationAfter).toEqual(scenario.publishedPublication);
      expect(scenario.outputPlanAfterLearning).toEqual(
        scenario.outputPlanBeforeLearning,
      );
      expect(scenario.learnedBrief?.appliedStrategyInsightIds).toEqual([
        "insight-target-7d",
      ]);
    } finally {
      scenario.cleanup();
    }
  });

  it("never exposes OAuth, session, or authorization secrets in serialized api surfaces or captured logs", async () => {
    const scenario = await runScenario();
    try {
      scanNoSecrets(scenario.apiSurfaces, "api surfaces");
      scanNoSecrets(scenario.logEntries, "captured logs");
    } finally {
      scenario.cleanup();
    }
  });
});
