import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type {
  PerformanceSnapshot,
  PerformanceWindow,
  Publication,
  PublishingJob,
  StrategyEvaluation,
  StrategyInsight,
  StrategyInsightStatus,
  StrategyInsightVariable,
  StrategyInsightVariableChange,
  YouTubeConnection,
  YouTubeConnectionDefaultPrivacyStatus,
  YouTubeConnectionDefaultScheduleMode,
} from "./types";

type SqlValue = string | number | null;
type SqlRow = Record<string, SqlValue>;

const DEFAULT_CONNECTION_PRIVACY_STATUS: YouTubeConnectionDefaultPrivacyStatus =
  "private";
const DEFAULT_CONNECTION_SCHEDULE_MODE: YouTubeConnectionDefaultScheduleMode =
  "immediate";

export interface PublishingDatabase {
  connections: {
    insert(value: YouTubeConnection): YouTubeConnection;
    get(id: string): YouTubeConnection | null;
    list(): YouTubeConnection[];
    upsertByChannel(value: YouTubeConnection): YouTubeConnection;
    updateStatus(
      id: string,
      value: {
        status: YouTubeConnection["status"];
        updatedAt: string;
        accessTokenExpiresAt?: string | null;
      },
    ): YouTubeConnection | null;
    markValidation(
      id: string,
      value: {
        status: YouTubeConnection["status"];
        lastValidatedAt: string;
        accessTokenExpiresAt: string | null;
        updatedAt: string;
      },
    ): YouTubeConnection | null;
    clearCredentials(id: string, clearedAt: string): YouTubeConnection | null;
    updatePolicy(
      id: string,
      value: {
        defaultPrivacyStatus: YouTubeConnectionDefaultPrivacyStatus;
        defaultScheduleMode: YouTubeConnectionDefaultScheduleMode;
        updatedAt: string;
      },
    ): YouTubeConnection | null;
  };
  publications: {
    insert(value: Publication): Publication;
    get(id: string): Publication | null;
    list(): Publication[];
    createWithJob(
      publication: Publication,
      job: PublishingJob,
    ): {
      publication: Publication;
      job: PublishingJob;
      created: boolean;
    };
    retry(
      publicationId: string,
      job: PublishingJob,
      retriedAt: string,
    ): { publication: Publication; job: PublishingJob } | null;
    cancel(
      publicationId: string,
      cancelledAt: string,
    ): { publication: Publication; jobs: PublishingJob[] } | null;
  };
  jobs: {
    insert(value: PublishingJob): PublishingJob;
    getOrInsertActiveAnalytics(value: PublishingJob): {
      job: PublishingJob;
      created: boolean;
    };
    get(id: string): PublishingJob | null;
    listByPublication(publicationId: string): PublishingJob[];
  };
  snapshots: {
    insert(value: PerformanceSnapshot): PerformanceSnapshot;
    insertIfJobLeaseOwned(
      value: PerformanceSnapshot,
      lease: {
        jobId: string;
        leaseOwner: string;
        activeAt: string;
      },
    ): PerformanceSnapshot | null;
    get(
      publicationId: string,
      window: PerformanceWindow,
    ): PerformanceSnapshot | null;
    listReady(window: PerformanceWindow): PerformanceSnapshot[];
  };
  evaluations: {
    insert(value: StrategyEvaluation): StrategyEvaluation;
    get(id: string): StrategyEvaluation | null;
    getByPublicationWindow(
      publicationId: string,
      window: PerformanceWindow,
    ): StrategyEvaluation | null;
    saveForWindow(
      value: StrategyEvaluation,
      options: { administratorOverride: boolean },
    ): StrategyEvaluation;
  };
  insights: {
    insert(value: StrategyInsight): StrategyInsight;
    get(id: string): StrategyInsight | null;
    getByEvaluation(evaluationId: string): StrategyInsight | null;
    insertOrGet(value: StrategyInsight): {
      insight: StrategyInsight;
      created: boolean;
    };
    list(filters: {
      status?: StrategyInsightStatus;
      connectionId?: string;
      objective?: string;
      contentType?: string;
      entityName?: string;
      format?: string;
    }): StrategyInsight[];
    transitionExpected(
      id: string,
      expected: "proposed",
      status: "accepted" | "rejected",
      transitionedAt: string,
    ):
      | { kind: "updated" | "unchanged"; insight: StrategyInsight }
      | { kind: "conflict"; insight: StrategyInsight }
      | { kind: "not_found" };
    transitionStatus(
      id: string,
      status: StrategyInsightStatus,
      transitionedAt: string,
    ): StrategyInsight;
  };
  oauthStates: {
    create(value: {
      state: string;
      createdAt: string;
      expiresAt: string;
    }): void;
    consume(
      state: string,
      consumedAt: string,
    ):
      | {
          status: "ready";
          createdAt: string;
          expiresAt: string;
          consumedAt: string;
        }
      | {
          status: "missing" | "expired" | "consumed";
        };
  };
  close(): void;
}

export interface PublishingDatabasePathConfig {
  explicitPath?: string;
  environmentPath?: string;
  nodeEnv?: string;
  cwd: string;
}

export function resolvePublishingDatabasePath(
  config: PublishingDatabasePathConfig,
): string {
  const explicitPath = config.explicitPath?.trim();
  const environmentPath = config.environmentPath?.trim();
  const configuredPath = explicitPath || environmentPath;

  if (!configuredPath) {
    if (config.nodeEnv === "production") {
      throw new Error(
        "VIDEOOPS_PUBLISHING_DB_PATH is required in production",
      );
    }
    return resolve(config.cwd, ".data/videoops-publishing.sqlite");
  }

  if (config.nodeEnv === "production" && !isAbsolute(configuredPath)) {
    throw new Error("Publishing database path must be absolute in production");
  }

  return isAbsolute(configuredPath)
    ? configuredPath
    : resolve(config.cwd, configuredPath);
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function json(value: unknown): string {
  return JSON.stringify(value);
}

function parse<T>(value: SqlValue): T {
  return JSON.parse(String(value)) as T;
}

function nullable(value: SqlValue): string | null {
  return value === null ? null : String(value);
}

function encryptedSecretFromRow(value: SqlValue): YouTubeConnection["encryptedRefreshToken"] {
  const serialized = nullable(value);
  if (!serialized) {
    return null;
  }
  return parse(serialized);
}

function encryptedSecretToRow(
  value: YouTubeConnection["encryptedRefreshToken"],
): string {
  return value ? json(value) : "";
}

function normalizeConnection(
  value: YouTubeConnection,
): YouTubeConnection & {
  defaultPrivacyStatus: YouTubeConnectionDefaultPrivacyStatus;
  defaultScheduleMode: YouTubeConnectionDefaultScheduleMode;
} {
  return {
    ...value,
    defaultPrivacyStatus:
      value.defaultPrivacyStatus ?? DEFAULT_CONNECTION_PRIVACY_STATUS,
    defaultScheduleMode:
      value.defaultScheduleMode ?? DEFAULT_CONNECTION_SCHEDULE_MODE,
  };
}

function hashState(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}

function connectionFromRow(row: SqlRow): YouTubeConnection {
  return {
    id: String(row.id),
    channelId: String(row.channel_id),
    channelTitle: String(row.channel_title),
    scopes: parse(row.scopes),
    encryptedRefreshToken: encryptedSecretFromRow(row.encrypted_refresh_token),
    accessTokenExpiresAt: nullable(row.access_token_expires_at),
    status: String(row.status) as YouTubeConnection["status"],
    lastValidatedAt: nullable(row.last_validated_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    defaultPrivacyStatus:
      (nullable(row.default_privacy_status) as
        | YouTubeConnectionDefaultPrivacyStatus
        | null) ?? DEFAULT_CONNECTION_PRIVACY_STATUS,
    defaultScheduleMode:
      (nullable(row.default_schedule_mode) as
        | YouTubeConnectionDefaultScheduleMode
        | null) ?? DEFAULT_CONNECTION_SCHEDULE_MODE,
  };
}

function publicationFromRow(row: SqlRow): Publication {
  const renderArtifactFingerprint = nullable(
    row.render_artifact_fingerprint,
  );
  return {
    id: String(row.id),
    outputPlanId: String(row.output_plan_id),
    outputPlanRevision: Number(row.output_plan_revision),
    renderArtifactId: String(row.render_artifact_id),
    ...(renderArtifactFingerprint
      ? { renderArtifactFingerprint }
      : {}),
    connectionId: String(row.connection_id),
    platform: String(row.platform) as Publication["platform"],
    metadataSnapshot: parse(row.metadata_snapshot),
    strategySnapshot: parse(row.strategy_snapshot),
    privacyStatus: String(row.privacy_status) as Publication["privacyStatus"],
    scheduledAt: nullable(row.scheduled_at),
    publishedAt: nullable(row.published_at),
    providerVideoId: nullable(row.provider_video_id),
    providerUrl: nullable(row.provider_url),
    status: String(row.status) as Publication["status"],
    idempotencyKey: String(row.idempotency_key),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function jobFromRow(row: SqlRow): PublishingJob {
  const retryable = Number(row.retryable ?? 0) === 1;
  return {
    id: String(row.id),
    publicationId: String(row.publication_id),
    kind: String(row.kind),
    status: String(row.status) as PublishingJob["status"],
    stage: String(row.stage),
    progress: Number(row.progress),
    attempt: Number(row.attempt),
    nextAttemptAt: nullable(row.run_at),
    leaseOwner: nullable(row.lease_owner),
    leaseExpiresAt: nullable(row.lease_expires_at),
    resumableSessionUrl: nullable(row.resumable_session_url),
    lastErrorCode: nullable(row.last_error_code),
    lastErrorMessage: nullable(row.last_error_message),
    ...(retryable ? { retryable: true } : {}),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function snapshotFromRow(row: SqlRow): PerformanceSnapshot {
  return {
    id: String(row.id),
    publicationId: String(row.publication_id),
    window: String(row.window) as PerformanceWindow,
    capturedAt: String(row.captured_at),
    dataThroughDate: nullable(row.data_through_date),
    status: String(row.status) as PerformanceSnapshot["status"],
    metrics: parse(row.metrics),
    rawResponseRef: nullable(row.raw_response_ref),
  };
}

const STRATEGY_INSIGHT_VARIABLES = new Set<StrategyInsightVariable>([
  "duration",
  "clip_structure",
  "narration",
  "cta",
  "title_angle",
  "description",
  "tags",
  "publish_time",
  "format",
]);

function insightVariableChanges(
  value: SqlValue,
): StrategyInsightVariableChange[] {
  const parsed = parse<unknown>(value);
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((item) => {
    if (
      item &&
      typeof item === "object" &&
      !Array.isArray(item)
    ) {
      const record = item as Record<string, unknown>;
      return typeof record.variable === "string" &&
        STRATEGY_INSIGHT_VARIABLES.has(
          record.variable as StrategyInsightVariable,
        ) &&
        typeof record.currentObservation === "string" &&
        typeof record.nextVideoChange === "string"
        ? [
            {
              variable: record.variable as StrategyInsightVariable,
              currentObservation: record.currentObservation,
              nextVideoChange: record.nextVideoChange,
            },
          ]
        : [];
    }
    return typeof item === "string" &&
      STRATEGY_INSIGHT_VARIABLES.has(item as StrategyInsightVariable)
      ? [
          {
            variable: item as StrategyInsightVariable,
            currentObservation:
              "旧版洞察仅保存了变量名，缺少结构化观察。",
            nextVideoChange:
              "下一条新视频需重新确认该变量是否适用。",
          },
        ]
      : [];
  });
}

function evaluationFromRow(row: SqlRow): StrategyEvaluation {
  return {
    id: String(row.id),
    publicationId: String(row.publication_id),
    snapshotWindow: String(row.snapshot_window) as PerformanceWindow,
    baselineScope: parse(row.baseline_scope),
    baselineSampleSize: Number(row.baseline_sample_size),
    dataQuality: parse(row.data_quality),
    objective: String(row.objective),
    scores: parse(row.scores),
    deltas: parse(row.deltas),
    components: row.components ? parse(row.components) : [],
    objectiveScore:
      row.objective_score === null || row.objective_score === undefined
        ? null
        : Number(row.objective_score),
    limitations: row.limitations ? parse(row.limitations) : [],
    status: String(row.status) as StrategyEvaluation["status"],
    finalized: Number(row.finalized ?? 0) === 1,
    createdAt: String(row.created_at),
  };
}

function insightFromRow(row: SqlRow): StrategyInsight {
  return {
    id: String(row.id),
    evaluationId: String(row.evaluation_id),
    scope: parse(row.scope),
    finding: String(row.finding),
    recommendation: String(row.recommendation),
    variablesToChange: insightVariableChanges(row.variables_to_change),
    supportingPublicationIds: parse(row.supporting_publication_ids),
    confidence: Number(row.confidence),
    confidenceExplanation: String(row.confidence_explanation ?? ""),
    limitations: row.limitations ? parse(row.limitations) : [],
    status: String(row.status) as StrategyInsightStatus,
    acceptedAt: nullable(row.accepted_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function initialize(database: DatabaseSync): void {
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS youtube_connections (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL,
      channel_title TEXT NOT NULL,
      scopes TEXT NOT NULL,
      encrypted_refresh_token TEXT NOT NULL,
      access_token_expires_at TEXT,
      status TEXT NOT NULL,
      last_validated_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      default_privacy_status TEXT NOT NULL DEFAULT 'private',
      default_schedule_mode TEXT NOT NULL DEFAULT 'immediate'
    );

    CREATE TABLE IF NOT EXISTS youtube_oauth_states (
      state_hash TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      consumed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS publications (
      id TEXT PRIMARY KEY,
      output_plan_id TEXT NOT NULL,
      output_plan_revision INTEGER NOT NULL,
      render_artifact_id TEXT NOT NULL,
      render_artifact_fingerprint TEXT NOT NULL DEFAULT '',
      connection_id TEXT NOT NULL REFERENCES youtube_connections(id),
      platform TEXT NOT NULL,
      metadata_snapshot TEXT NOT NULL,
      strategy_snapshot TEXT NOT NULL,
      privacy_status TEXT NOT NULL,
      scheduled_at TEXT,
      published_at TEXT,
      provider_video_id TEXT,
      provider_url TEXT,
      status TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS publishing_jobs (
      id TEXT PRIMARY KEY,
      publication_id TEXT NOT NULL REFERENCES publications(id),
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      stage TEXT NOT NULL,
      progress REAL NOT NULL,
      attempt INTEGER NOT NULL,
      run_at TEXT,
      lease_owner TEXT,
      lease_expires_at TEXT,
      resumable_session_url TEXT,
      last_error_code TEXT,
      last_error_message TEXT,
      retryable INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS performance_snapshots (
      id TEXT PRIMARY KEY,
      publication_id TEXT NOT NULL REFERENCES publications(id),
      window TEXT NOT NULL,
      captured_at TEXT NOT NULL,
      data_through_date TEXT,
      status TEXT NOT NULL,
      metrics TEXT NOT NULL,
      raw_response_ref TEXT,
      UNIQUE (publication_id, window)
    );

    CREATE TABLE IF NOT EXISTS strategy_evaluations (
      id TEXT PRIMARY KEY,
      publication_id TEXT NOT NULL,
      snapshot_window TEXT NOT NULL,
      baseline_scope TEXT NOT NULL,
      baseline_sample_size INTEGER NOT NULL,
      data_quality TEXT NOT NULL,
      objective TEXT NOT NULL,
      scores TEXT NOT NULL,
      deltas TEXT NOT NULL,
      components TEXT NOT NULL DEFAULT '[]',
      objective_score REAL,
      limitations TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL,
      finalized INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (publication_id, snapshot_window)
        REFERENCES performance_snapshots(publication_id, window)
    );

    CREATE TABLE IF NOT EXISTS strategy_insights (
      id TEXT PRIMARY KEY,
      evaluation_id TEXT NOT NULL REFERENCES strategy_evaluations(id),
      connection_id TEXT NOT NULL REFERENCES youtube_connections(id),
      objective TEXT NOT NULL,
      content_type TEXT NOT NULL,
      entity_name TEXT,
      format TEXT NOT NULL,
      scope TEXT NOT NULL,
      finding TEXT NOT NULL,
      recommendation TEXT NOT NULL,
      variables_to_change TEXT NOT NULL,
      supporting_publication_ids TEXT NOT NULL,
      confidence REAL NOT NULL,
      confidence_explanation TEXT NOT NULL DEFAULT '',
      limitations TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL,
      accepted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_publishing_connections_channel_status
      ON youtube_connections(channel_id, status);
    CREATE INDEX IF NOT EXISTS idx_publishing_oauth_states_expires_consumed
      ON youtube_oauth_states(expires_at, consumed_at);
    CREATE INDEX IF NOT EXISTS idx_publishing_publications_connection_status_published
      ON publications(connection_id, status, published_at);
    CREATE INDEX IF NOT EXISTS idx_publishing_jobs_status_run_lease
      ON publishing_jobs(status, run_at, lease_expires_at);
    CREATE INDEX IF NOT EXISTS idx_publishing_snapshots_publication_window
      ON performance_snapshots(publication_id, window);
    CREATE INDEX IF NOT EXISTS idx_publishing_evaluations_publication_window
      ON strategy_evaluations(publication_id, snapshot_window);
    CREATE INDEX IF NOT EXISTS idx_publishing_insights_scope
      ON strategy_insights(
        status,
        connection_id,
        objective,
        content_type,
        entity_name,
        format
      );
  `);

  const ensureColumn = (
    table: string,
    column: string,
    definition: string,
  ) => {
    const columns = database
      .prepare(`PRAGMA table_info(${table})`)
      .all()
      .map((row) => String((row as { name: string }).name));
    if (!columns.includes(column)) {
      database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  };
  ensureColumn(
    "youtube_connections",
    "default_privacy_status",
    "TEXT NOT NULL DEFAULT 'private'",
  );
  ensureColumn(
    "youtube_connections",
    "default_schedule_mode",
    "TEXT NOT NULL DEFAULT 'immediate'",
  );
  database
    .prepare(
      `UPDATE youtube_connections
       SET default_privacy_status = COALESCE(NULLIF(default_privacy_status, ''), ?),
           default_schedule_mode = COALESCE(NULLIF(default_schedule_mode, ''), ?)`,
    )
    .run(
      DEFAULT_CONNECTION_PRIVACY_STATUS,
      DEFAULT_CONNECTION_SCHEDULE_MODE,
    );
  ensureColumn(
    "publications",
    "render_artifact_fingerprint",
    "TEXT NOT NULL DEFAULT ''",
  );
  ensureColumn(
    "publishing_jobs",
    "retryable",
    "INTEGER NOT NULL DEFAULT 0",
  );
  ensureColumn(
    "strategy_evaluations",
    "components",
    "TEXT NOT NULL DEFAULT '[]'",
  );
  ensureColumn("strategy_evaluations", "objective_score", "REAL");
  ensureColumn(
    "strategy_evaluations",
    "limitations",
    "TEXT NOT NULL DEFAULT '[]'",
  );
  ensureColumn(
    "strategy_evaluations",
    "finalized",
    "INTEGER NOT NULL DEFAULT 0",
  );
  ensureColumn(
    "strategy_insights",
    "confidence_explanation",
    "TEXT NOT NULL DEFAULT ''",
  );
  ensureColumn(
    "strategy_insights",
    "limitations",
    "TEXT NOT NULL DEFAULT '[]'",
  );
  database.exec("BEGIN IMMEDIATE TRANSACTION");
  try {
    database.exec(`
      UPDATE strategy_evaluations
      SET finalized = 1
      WHERE snapshot_window = '7d';

      CREATE TEMP TABLE evaluation_dedup_map (
        duplicate_id TEXT PRIMARY KEY,
        keep_id TEXT NOT NULL
      );

      INSERT INTO evaluation_dedup_map (duplicate_id, keep_id)
      WITH ranked AS (
        SELECT
          id,
          FIRST_VALUE(id) OVER (
            PARTITION BY publication_id, snapshot_window
            ORDER BY created_at DESC, id DESC
          ) AS keep_id,
          ROW_NUMBER() OVER (
            PARTITION BY publication_id, snapshot_window
            ORDER BY created_at DESC, id DESC
          ) AS row_number
        FROM strategy_evaluations
      )
      SELECT id, keep_id
      FROM ranked
      WHERE row_number > 1;

      UPDATE strategy_insights
      SET evaluation_id = (
        SELECT keep_id
        FROM evaluation_dedup_map
        WHERE duplicate_id = strategy_insights.evaluation_id
      )
      WHERE evaluation_id IN (
        SELECT duplicate_id FROM evaluation_dedup_map
      );

      DELETE FROM strategy_insights
      WHERE id IN (
        SELECT id
        FROM (
          SELECT
            id,
            ROW_NUMBER() OVER (
              PARTITION BY evaluation_id
              ORDER BY
                CASE status
                  WHEN 'accepted' THEN 3
                  WHEN 'rejected' THEN 3
                  WHEN 'superseded' THEN 2
                  WHEN 'proposed' THEN 1
                  ELSE 0
                END DESC,
                updated_at DESC,
                created_at DESC,
                id DESC
            ) AS row_number
          FROM strategy_insights
        )
        WHERE row_number > 1
      );

      DELETE FROM strategy_evaluations
      WHERE id IN (
        SELECT duplicate_id FROM evaluation_dedup_map
      );

      DROP TABLE evaluation_dedup_map;

      CREATE UNIQUE INDEX IF NOT EXISTS
        idx_publishing_evaluations_publication_window_unique
      ON strategy_evaluations(publication_id, snapshot_window);

      CREATE UNIQUE INDEX IF NOT EXISTS
        idx_publishing_insights_evaluation_unique
      ON strategy_insights(evaluation_id);
    `);
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

export function openPublishingDatabase(options: {
  path?: string;
} = {}): PublishingDatabase {
  const databasePath = resolvePublishingDatabasePath({
    explicitPath: options.path,
    environmentPath: process.env.VIDEOOPS_PUBLISHING_DB_PATH,
    nodeEnv: process.env.NODE_ENV,
    cwd: process.cwd(),
  });
  mkdirSync(dirname(databasePath), { recursive: true });
  const database = new DatabaseSync(databasePath);
  initialize(database);

  const connections = {
    insert(value: YouTubeConnection): YouTubeConnection {
      const normalized = normalizeConnection(value);
      database
        .prepare(
          `INSERT INTO youtube_connections (
            id, channel_id, channel_title, scopes, encrypted_refresh_token,
            access_token_expires_at, status, last_validated_at, created_at, updated_at,
            default_privacy_status, default_schedule_mode
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          normalized.id,
          normalized.channelId,
          normalized.channelTitle,
          json(normalized.scopes),
          encryptedSecretToRow(normalized.encryptedRefreshToken),
          normalized.accessTokenExpiresAt,
          normalized.status,
          normalized.lastValidatedAt,
          normalized.createdAt,
          normalized.updatedAt,
          normalized.defaultPrivacyStatus,
          normalized.defaultScheduleMode,
        );
      return clone(normalized);
    },
    get(id: string): YouTubeConnection | null {
      const row = database
        .prepare("SELECT * FROM youtube_connections WHERE id = ?")
        .get(id) as SqlRow | undefined;
      return row ? clone(connectionFromRow(row)) : null;
    },
    list(): YouTubeConnection[] {
      return database
        .prepare("SELECT * FROM youtube_connections ORDER BY created_at, id")
        .all()
        .map((row) => clone(connectionFromRow(row as SqlRow)));
    },
    upsertByChannel(value: YouTubeConnection): YouTubeConnection {
      database.exec("BEGIN IMMEDIATE TRANSACTION");
      try {
        const existingRow = database
          .prepare(
            "SELECT * FROM youtube_connections WHERE channel_id = ? ORDER BY created_at, id LIMIT 1",
          )
          .get(value.channelId) as SqlRow | undefined;

        if (existingRow) {
          const existing = connectionFromRow(existingRow);
          const normalized = normalizeConnection({
            ...value,
            id: existing.id,
            createdAt: existing.createdAt,
            defaultPrivacyStatus:
              value.defaultPrivacyStatus ?? existing.defaultPrivacyStatus,
            defaultScheduleMode:
              value.defaultScheduleMode ?? existing.defaultScheduleMode,
          });
          database
            .prepare(
              `UPDATE youtube_connections
               SET channel_title = ?, scopes = ?, encrypted_refresh_token = ?,
                   access_token_expires_at = ?, status = ?, last_validated_at = ?,
                   updated_at = ?, default_privacy_status = ?, default_schedule_mode = ?
               WHERE id = ?`,
            )
            .run(
              normalized.channelTitle,
              json(normalized.scopes),
              encryptedSecretToRow(normalized.encryptedRefreshToken),
              normalized.accessTokenExpiresAt,
              normalized.status,
              normalized.lastValidatedAt,
              normalized.updatedAt,
              normalized.defaultPrivacyStatus,
              normalized.defaultScheduleMode,
              existing.id,
            );
          database.exec("COMMIT");
          return clone(normalized);
        }

        const normalized = normalizeConnection(value);
        connections.insert(normalized);
        database.exec("COMMIT");
        return clone(normalized);
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    updateStatus(
      id: string,
      value: {
        status: YouTubeConnection["status"];
        updatedAt: string;
        accessTokenExpiresAt?: string | null;
      },
    ): YouTubeConnection | null {
      const existing = connections.get(id);
      if (!existing) {
        return null;
      }
      const nextAccessTokenExpiresAt =
        Object.prototype.hasOwnProperty.call(value, "accessTokenExpiresAt")
          ? value.accessTokenExpiresAt ?? null
          : existing.accessTokenExpiresAt;
      database
        .prepare(
          `UPDATE youtube_connections
           SET status = ?, access_token_expires_at = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(value.status, nextAccessTokenExpiresAt, value.updatedAt, id);
      return {
        ...existing,
        status: value.status,
        accessTokenExpiresAt: nextAccessTokenExpiresAt,
        updatedAt: value.updatedAt,
      };
    },
    markValidation(
      id: string,
      value: {
        status: YouTubeConnection["status"];
        lastValidatedAt: string;
        accessTokenExpiresAt: string | null;
        updatedAt: string;
      },
    ): YouTubeConnection | null {
      const existing = connections.get(id);
      if (!existing) {
        return null;
      }
      database
        .prepare(
          `UPDATE youtube_connections
           SET status = ?, last_validated_at = ?, access_token_expires_at = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          value.status,
          value.lastValidatedAt,
          value.accessTokenExpiresAt,
          value.updatedAt,
          id,
        );
      return {
        ...existing,
        status: value.status,
        lastValidatedAt: value.lastValidatedAt,
        accessTokenExpiresAt: value.accessTokenExpiresAt,
        updatedAt: value.updatedAt,
      };
    },
    clearCredentials(id: string, clearedAt: string): YouTubeConnection | null {
      const existing = connections.get(id);
      if (!existing) {
        return null;
      }
      database
        .prepare(
          `UPDATE youtube_connections
           SET encrypted_refresh_token = '',
               access_token_expires_at = NULL,
               status = 'revoked',
               updated_at = ?
           WHERE id = ?`,
        )
        .run(clearedAt, id);
      return {
        ...existing,
        encryptedRefreshToken: null,
        accessTokenExpiresAt: null,
        status: "revoked",
        updatedAt: clearedAt,
      };
    },
    updatePolicy(
      id: string,
      value: {
        defaultPrivacyStatus: YouTubeConnectionDefaultPrivacyStatus;
        defaultScheduleMode: YouTubeConnectionDefaultScheduleMode;
        updatedAt: string;
      },
    ): YouTubeConnection | null {
      const existing = connections.get(id);
      if (!existing) {
        return null;
      }
      database
        .prepare(
          `UPDATE youtube_connections
           SET default_privacy_status = ?, default_schedule_mode = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          value.defaultPrivacyStatus,
          value.defaultScheduleMode,
          value.updatedAt,
          id,
        );
      return {
        ...existing,
        defaultPrivacyStatus: value.defaultPrivacyStatus,
        defaultScheduleMode: value.defaultScheduleMode,
        updatedAt: value.updatedAt,
      };
    },
  };

  const publications = {
    insert(value: Publication): Publication {
      database
        .prepare(
          `INSERT INTO publications (
            id, output_plan_id, output_plan_revision, render_artifact_id,
            render_artifact_fingerprint, connection_id, platform,
            metadata_snapshot, strategy_snapshot,
            privacy_status, scheduled_at, published_at, provider_video_id,
            provider_url, status, idempotency_key, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          value.id,
          value.outputPlanId,
          value.outputPlanRevision,
          value.renderArtifactId,
          value.renderArtifactFingerprint ?? "",
          value.connectionId,
          value.platform,
          json(value.metadataSnapshot),
          json(value.strategySnapshot),
          value.privacyStatus,
          value.scheduledAt,
          value.publishedAt,
          value.providerVideoId,
          value.providerUrl,
          value.status,
          value.idempotencyKey,
          value.createdAt,
          value.updatedAt,
        );
      return clone(value);
    },
    get(id: string): Publication | null {
      const row = database
        .prepare("SELECT * FROM publications WHERE id = ?")
        .get(id) as SqlRow | undefined;
      return row ? clone(publicationFromRow(row)) : null;
    },
    list(): Publication[] {
      return database
        .prepare("SELECT * FROM publications ORDER BY created_at DESC, id DESC")
        .all()
        .map((row) => clone(publicationFromRow(row as SqlRow)));
    },
    createWithJob(
      publication: Publication,
      job: PublishingJob,
    ): {
      publication: Publication;
      job: PublishingJob;
      created: boolean;
    } {
      database.exec("BEGIN IMMEDIATE TRANSACTION");
      try {
        const existingRow = database
          .prepare(
            "SELECT * FROM publications WHERE idempotency_key = ? LIMIT 1",
          )
          .get(publication.idempotencyKey) as SqlRow | undefined;
        if (existingRow) {
          const existing = publicationFromRow(existingRow);
          const existingJobRow = database
            .prepare(
              `SELECT * FROM publishing_jobs
               WHERE publication_id = ?
               ORDER BY created_at, id
               LIMIT 1`,
            )
            .get(existing.id) as SqlRow | undefined;
          if (!existingJobRow) {
            throw new Error("Idempotent publication is missing its upload job");
          }
          database.exec("COMMIT");
          return {
            publication: clone(existing),
            job: clone(jobFromRow(existingJobRow)),
            created: false,
          };
        }

        publications.insert(publication);
        jobs.insert(job);
        database.exec("COMMIT");
        return {
          publication: clone(publication),
          job: clone(job),
          created: true,
        };
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    retry(
      publicationId: string,
      job: PublishingJob,
      retriedAt: string,
    ): { publication: Publication; job: PublishingJob } | null {
      database.exec("BEGIN IMMEDIATE TRANSACTION");
      try {
        const publicationRow = database
          .prepare("SELECT * FROM publications WHERE id = ?")
          .get(publicationId) as SqlRow | undefined;
        const latestJobRow = database
          .prepare(
            `SELECT * FROM publishing_jobs
             WHERE publication_id = ?
             ORDER BY created_at DESC, id DESC
             LIMIT 1`,
          )
          .get(publicationId) as SqlRow | undefined;
        if (!publicationRow || !latestJobRow) {
          database.exec("ROLLBACK");
          return null;
        }
        const publication = publicationFromRow(publicationRow);
        const latestJob = jobFromRow(latestJobRow);
        if (
          publication.status !== "failed" ||
          latestJob.status !== "failed" ||
          !latestJob.retryable
        ) {
          database.exec("ROLLBACK");
          return null;
        }

        database
          .prepare(
            "UPDATE publications SET status = 'queued', updated_at = ? WHERE id = ?",
          )
          .run(retriedAt, publicationId);
        jobs.insert(job);
        database.exec("COMMIT");
        return {
          publication: {
            ...publication,
            status: "queued",
            updatedAt: retriedAt,
          },
          job: clone(job),
        };
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    cancel(
      publicationId: string,
      cancelledAt: string,
    ): { publication: Publication; jobs: PublishingJob[] } | null {
      database.exec("BEGIN IMMEDIATE TRANSACTION");
      try {
        const publicationRow = database
          .prepare("SELECT * FROM publications WHERE id = ?")
          .get(publicationId) as SqlRow | undefined;
        const latestJobRow = database
          .prepare(
            `SELECT * FROM publishing_jobs
             WHERE publication_id = ?
             ORDER BY created_at DESC, id DESC
             LIMIT 1`,
          )
          .get(publicationId) as SqlRow | undefined;
        if (!publicationRow) {
          database.exec("ROLLBACK");
          return null;
        }
        const publication = publicationFromRow(publicationRow);
        const latestJob = latestJobRow ? jobFromRow(latestJobRow) : null;
        if (
          publication.status !== "queued" ||
          publication.providerVideoId !== null ||
          !latestJob ||
          latestJob.kind !== "youtube_upload" ||
          latestJob.stage !== "waiting" ||
          latestJob.resumableSessionUrl !== null ||
          latestJob.leaseOwner !== null ||
          !["queued", "retry_wait", "failed"].includes(latestJob.status)
        ) {
          database.exec("ROLLBACK");
          return null;
        }

        database
          .prepare(
            "UPDATE publications SET status = 'cancelled', updated_at = ? WHERE id = ?",
          )
          .run(cancelledAt, publicationId);
          database
          .prepare(
            `UPDATE publishing_jobs
             SET status = 'cancelled', stage = 'cancelled',
                 run_at = NULL, lease_owner = NULL,
                 lease_expires_at = NULL, resumable_session_url = NULL,
                 retryable = 0, updated_at = ?
             WHERE publication_id = ?
               AND status IN ('queued', 'running', 'retry_wait', 'failed')`,
          )
          .run(cancelledAt, publicationId);
        const storedJobs = database
          .prepare(
            `SELECT * FROM publishing_jobs
             WHERE publication_id = ?
             ORDER BY created_at, id`,
          )
          .all(publicationId)
          .map((row) => jobFromRow(row as SqlRow));
        database.exec("COMMIT");
        return {
          publication: {
            ...publication,
            status: "cancelled",
            updatedAt: cancelledAt,
          },
          jobs: clone(storedJobs),
        };
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
  };

  const jobs = {
    insert(value: PublishingJob): PublishingJob {
      database
        .prepare(
          `INSERT INTO publishing_jobs (
            id, publication_id, kind, status, stage, progress, attempt, run_at,
            lease_owner, lease_expires_at, resumable_session_url,
            last_error_code, last_error_message, retryable, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          value.id,
          value.publicationId,
          value.kind,
          value.status,
          value.stage,
          value.progress,
          value.attempt,
          value.nextAttemptAt,
          value.leaseOwner,
          value.leaseExpiresAt,
          value.resumableSessionUrl,
          value.lastErrorCode,
          value.lastErrorMessage,
          value.retryable ? 1 : 0,
          value.createdAt,
          value.updatedAt,
        );
      return clone(value);
    },
    getOrInsertActiveAnalytics(value: PublishingJob): {
      job: PublishingJob;
      created: boolean;
    } {
      if (value.kind !== "youtube_analytics_sync") {
        throw new Error("Expected a YouTube Analytics publishing job");
      }
      database.exec("BEGIN IMMEDIATE TRANSACTION");
      try {
        const existingRow = database
          .prepare(
            `SELECT *
             FROM publishing_jobs
             WHERE publication_id = ?
               AND kind = 'youtube_analytics_sync'
               AND stage = ?
               AND status IN ('queued', 'running', 'retry_wait')
             ORDER BY created_at, id
             LIMIT 1`,
          )
          .get(value.publicationId, value.stage) as SqlRow | undefined;
        if (existingRow) {
          database.exec("COMMIT");
          return {
            job: clone(jobFromRow(existingRow)),
            created: false,
          };
        }
        jobs.insert(value);
        database.exec("COMMIT");
        return { job: clone(value), created: true };
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    get(id: string): PublishingJob | null {
      const row = database
        .prepare("SELECT * FROM publishing_jobs WHERE id = ?")
        .get(id) as SqlRow | undefined;
      return row ? clone(jobFromRow(row)) : null;
    },
    listByPublication(publicationId: string): PublishingJob[] {
      return database
        .prepare(
          "SELECT * FROM publishing_jobs WHERE publication_id = ? ORDER BY created_at, id",
        )
        .all(publicationId)
        .map((row) => clone(jobFromRow(row as SqlRow)));
    },
  };

  const snapshots = {
    insert(value: PerformanceSnapshot): PerformanceSnapshot {
      database
        .prepare(
          `INSERT INTO performance_snapshots (
            id, publication_id, window, captured_at, data_through_date,
            status, metrics, raw_response_ref
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          value.id,
          value.publicationId,
          value.window,
          value.capturedAt,
          value.dataThroughDate,
          value.status,
          json(value.metrics),
          value.rawResponseRef,
        );
      return clone(value);
    },
    insertIfJobLeaseOwned(
      value: PerformanceSnapshot,
      lease: {
        jobId: string;
        leaseOwner: string;
        activeAt: string;
      },
    ): PerformanceSnapshot | null {
      database.exec("BEGIN IMMEDIATE TRANSACTION");
      try {
        const existing = snapshots.get(value.publicationId, value.window);
        if (existing) {
          database.exec("COMMIT");
          return existing;
        }
        const owned = database
          .prepare(
            `SELECT id
             FROM publishing_jobs
             WHERE id = ?
               AND publication_id = ?
               AND kind = 'youtube_analytics_sync'
               AND stage = ?
               AND status = 'running'
               AND lease_owner = ?
               AND lease_expires_at IS NOT NULL
               AND lease_expires_at > ?`,
          )
          .get(
            lease.jobId,
            value.publicationId,
            `analytics:${value.window}`,
            lease.leaseOwner,
            lease.activeAt,
          ) as { id?: string } | undefined;
        if (!owned?.id) {
          database.exec("ROLLBACK");
          return null;
        }
        snapshots.insert(value);
        database.exec("COMMIT");
        return clone(value);
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    get(
      publicationId: string,
      window: PerformanceWindow,
    ): PerformanceSnapshot | null {
      const row = database
        .prepare(
          "SELECT * FROM performance_snapshots WHERE publication_id = ? AND window = ?",
        )
        .get(publicationId, window) as SqlRow | undefined;
      return row ? clone(snapshotFromRow(row)) : null;
    },
    listReady(window: PerformanceWindow): PerformanceSnapshot[] {
      return database
        .prepare(
          `SELECT *
           FROM performance_snapshots
           WHERE window = ? AND status = 'ready'
           ORDER BY captured_at, id`,
        )
        .all(window)
        .map((row) => clone(snapshotFromRow(row as SqlRow)));
    },
  };

  const writeEvaluation = (
    value: StrategyEvaluation,
    id = value.id,
  ): StrategyEvaluation => {
    database
      .prepare(
        `INSERT INTO strategy_evaluations (
          id, publication_id, snapshot_window, baseline_scope,
          baseline_sample_size, data_quality, objective, scores, deltas,
          components, objective_score, limitations, status, finalized,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        value.publicationId,
        value.snapshotWindow,
        json(value.baselineScope),
        value.baselineSampleSize,
        json(value.dataQuality),
        value.objective,
        json(value.scores),
        json(value.deltas),
        json(value.components),
        value.objectiveScore,
        json(value.limitations),
        value.status,
        value.finalized ? 1 : 0,
        value.createdAt,
      );
    return clone({ ...value, id });
  };

  const evaluations = {
    insert(value: StrategyEvaluation): StrategyEvaluation {
      return evaluations.saveForWindow(value, {
        administratorOverride: false,
      });
    },
    get(id: string): StrategyEvaluation | null {
      const row = database
        .prepare("SELECT * FROM strategy_evaluations WHERE id = ?")
        .get(id) as SqlRow | undefined;
      return row ? clone(evaluationFromRow(row)) : null;
    },
    getByPublicationWindow(
      publicationId: string,
      window: PerformanceWindow,
    ): StrategyEvaluation | null {
      const row = database
        .prepare(
          `SELECT *
           FROM strategy_evaluations
           WHERE publication_id = ? AND snapshot_window = ?
           ORDER BY created_at DESC, id DESC
           LIMIT 1`,
        )
        .get(publicationId, window) as SqlRow | undefined;
      return row ? clone(evaluationFromRow(row)) : null;
    },
    saveForWindow(
      value: StrategyEvaluation,
      options: { administratorOverride: boolean },
    ): StrategyEvaluation {
      database.exec("BEGIN IMMEDIATE TRANSACTION");
      try {
        const existing = evaluations.getByPublicationWindow(
          value.publicationId,
          value.snapshotWindow,
        );
        if (existing?.finalized && !options.administratorOverride) {
          throw new Error("Final evaluation cannot be recalculated");
        }
        if (!existing) {
          const inserted = writeEvaluation(value);
          database.exec("COMMIT");
          return inserted;
        }
        const stored = { ...value, id: existing.id };
        database
          .prepare(
            `UPDATE strategy_evaluations
             SET baseline_scope = ?,
                 baseline_sample_size = ?,
                 data_quality = ?,
                 objective = ?,
                 scores = ?,
                 deltas = ?,
                 components = ?,
                 objective_score = ?,
                 limitations = ?,
                 status = ?,
                 finalized = ?,
                 created_at = ?
             WHERE id = ?`,
          )
          .run(
            json(stored.baselineScope),
            stored.baselineSampleSize,
            json(stored.dataQuality),
            stored.objective,
            json(stored.scores),
            json(stored.deltas),
            json(stored.components),
            stored.objectiveScore,
            json(stored.limitations),
            stored.status,
            stored.finalized ? 1 : 0,
            stored.createdAt,
            stored.id,
          );
        database.exec("COMMIT");
        return clone(stored);
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
  };

  const insights = {
    insert(value: StrategyInsight): StrategyInsight {
      database
        .prepare(
          `INSERT INTO strategy_insights (
            id, evaluation_id, connection_id, objective, content_type,
            entity_name, format, scope, finding, recommendation,
            variables_to_change, supporting_publication_ids, confidence,
            confidence_explanation, limitations, status, accepted_at,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          value.id,
          value.evaluationId,
          value.scope.connectionId,
          value.scope.objective,
          value.scope.contentType,
          value.scope.entityName,
          value.scope.format,
          json(value.scope),
          value.finding,
          value.recommendation,
          json(value.variablesToChange),
          json(value.supportingPublicationIds),
          value.confidence,
          value.confidenceExplanation,
          json(value.limitations),
          value.status,
          value.acceptedAt,
          value.createdAt,
          value.updatedAt,
        );
      return clone(value);
    },
    get(id: string): StrategyInsight | null {
      const row = database
        .prepare("SELECT * FROM strategy_insights WHERE id = ?")
        .get(id) as SqlRow | undefined;
      return row ? clone(insightFromRow(row)) : null;
    },
    getByEvaluation(evaluationId: string): StrategyInsight | null {
      const row = database
        .prepare(
          `SELECT *
           FROM strategy_insights
           WHERE evaluation_id = ?
           ORDER BY updated_at DESC, created_at DESC, id DESC
           LIMIT 1`,
        )
        .get(evaluationId) as SqlRow | undefined;
      return row ? clone(insightFromRow(row)) : null;
    },
    insertOrGet(value: StrategyInsight): {
      insight: StrategyInsight;
      created: boolean;
    } {
      database.exec("BEGIN IMMEDIATE TRANSACTION");
      try {
        const existing = insights.getByEvaluation(value.evaluationId);
        if (existing) {
          database.exec("COMMIT");
          return { insight: existing, created: false };
        }
        insights.insert(value);
        database.exec("COMMIT");
        return { insight: clone(value), created: true };
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    list(filters: {
      status?: StrategyInsightStatus;
      connectionId?: string;
      objective?: string;
      contentType?: string;
      entityName?: string;
      format?: string;
    }): StrategyInsight[] {
      return database
        .prepare(
          `SELECT *
           FROM strategy_insights
           WHERE (? IS NULL OR status = ?)
             AND (? IS NULL OR connection_id = ?)
             AND (? IS NULL OR objective = ?)
             AND (? IS NULL OR content_type = ?)
             AND (? IS NULL OR entity_name = ?)
             AND (? IS NULL OR format = ?)
           ORDER BY created_at DESC, id DESC`,
        )
        .all(
          filters.status ?? null,
          filters.status ?? null,
          filters.connectionId ?? null,
          filters.connectionId ?? null,
          filters.objective ?? null,
          filters.objective ?? null,
          filters.contentType ?? null,
          filters.contentType ?? null,
          filters.entityName ?? null,
          filters.entityName ?? null,
          filters.format ?? null,
          filters.format ?? null,
        )
        .map((row) => clone(insightFromRow(row as SqlRow)));
    },
    transitionExpected(
      id: string,
      expected: "proposed",
      status: "accepted" | "rejected",
      transitionedAt: string,
    ):
      | { kind: "updated" | "unchanged"; insight: StrategyInsight }
      | { kind: "conflict"; insight: StrategyInsight }
      | { kind: "not_found" } {
      database.exec("BEGIN IMMEDIATE TRANSACTION");
      try {
        const existing = insights.get(id);
        if (!existing) {
          database.exec("COMMIT");
          return { kind: "not_found" };
        }
        if (existing.status === status) {
          database.exec("COMMIT");
          return { kind: "unchanged", insight: existing };
        }
        if (existing.status !== expected) {
          database.exec("COMMIT");
          return { kind: "conflict", insight: existing };
        }
        const acceptedAt =
          status === "accepted" ? transitionedAt : existing.acceptedAt;
        database
          .prepare(
            `UPDATE strategy_insights
             SET status = ?, accepted_at = ?, updated_at = ?
             WHERE id = ? AND status = ?`,
          )
          .run(status, acceptedAt, transitionedAt, id, expected);
        const updated = {
          ...existing,
          status,
          acceptedAt,
          updatedAt: transitionedAt,
        };
        database.exec("COMMIT");
        return { kind: "updated", insight: updated };
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    transitionStatus(
      id: string,
      status: StrategyInsightStatus,
      transitionedAt: string,
    ): StrategyInsight {
      const existing = insights.get(id);
      if (!existing) {
        throw new Error(`Strategy insight not found: ${id}`);
      }
      const acceptedAt =
        status === "accepted"
          ? (existing.acceptedAt ?? transitionedAt)
          : existing.acceptedAt;
      database
        .prepare(
          `UPDATE strategy_insights
           SET status = ?, accepted_at = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(status, acceptedAt, transitionedAt, id);
      return {
        ...existing,
        status,
        acceptedAt,
        updatedAt: transitionedAt,
      };
    },
  };

  const oauthStates = {
    create(value: {
      state: string;
      createdAt: string;
      expiresAt: string;
    }): void {
      database
        .prepare(
          `INSERT INTO youtube_oauth_states (
            state_hash, created_at, expires_at, consumed_at
          ) VALUES (?, ?, ?, NULL)`,
        )
        .run(hashState(value.state), value.createdAt, value.expiresAt);
    },
    consume(state: string, consumedAt: string) {
      const stateHash = hashState(state);
      database.exec("BEGIN IMMEDIATE TRANSACTION");
      try {
        const row = database
          .prepare(
            "SELECT * FROM youtube_oauth_states WHERE state_hash = ? LIMIT 1",
          )
          .get(stateHash) as SqlRow | undefined;
        if (!row) {
          database.exec("ROLLBACK");
          return { status: "missing" as const };
        }
        if (nullable(row.consumed_at) !== null) {
          database.exec("ROLLBACK");
          return { status: "consumed" as const };
        }
        if (String(row.expires_at) <= consumedAt) {
          database.exec("ROLLBACK");
          return { status: "expired" as const };
        }
        const result = database
          .prepare(
            `UPDATE youtube_oauth_states
             SET consumed_at = ?
             WHERE state_hash = ? AND consumed_at IS NULL AND expires_at > ?`,
          )
          .run(consumedAt, stateHash, consumedAt) as { changes?: number };
        if (result.changes !== 1) {
          database.exec("ROLLBACK");
          return { status: "consumed" as const };
        }
        database.exec("COMMIT");
        return {
          status: "ready" as const,
          createdAt: String(row.created_at),
          expiresAt: String(row.expires_at),
          consumedAt,
        };
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
  };

  let closed = false;

  return {
    connections,
    publications,
    jobs,
    snapshots,
    evaluations,
    insights,
    oauthStates,
    close: () => {
      if (closed) {
        return;
      }
      closed = true;
      database.close();
    },
  };
}
