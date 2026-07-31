import { randomUUID } from "node:crypto";

import {
  evaluateObjective,
  selectBaselineCohort,
  type EvaluationCandidate,
  type EvaluationObjective,
  type EvaluationScope,
} from "./evaluation";
import type { PublishingDatabase } from "./database";
import type {
  PerformanceSnapshot,
  PerformanceWindow,
  Publication,
  StrategyEvaluation,
} from "./types";

const OBJECTIVES = new Set<EvaluationObjective>([
  "growth",
  "conversion",
  "seeding",
  "education",
  "entertainment",
  "brand",
]);

export interface EvaluationRepository {
  getPublication(id: string): Publication | null;
  getSnapshot(
    publicationId: string,
    window: PerformanceWindow,
  ): PerformanceSnapshot | null;
  listReadySnapshots(window: PerformanceWindow): PerformanceSnapshot[];
  getEvaluation(
    publicationId: string,
    window: PerformanceWindow,
  ): StrategyEvaluation | null;
  saveEvaluation(
    value: StrategyEvaluation,
    options: { administratorOverride: boolean },
  ): StrategyEvaluation;
}

export class EvaluationServiceError extends Error {
  readonly name = "EvaluationServiceError";

  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function createPublishingEvaluationRepository(
  database: PublishingDatabase,
): EvaluationRepository {
  return {
    getPublication: (id) => database.publications.get(id),
    getSnapshot: (publicationId, window) =>
      database.snapshots.get(publicationId, window),
    listReadySnapshots: (window) => database.snapshots.listReady(window),
    getEvaluation: (publicationId, window) =>
      database.evaluations.getByPublicationWindow(publicationId, window),
    saveEvaluation: (value, options) =>
      database.evaluations.saveForWindow(value, options),
  };
}

function requireObjective(value: string): EvaluationObjective {
  if (!OBJECTIVES.has(value as EvaluationObjective)) {
    throw new EvaluationServiceError(
      "EVALUATION_OBJECTIVE_UNSUPPORTED",
      422,
      `Unsupported evaluation objective: ${value}`,
    );
  }
  return value as EvaluationObjective;
}

function requirePublication(
  repository: EvaluationRepository,
  publicationId: string,
): Publication {
  const publication = repository.getPublication(publicationId);
  if (!publication) {
    throw new EvaluationServiceError(
      "PUBLICATION_NOT_FOUND",
      404,
      "Publication not found",
    );
  }
  return publication;
}

function publicationScope(
  publication: Publication,
): EvaluationScope {
  return {
    connectionId: publication.connectionId,
    objective: publication.strategySnapshot.objective,
    contentType: publication.strategySnapshot.contentType,
    format: publication.strategySnapshot.format,
    entityId: publication.strategySnapshot.entityId,
  };
}

export function createEvaluationService(options: {
  repository: EvaluationRepository;
  now?: () => Date;
  generateId?: () => string;
}) {
  const now = options.now ?? (() => new Date());
  const generateId =
    options.generateId ??
    (() => `evaluation_${randomUUID().replaceAll("-", "").slice(0, 16)}`);

  return {
    evaluate(
      publicationId: string,
      window: PerformanceWindow,
      evaluateOptions: { administratorOverride?: boolean } = {},
    ): StrategyEvaluation {
      const administratorOverride =
        evaluateOptions.administratorOverride === true;
      const existing = options.repository.getEvaluation(publicationId, window);
      if (existing?.finalized && !administratorOverride) {
        throw new EvaluationServiceError(
          "EVALUATION_FINAL",
          409,
          "Final evaluation cannot be recalculated",
        );
      }
      const publication = requirePublication(
        options.repository,
        publicationId,
      );
      const targetSnapshot = options.repository.getSnapshot(
        publicationId,
        window,
      );
      if (!targetSnapshot || targetSnapshot.status !== "ready") {
        throw new EvaluationServiceError(
          "PERFORMANCE_SNAPSHOT_NOT_READY",
          409,
          "Performance snapshot is not ready",
        );
      }
      if (publication.status !== "published") {
        throw new EvaluationServiceError(
          "PUBLICATION_NOT_PUBLISHED",
          409,
          "Publication is not published",
        );
      }
      const targetObjective = requireObjective(
        publication.strategySnapshot.objective,
      );
      const targetScope = {
        ...publicationScope(publication),
        objective: targetObjective,
      };
      const candidates: EvaluationCandidate[] =
        options.repository
          .listReadySnapshots(window)
          .filter(
            (snapshot) =>
              snapshot.publicationId !== publicationId &&
              snapshot.status === "ready",
          )
          .flatMap((snapshot) => {
            const candidatePublication = options.repository.getPublication(
              snapshot.publicationId,
            );
            if (
              !candidatePublication ||
              candidatePublication.status !== "published"
            ) {
              return [];
            }
            return [
              {
                publicationId: candidatePublication.id,
                scope: publicationScope(candidatePublication),
                metrics: snapshot.metrics,
                durationMs:
                  candidatePublication.strategySnapshot.durationMs,
              },
            ];
          });
      const baseline = selectBaselineCohort(targetScope, candidates);
      const baselineScope = {
        connectionId: targetScope.connectionId,
        snapshotWindow: window,
        publicationStatus: "published",
        snapshotStatus: "ready",
        objective:
          baseline.scope === "connection" ? null : targetObjective,
        contentType:
          baseline.scope === "connection" ? null : targetScope.contentType,
        format:
          baseline.scope === "connection" ? null : targetScope.format,
        entityId: baseline.entityScoped ? targetScope.entityId : null,
        cohort: baseline.scope,
        publicationIds: baseline.candidates.map(
          ({ publicationId: candidatePublicationId }) =>
            candidatePublicationId,
        ),
      };
      const result = evaluateObjective({
        objective: targetObjective,
        metrics: targetSnapshot.metrics,
        cohort: baseline.candidates,
        baselineScope,
        durationMs: publication.strategySnapshot.durationMs,
      });
      const timestamp = now().toISOString();
      const evaluation: StrategyEvaluation = {
        id: generateId(),
        publicationId,
        snapshotWindow: window,
        baselineScope: result.baselineScope,
        baselineSampleSize: result.baselineSampleSize,
        dataQuality: result.dataQuality,
        objective: targetObjective,
        scores: Object.fromEntries([
          ["objective", result.objectiveScore],
          ...result.components.map((component) => [
            component.metric,
            component.index,
          ]),
        ]),
        deltas: Object.fromEntries(
          result.components.map((component) => [
            component.metric,
            component.value !== null && component.baseline !== null
              ? component.value - component.baseline
              : null,
          ]),
        ),
        components: result.components,
        objectiveScore: result.objectiveScore,
        limitations: result.limitations,
        status: result.status,
        finalized: window === "7d",
        createdAt: timestamp,
      };
      return options.repository.saveEvaluation(evaluation, {
        administratorOverride,
      });
    },
  };
}

export type EvaluationService = ReturnType<typeof createEvaluationService>;
