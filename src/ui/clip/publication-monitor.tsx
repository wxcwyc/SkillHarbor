"use client";

import React, { useEffect, useMemo, useState } from "react";

import type {
  PerformanceSnapshot,
  PerformanceWindow,
  StrategyEvaluation,
} from "../../video/publishing/types";
import type {
  PublicPublication,
  PublicPublishingJob,
} from "../../video/publishing/publication-service";
import { PublishingWorkspaceTabs } from "./publishing-workspace-tabs";
import styles from "./publishing-workspace.module.css";

type PublicationRecord = {
  publication: PublicPublication;
  jobs: PublicPublishingJob[];
};

type ChannelSummary = {
  id: string;
  channelTitle: string;
};

const WINDOWS: Array<{
  value: PerformanceWindow;
  label: string;
  syncLabel: string;
}> = [
  { value: "24h", label: "24 小时", syncLabel: "同步 24 小时数据" },
  { value: "72h", label: "72 小时", syncLabel: "同步 72 小时数据" },
  { value: "7d", label: "7 天", syncLabel: "同步 7 天数据" },
];

const METRICS: Array<{
  key: keyof PerformanceSnapshot["metrics"];
  label: string;
  kind?: "duration" | "percentage";
}> = [
  { key: "views", label: "播放量" },
  { key: "engagedViews", label: "有效观看" },
  { key: "averageViewDuration", label: "平均观看时长", kind: "duration" },
  {
    key: "averageViewPercentage",
    label: "平均观看比例",
    kind: "percentage",
  },
  { key: "likes", label: "点赞" },
  { key: "comments", label: "评论" },
  { key: "shares", label: "分享" },
  { key: "subscribersGained", label: "新增订阅" },
  { key: "subscribersLost", label: "流失订阅" },
];

const STATUS_LABELS: Record<PublicPublication["status"], string> = {
  draft: "草稿",
  queued: "排队中",
  uploading: "上传中",
  processing: "平台处理中",
  published: "已发布",
  failed: "发布失败",
  cancelled: "已取消",
};

function formatMetric(
  value: number | null,
  kind?: "duration" | "percentage",
) {
  if (value === null || !Number.isFinite(value)) return "暂无数据";
  if (kind === "duration") return `${value.toFixed(1)} 秒`;
  if (kind === "percentage") return `${value.toFixed(1)}%`;
  return new Intl.NumberFormat("zh-CN").format(value);
}

function objectiveLabel(value: string) {
  const labels: Record<string, string> = {
    growth: "涨粉引流",
    conversion: "转化成交",
    seeding: "种草推荐",
    education: "知识传递",
    entertainment: "娱乐传播",
    brand: "品牌认知",
  };
  return labels[value] ?? value;
}

function statusTone(status: PublicPublication["status"]) {
  if (status === "published") return styles.statusGood;
  if (status === "failed" || status === "cancelled") return styles.statusBad;
  return styles.statusPending;
}

function evaluationStatus(evaluation: StrategyEvaluation | null) {
  if (!evaluation) return "等待评测";
  if (evaluation.status === "descriptive") return "样本不足";
  if (evaluation.status === "low_confidence") return "低置信度";
  return "可评测";
}

export function PublicationMonitor() {
  const [records, setRecords] = useState<PublicationRecord[]>([]);
  const [channels, setChannels] = useState<ChannelSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [windowValue, setWindowValue] = useState<PerformanceWindow>("24h");
  const [snapshots, setSnapshots] = useState<PerformanceSnapshot[]>([]);
  const [evaluations, setEvaluations] = useState<StrategyEvaluation[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState("");
  const [syncState, setSyncState] = useState<
    Record<string, "submitting" | "queued">
  >({});

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [publicationResponse, channelResponse] = await Promise.all([
          fetch("/api/video/publications"),
          fetch("/api/youtube/connections").catch(() => null),
        ]);
        const publicationPayload = (await publicationResponse.json()) as {
          publications?: PublicationRecord[];
        };
        if (!publicationResponse.ok) {
          throw new Error("load_failed");
        }
        const channelPayload =
          channelResponse?.ok
            ? ((await channelResponse.json()) as {
                connections?: ChannelSummary[];
              })
            : {};
        if (!active) return;
        const nextRecords = Array.isArray(publicationPayload.publications)
          ? publicationPayload.publications
          : [];
        setRecords(nextRecords);
        setChannels(
          Array.isArray(channelPayload.connections)
            ? channelPayload.connections
            : [],
        );
        setSelectedId((current) => current ?? nextRecords[0]?.publication.id ?? null);
      } catch {
        if (active) setError("暂时无法加载发布数据，请稍后重试。");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setSnapshots([]);
      setEvaluations([]);
      return;
    }
    const controller = new AbortController();
    let active = true;
    async function loadDetail() {
      setDetailLoading(true);
      setError("");
      try {
        const encodedId = encodeURIComponent(selectedId!);
        const [performanceResponse, evaluationResponse] = await Promise.all([
          fetch(`/api/video/publications/${encodedId}/performance`, {
            signal: controller.signal,
          }),
          fetch(`/api/video/publications/${encodedId}/evaluations`, {
            signal: controller.signal,
          }),
        ]);
        const performancePayload = (await performanceResponse.json()) as {
          snapshots?: PerformanceSnapshot[];
        };
        const evaluationPayload = (await evaluationResponse.json()) as {
          evaluations?: StrategyEvaluation[];
        };
        if (!performanceResponse.ok || !evaluationResponse.ok) {
          throw new Error("detail_failed");
        }
        if (!active) return;
        setSnapshots(
          Array.isArray(performancePayload.snapshots)
            ? performancePayload.snapshots
            : [],
        );
        setEvaluations(
          Array.isArray(evaluationPayload.evaluations)
            ? evaluationPayload.evaluations
            : [],
        );
      } catch (loadError) {
        if ((loadError as Error).name !== "AbortError") {
          setError("暂时无法加载该视频的数据快照。");
        }
      } finally {
        if (!controller.signal.aborted) setDetailLoading(false);
      }
    }
    void loadDetail();
    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedId]);

  const selected = useMemo(
    () => records.find((record) => record.publication.id === selectedId) ?? null,
    [records, selectedId],
  );
  const snapshot =
    snapshots.find((item) => item.window === windowValue) ?? null;
  const evaluation =
    evaluations.find((item) => item.snapshotWindow === windowValue) ?? null;
  const channelName =
    channels.find((item) => item.id === selected?.publication.connectionId)
      ?.channelTitle ??
    selected?.publication.connectionId ??
    "未知频道";
  const currentSyncKey = selectedId
    ? `${selectedId}:${windowValue}`
    : "";
  const currentSyncState = syncState[currentSyncKey];

  async function enqueueSync() {
    if (!selectedId || currentSyncState === "submitting") return;
    const publicationId = selectedId;
    const syncWindow = windowValue;
    const key = `${publicationId}:${syncWindow}`;
    setSyncState((current) => ({ ...current, [key]: "submitting" }));
    setError("");
    try {
      const response = await fetch(
        `/api/video/publications/${encodeURIComponent(publicationId)}/sync`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ window: syncWindow }),
        },
      );
      if (!response.ok) throw new Error("sync_failed");
      setSyncState((current) => ({ ...current, [key]: "queued" }));
    } catch {
      setSyncState((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      setError("同步任务提交失败，请稍后重试。");
    }
  }

  return (
    <section className={styles.workspace}>
      <header className={styles.workspaceHeader}>
        <div>
          <p className={styles.eyebrow}>发布运营</p>
          <h1>数据监控</h1>
          <p>按发布视频查看固定窗口数据、评测状态和同步任务。</p>
        </div>
        <PublishingWorkspaceTabs active="publications" />
      </header>

      {error ? <p className={styles.error} role="alert">{error}</p> : null}

      <div className={styles.monitorLayout}>
        <aside className={styles.recordPane} aria-label="发布记录">
          <div className={styles.paneHeading}>
            <h2>发布记录</h2>
            <span>{records.length}</span>
          </div>
          {loading ? <p className={styles.empty}>正在加载发布记录...</p> : null}
          {!loading && records.length === 0 ? (
            <p className={styles.empty}>还没有可监控的发布视频。</p>
          ) : null}
          <div className={styles.recordList}>
            {records.map((record) => {
              const itemChannel =
                channels.find(
                  (item) => item.id === record.publication.connectionId,
                )?.channelTitle ?? record.publication.connectionId;
              return (
                <button
                  type="button"
                  key={record.publication.id}
                  className={
                    record.publication.id === selectedId
                      ? styles.recordActive
                      : styles.record
                  }
                  onClick={() => {
                    setSelectedId(record.publication.id);
                    setWindowValue("24h");
                  }}
                >
                  <span className={styles.recordTitle}>
                    {record.publication.metadataSnapshot.title}
                  </span>
                  <span className={styles.recordMeta}>{itemChannel}</span>
                  <span className={statusTone(record.publication.status)}>
                    {STATUS_LABELS[record.publication.status]}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        <div className={styles.detailPane}>
          {!selected ? (
            <div className={styles.emptyDetail}>选择一条发布记录查看数据。</div>
          ) : (
            <>
              <section className={styles.publicationSummary}>
                <div>
                  <p className={styles.contextLabel}>当前视频</p>
                  <h2>{selected.publication.metadataSnapshot.title}</h2>
                  <p>{channelName}</p>
                </div>
                <div className={styles.summaryActions}>
                  <span className={statusTone(selected.publication.status)}>
                    {STATUS_LABELS[selected.publication.status]}
                  </span>
                  {selected.publication.providerUrl ? (
                    <a
                      href={selected.publication.providerUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      查看 YouTube 视频
                    </a>
                  ) : null}
                </div>
              </section>

              <dl className={styles.strategyStrip}>
                <div>
                  <dt>运营目标</dt>
                  <dd>
                    {objectiveLabel(
                      selected.publication.strategySnapshot.objective,
                    )}
                  </dd>
                </div>
                <div>
                  <dt>内容对象</dt>
                  <dd>
                    {selected.publication.strategySnapshot.entityName ??
                      "未指定"}
                  </dd>
                </div>
                <div>
                  <dt>视频形态</dt>
                  <dd>{selected.publication.strategySnapshot.format}</dd>
                </div>
                <div className={styles.strategyWide}>
                  <dt>发布策略</dt>
                  <dd>{selected.publication.strategySnapshot.strategy}</dd>
                </div>
              </dl>

              <div className={styles.windowTabs} role="tablist" aria-label="数据窗口">
                {WINDOWS.map((window) => (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={window.value === windowValue}
                    key={window.value}
                    className={
                      window.value === windowValue
                        ? styles.windowTabActive
                        : styles.windowTab
                    }
                    onClick={() => setWindowValue(window.value)}
                  >
                    {window.label}
                  </button>
                ))}
              </div>

              {detailLoading ? (
                <p className={styles.emptyDetail}>正在读取数据快照...</p>
              ) : (
                <div className={styles.dataColumns}>
                  <section className={styles.dataSection}>
                    <div className={styles.sectionHeading}>
                      <div>
                        <p className={styles.contextLabel}>YouTube Analytics</p>
                        <h3>原始指标</h3>
                      </div>
                      <span>
                        {snapshot?.dataThroughDate
                          ? `数据截至 ${snapshot.dataThroughDate}`
                          : "尚无数据截止日期"}
                      </span>
                    </div>
                    <div className={styles.metricsGrid}>
                      {METRICS.map((metric) => (
                        <div className={styles.metric} key={metric.key}>
                          <span>{metric.label}</span>
                          <strong>
                            {formatMetric(
                              snapshot?.metrics[metric.key] ?? null,
                              metric.kind,
                            )}
                          </strong>
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className={styles.dataSection}>
                    <div className={styles.sectionHeading}>
                      <div>
                        <p className={styles.contextLabel}>同范围相对评测</p>
                        <h3>系统评测</h3>
                      </div>
                      <span>{evaluationStatus(evaluation)}</span>
                    </div>
                    {evaluation ? (
                      <>
                        <div className={styles.scoreLine}>
                          <strong>
                            {evaluation.status === "descriptive" ||
                            evaluation.objectiveScore === null
                              ? "样本不足"
                              : `${evaluation.objectiveScore.toFixed(0)} 分`}
                          </strong>
                          <span>
                            基线样本 {evaluation.baselineSampleSize} 条
                          </span>
                        </div>
                        {evaluation.components.length > 0 ? (
                          <div className={styles.componentList}>
                            {evaluation.components.map((component) => (
                              <div key={component.metric}>
                                <span>{component.metric}</span>
                                <strong>
                                  {component.index === null
                                    ? "不可用"
                                    : `${component.index.toFixed(0)}`}
                                </strong>
                              </div>
                            ))}
                          </div>
                        ) : null}
                        {evaluation.limitations.length > 0 ? (
                          <ul className={styles.limitations}>
                            {evaluation.limitations.map((limitation) => (
                              <li key={limitation}>{limitation}</li>
                            ))}
                          </ul>
                        ) : null}
                      </>
                    ) : (
                      <p className={styles.empty}>
                        当前窗口尚未形成评测，原始数据仍会独立保留。
                      </p>
                    )}
                  </section>
                </div>
              )}

              <div className={styles.syncBar}>
                <div>
                  <strong>
                    {currentSyncState === "queued"
                      ? "同步任务已进入队列"
                      : snapshot
                        ? "快照已记录"
                        : "当前窗口暂无快照"}
                  </strong>
                  <span>
                    同步由后台任务执行，本页不会把排队状态显示为完成。
                  </span>
                </div>
                <button
                  type="button"
                  className={styles.primaryButton}
                  onClick={() => void enqueueSync()}
                  disabled={
                    currentSyncState === "submitting" ||
                    snapshot?.status === "ready"
                  }
                >
                  {currentSyncState === "submitting"
                    ? "正在提交..."
                    : WINDOWS.find((item) => item.value === windowValue)!
                        .syncLabel}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
