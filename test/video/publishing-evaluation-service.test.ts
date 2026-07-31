import { describe, expect, it } from "vitest";

import {
  createEvaluationService,
  EvaluationServiceError,
  type EvaluationRepository,
} from "../../src/video/publishing/evaluation-service";
import type {
  PerformanceSnapshot,
  Publication,
  StrategyEvaluation,
} from "../../src/video/publishing/types";

const now = "2026-07-31T08:00:00.000Z";

function publication(
  id: string,
  overrides: Partial<Publication> = {},
): Publication {
  return {
    id,
    outputPlanId: `output-${id}`,
    outputPlanRevision: 1,
    renderArtifactId: `render-${id}`,
    connectionId: "connection-a",
    platform: "youtube",
    metadataSnapshot: {
      title: "Title",
      description: "Description",
      tags: [],
      coverText: "Cover",
      pinnedComment: "Comment",
    },
    strategySnapshot: {
      objective: "growth",
      strategy: "Grow qualified subscribers",
      targetAudience: "Players",
      contentType: "game",
      entityId: "entity-a",
      entityName: "Bellwright",
      segmentStructure: [],
      narration: "Narration",
      format: "short-vertical",
    },
    privacyStatus: "public",
    scheduledAt: null,
    publishedAt: "2026-07-24T08:00:00.000Z",
    providerVideoId: `youtube-${id}`,
    providerUrl: `https://youtube.test/${id}`,
    status: "published",
    idempotencyKey: `key-${id}`,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function snapshot(
  publicationId: string,
  window: PerformanceSnapshot["window"] = "24h",
): PerformanceSnapshot {
  return {
    id: `snapshot-${publicationId}-${window}`,
    publicationId,
    window,
    capturedAt: now,
    dataThroughDate: "2026-07-31",
    status: "ready",
    metrics: {
      views: 100,
      engagedViews: 70,
      averageViewDuration: 20,
      averageViewPercentage: 60,
      estimatedMinutesWatched: 30,
      likes: 8,
      comments: 2,
      shares: 2,
      subscribersGained: 4,
      subscribersLost: 1,
    },
    rawResponseRef: "sha256:fixture",
  };
}

function repositoryFixture(window: PerformanceSnapshot["window"] = "24h") {
  const publications = [
    publication("target"),
    ...Array.from({ length: 5 }, (_, index) =>
      publication(`baseline-${index}`),
    ),
  ];
  const snapshots = publications.map(({ id }) => snapshot(id, window));
  let stored: StrategyEvaluation | null = null;
  const repository: EvaluationRepository = {
    getPublication: (id) =>
      publications.find((value) => value.id === id) ?? null,
    getSnapshot: (publicationId, requestedWindow) =>
      snapshots.find(
        (value) =>
          value.publicationId === publicationId &&
          value.window === requestedWindow,
      ) ?? null,
    listReadySnapshots: (requestedWindow) =>
      snapshots.filter((value) => value.window === requestedWindow),
    getEvaluation: () => stored,
    saveEvaluation: (value, options) => {
      if (stored?.finalized && !options.administratorOverride) {
        throw new Error("final evaluation cannot be replaced");
      }
      stored = structuredClone(value);
      return structuredClone(value);
    },
  };
  return {
    repository,
    getStored: () => stored,
    setStored: (value: StrategyEvaluation) => {
      stored = value;
    },
  };
}

describe("publishing evaluation service", () => {
  it("creates and replaces a non-final evaluation for the same publication and window", () => {
    const fixture = repositoryFixture();
    const service = createEvaluationService({
      repository: fixture.repository,
      now: () => new Date(now),
      generateId: () => "evaluation-new",
    });

    const first = service.evaluate("target", "24h");
    expect(first.id).toBe("evaluation-new");
    expect(first.finalized).toBe(false);

    fixture.setStored({
      ...first,
      id: "evaluation-old",
      objectiveScore: 80,
    });
    const replacement = service.evaluate("target", "24h");

    expect(replacement.id).toBe("evaluation-new");
    expect(fixture.getStored()).toEqual(replacement);
  });

  it("makes a 7d evaluation final and rejects recalculation by default", () => {
    const fixture = repositoryFixture("7d");
    const service = createEvaluationService({
      repository: fixture.repository,
      now: () => new Date(now),
      generateId: () => "evaluation-final",
    });

    const first = service.evaluate("target", "7d");
    expect(first.finalized).toBe(true);

    expect(() => service.evaluate("target", "7d")).toThrowError(
      new EvaluationServiceError(
        "EVALUATION_FINAL",
        409,
        "Final evaluation cannot be recalculated",
      ),
    );
  });

  it("allows an explicit administrator override to replace a final 7d evaluation", () => {
    const fixture = repositoryFixture("7d");
    const service = createEvaluationService({
      repository: fixture.repository,
      now: () => new Date(now),
      generateId: () => "evaluation-final",
    });
    const first = service.evaluate("target", "7d");

    const replacement = service.evaluate("target", "7d", {
      administratorOverride: true,
    });

    expect(replacement.id).toBe("evaluation-final");
    expect(replacement.finalized).toBe(true);
    expect(replacement).toEqual(first);
  });

  it("builds the cohort only from the target channel and excludes the target publication", () => {
    const fixture = repositoryFixture();
    const foreign = publication("foreign", {
      connectionId: "connection-b",
      strategySnapshot: {
        ...publication("foreign").strategySnapshot,
        objective: "legacy-objective",
      },
    });
    const originalList = fixture.repository.listReadySnapshots;
    fixture.repository.getPublication = (id) =>
      id === foreign.id
        ? foreign
        : repositoryFixture().repository.getPublication(id);
    fixture.repository.listReadySnapshots = (window) => [
      ...originalList(window),
      {
        ...snapshot(foreign.id, window),
        metrics: {
          ...snapshot(foreign.id, window).metrics,
          views: 9_000_000,
        },
      },
    ];

    const evaluation = createEvaluationService({
      repository: fixture.repository,
      now: () => new Date(now),
      generateId: () => "evaluation",
    }).evaluate("target", "24h");

    expect(evaluation.baselineSampleSize).toBe(5);
    expect(evaluation.baselineScope).toMatchObject({
      connectionId: "connection-a",
      snapshotWindow: "24h",
      publicationStatus: "published",
      snapshotStatus: "ready",
      publicationIds: [
        "baseline-0",
        "baseline-1",
        "baseline-2",
        "baseline-3",
        "baseline-4",
      ],
    });
  });

  it("excludes non-published publications from the eligible cohort", () => {
    const fixture = repositoryFixture();
    const draft = publication("draft", { status: "draft" });
    const originalGetPublication = fixture.repository.getPublication;
    const originalList = fixture.repository.listReadySnapshots;
    fixture.repository.getPublication = (id) =>
      id === draft.id ? draft : originalGetPublication(id);
    fixture.repository.listReadySnapshots = (window) => [
      ...originalList(window),
      snapshot(draft.id, window),
    ];

    const evaluation = createEvaluationService({
      repository: fixture.repository,
      now: () => new Date(now),
      generateId: () => "evaluation",
    }).evaluate("target", "24h");

    expect(evaluation.baselineSampleSize).toBe(5);
    expect(evaluation.baselineScope.publicationIds).not.toContain("draft");
  });
});
