"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type {
  PublicPublication,
  PublicPublishingJob,
} from "../../video/publishing/publication-service";
import styles from "./youtube-publish-control.module.css";

type FinalVideoArtifact = {
  id: string;
  sizeBytes: number;
  durationMs: number;
  width: number;
  height: number;
  downloadUrl: string;
  outputPlanRevision: number;
};

type Props = {
  outputPlanId: string;
  outputPlanRevision: number;
  publicationPackageReady: boolean;
  selectedConnectionId: string | null;
  defaultPrivacyStatus?: "private" | "unlisted" | "public";
  defaultScheduleMode?: "immediate" | "future";
  finalVideoArtifact: FinalVideoArtifact | null;
  fetchFn?: typeof fetch;
  schedulePoll?: typeof window.setTimeout;
  clearScheduledPoll?: typeof window.clearTimeout;
};

type PublicationRecord = {
  publication: PublicPublication;
  jobs: PublicPublishingJob[];
};

type ViewState = {
  tone: "idle" | "progress" | "success" | "danger" | "warning";
  title: string;
  detail: string;
  progressPercent?: number;
  uploadedBytes?: number;
  publishedUrl?: string;
  canRetry: boolean;
  inFlight: boolean;
  needsReauth: boolean;
};

const LIFECYCLE_STEPS = [
  "准备完成",
  "等待发布服务",
  "上传视频",
  "YouTube 处理",
  "发布完成",
] as const;

const LOAD_ERROR_MESSAGE = "暂时无法读取 YouTube 发布状态，请稍后刷新重试。";
const SUBMIT_ERROR_MESSAGE = "暂时无法提交 YouTube 发布，请稍后重试。";

function defaultSchedulePoll(handler: TimerHandler, timeout?: number) {
  return window.setTimeout(handler, timeout);
}

function defaultClearScheduledPoll(timer: number | undefined) {
  if (timer !== undefined) {
    window.clearTimeout(timer);
  }
}

function parseRecord(value: unknown): PublicationRecord | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as { publication?: unknown; jobs?: unknown };
  const publication = raw.publication as PublicPublication | undefined;
  if (!publication || typeof publication.id !== "string") return null;
  const jobs = Array.isArray(raw.jobs)
    ? raw.jobs.filter((job): job is PublicPublishingJob => !!job && typeof job === "object" && typeof (job as PublicPublishingJob).id === "string")
    : [];
  return { publication, jobs };
}

function parseList(value: unknown) {
  if (!value || typeof value !== "object") return [] as PublicationRecord[];
  const publications = (value as { publications?: unknown }).publications;
  return Array.isArray(publications)
    ? publications.map(parseRecord).filter((record): record is PublicationRecord => record !== null)
    : [];
}

function parseMutation(value: unknown) {
  const record = parseRecord(value);
  if (record) return record;
  if (!value || typeof value !== "object") return null;
  const raw = value as { publication?: unknown; job?: unknown };
  const publication = raw.publication as PublicPublication | undefined;
  const job = raw.job as PublicPublishingJob | undefined;
  if (!publication || typeof publication.id !== "string") return null;
  return {
    publication,
    jobs: job && typeof job.id === "string" ? [job] : [],
  };
}

function latestJob(jobs: PublicPublishingJob[]) {
  return [...jobs].sort(
    (left, right) =>
      right.updatedAt.localeCompare(left.updatedAt) ||
      right.createdAt.localeCompare(left.createdAt) ||
      right.id.localeCompare(left.id),
  )[0] ?? null;
}

function isTerminal(record: PublicationRecord | null) {
  return record
    ? ["published", "failed", "cancelled"].includes(record.publication.status)
    : false;
}

function isNeedsReauth(record: PublicationRecord | null) {
  return latestJob(record?.jobs ?? [])?.lastErrorCode?.includes("REAUTH") === true;
}

function shouldPoll(record: PublicationRecord | null) {
  return !!record && !isTerminal(record) && !isNeedsReauth(record);
}

function isRetryableFailure(record: PublicationRecord | null) {
  const job = latestJob(record?.jobs ?? []);
  return !!record &&
    record.publication.status === "failed" &&
    job?.status === "failed" &&
    job.retryable === true;
}

function blocksSubmit(record: PublicationRecord | null) {
  if (!record) return false;
  if (record.publication.status === "published" || record.publication.status === "cancelled") {
    return true;
  }
  return record.publication.status === "failed" && !isRetryableFailure(record);
}

function nextDelay(step: number) {
  return Math.min(10_000, 2_000 * (2 ** Math.min(step, 3)));
}

function formatBytes(bytes: number) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatRetryAt(value: string | null) {
  if (!value) return "稍后";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "稍后";
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function parseScheduledAt(value: string) {
  if (!value.trim()) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function selectRecord(
  records: PublicationRecord[],
  outputPlanId: string,
  outputPlanRevision: number,
  selectedConnectionId: string | null,
  finalVideoArtifact: FinalVideoArtifact | null,
) {
  if (!selectedConnectionId || !finalVideoArtifact) return null;
  return records
    .filter((record) => (
      record.publication.outputPlanId === outputPlanId &&
      record.publication.outputPlanRevision === outputPlanRevision &&
      record.publication.connectionId === selectedConnectionId &&
      record.publication.renderArtifactId === finalVideoArtifact.id
    ))
    .sort(
      (left, right) =>
        right.publication.updatedAt.localeCompare(left.publication.updatedAt) ||
        right.publication.createdAt.localeCompare(left.publication.createdAt) ||
        right.publication.id.localeCompare(left.publication.id),
    )[0] ?? null;
}

function toneClassName(tone: ViewState["tone"]) {
  if (tone === "progress") return styles.statusProgress;
  if (tone === "success") return styles.statusSuccess;
  if (tone === "danger") return styles.statusDanger;
  if (tone === "warning") return styles.statusWarning;
  return "";
}

function lifecycleStep(record: PublicationRecord | null) {
  if (!record) return 0;
  if (record.publication.status === "queued") return 1;
  if (record.publication.status === "uploading") return 2;
  if (record.publication.status === "processing") return 3;
  if (record.publication.status === "published") return 4;

  const stage = latestJob(record.jobs)?.stage ?? "";
  if (stage.includes("processing") || stage.includes("published")) return 3;
  if (stage.includes("upload")) return 2;
  return 1;
}

function describeState(record: PublicationRecord | null, finalVideoArtifact: FinalVideoArtifact | null): ViewState {
  if (!record) {
    return {
      tone: "idle",
      title: "准备发布",
      detail: "选择频道并确认成片与发布文案后，即可提交 YouTube 发布。",
      canRetry: false,
      inFlight: false,
      needsReauth: false,
    };
  }

  if (isNeedsReauth(record)) {
    return {
      tone: "warning",
      title: "需要重新授权",
      detail: "频道授权失效，需要重新连接后再继续发布",
      canRetry: false,
      inFlight: false,
      needsReauth: true,
    };
  }

  const job = latestJob(record.jobs);
  if (job?.status === "retry_wait") {
    return {
      tone: "warning",
      title: "上传暂时中断，等待自动重试",
      detail: `预计 ${formatRetryAt(job.nextAttemptAt)} 重试${job.lastErrorCode ? `（${job.lastErrorCode}）` : ""}。`,
      canRetry: false,
      inFlight: true,
      needsReauth: false,
    };
  }

  if (record.publication.status === "queued") {
    return {
      tone: "progress",
      title: "等待发布服务接单",
      detail: "任务已提交，尚未开始上传。",
      canRetry: false,
      inFlight: true,
      needsReauth: false,
    };
  }

  if (record.publication.status === "uploading") {
    const progress = Math.max(0, Math.min(1, latestJob(record.jobs)?.progress ?? 0));
    return {
      tone: "progress",
      title: "正在上传到 YouTube",
      detail: "上传进度会持续保留，即使刷新后也会恢复。",
      progressPercent: Math.round(progress * 100),
      uploadedBytes: finalVideoArtifact ? Math.round(finalVideoArtifact.sizeBytes * progress) : undefined,
      canRetry: false,
      inFlight: true,
      needsReauth: false,
    };
  }

  if (record.publication.status === "processing") {
    return {
      tone: "progress",
      title: "YouTube 正在处理视频",
      detail: "视频已上传，正在等待 YouTube 完成转码和处理。",
      canRetry: false,
      inFlight: true,
      needsReauth: false,
    };
  }

  if (record.publication.status === "published") {
    return {
      tone: "success",
      title: "已发布到 YouTube",
      detail: "该成片已经完成发布。",
      publishedUrl: record.publication.providerUrl ?? undefined,
      canRetry: false,
      inFlight: false,
      needsReauth: false,
    };
  }

  if (record.publication.status === "failed") {
    const job = latestJob(record.jobs);
    return {
      tone: "danger",
      title: "发布失败",
      detail: job?.lastErrorCode ? `错误代码：${job.lastErrorCode}` : "发布任务失败，请检查后重试。",
      canRetry: job?.status === "failed" && job.retryable === true,
      inFlight: false,
      needsReauth: false,
    };
  }

  return {
    tone: "warning",
    title: "发布已取消",
    detail: "该发布任务已取消。",
    canRetry: false,
    inFlight: false,
    needsReauth: false,
  };
}

export function YoutubePublishControl(props: Props) {
  const fetchFn = props.fetchFn ?? fetch;
  const schedulePoll = props.schedulePoll ?? defaultSchedulePoll;
  const clearScheduledPoll = props.clearScheduledPoll ?? defaultClearScheduledPoll;

  const [privacyStatus, setPrivacyStatus] = useState<"private" | "unlisted" | "public">("private");
  const [scheduleMode, setScheduleMode] = useState<"immediate" | "future">("immediate");
  const [scheduledAtLocal, setScheduledAtLocal] = useState("");
  const [record, setRecord] = useState<PublicationRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const contextKey = `${props.selectedConnectionId ?? ""}|${props.outputPlanId}|${props.outputPlanRevision}|${props.finalVideoArtifact?.id ?? ""}`;
  const scheduledAtIso = scheduleMode === "future" ? parseScheduledAt(scheduledAtLocal) : null;
  const scheduledPrivacyLocked = scheduleMode === "future";
  const state = useMemo(() => describeState(record, props.finalVideoArtifact), [record, props.finalVideoArtifact]);
  const currentLifecycleStep = lifecycleStep(record);

  const mountedRef = useRef(true);
  const contextKeyRef = useRef(contextKey);
  const timerRef = useRef<number | undefined>(undefined);
  const loadRunRef = useRef(0);
  const pollRunRef = useRef(0);
  const pollStepRef = useRef(0);
  const submitRunRef = useRef(0);
  const submitBusyRef = useRef(false);

  contextKeyRef.current = contextKey;

  const stopPolling = useCallback(() => {
    pollRunRef.current += 1;
    pollStepRef.current = 0;
    clearScheduledPoll(timerRef.current);
    timerRef.current = undefined;
  }, [clearScheduledPoll]);

  const pollPublication = useCallback(async (publicationId: string, runId: number) => {
    try {
      const response = await fetchFn(`/api/video/publications/${encodeURIComponent(publicationId)}`, {
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);
      const nextRecord = parseRecord(payload);
      if (runId !== pollRunRef.current) return;
      if (!response.ok || !nextRecord) {
        stopPolling();
        setError(LOAD_ERROR_MESSAGE);
        return;
      }
      setRecord(nextRecord);
      if (!shouldPoll(nextRecord)) {
        stopPolling();
        return;
      }
      pollStepRef.current += 1;
      timerRef.current = schedulePoll(
        () => void pollPublication(publicationId, runId),
        nextDelay(pollStepRef.current),
      ) as number;
    } catch {
      if (runId !== pollRunRef.current) return;
      stopPolling();
      setError(LOAD_ERROR_MESSAGE);
    }
  }, [fetchFn, schedulePoll, stopPolling]);

  const beginPolling = useCallback((publicationId: string) => {
    stopPolling();
    const runId = pollRunRef.current;
    timerRef.current = schedulePoll(
      () => void pollPublication(publicationId, runId),
      nextDelay(0),
    ) as number;
  }, [pollPublication, schedulePoll, stopPolling]);

  useEffect(() => {
    submitRunRef.current += 1;
    submitBusyRef.current = false;
    setSubmitting(false);
  }, [contextKey]);

  useEffect(() => {
    const nextScheduleMode = props.defaultScheduleMode ?? "immediate";
    setScheduleMode(nextScheduleMode);
    setPrivacyStatus(
      nextScheduleMode === "future"
        ? "private"
        : props.defaultPrivacyStatus ?? "private",
    );
    setScheduledAtLocal("");
  }, [
    props.defaultPrivacyStatus,
    props.defaultScheduleMode,
    props.selectedConnectionId,
  ]);

  useEffect(() => () => {
    mountedRef.current = false;
    loadRunRef.current += 1;
    submitRunRef.current += 1;
    submitBusyRef.current = false;
    stopPolling();
  }, [stopPolling]);

  useEffect(() => {
    stopPolling();
    setError("");
    const loadId = ++loadRunRef.current;
    if (!props.selectedConnectionId || !props.finalVideoArtifact) {
      setRecord(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    void fetchFn("/api/video/publications", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error("publication_list_failed");
        return parseList(payload);
      })
      .then((records) => {
        if (loadId !== loadRunRef.current) return;
        const selected = selectRecord(
          records,
          props.outputPlanId,
          props.outputPlanRevision,
          props.selectedConnectionId,
          props.finalVideoArtifact,
        );
        setRecord(selected);
        if (selected && shouldPoll(selected)) {
          beginPolling(selected.publication.id);
        }
      })
      .catch(() => {
        if (loadId !== loadRunRef.current) return;
        setRecord(null);
        setError(LOAD_ERROR_MESSAGE);
      })
      .finally(() => {
        if (loadId === loadRunRef.current) {
          setLoading(false);
        }
      });
  }, [
    beginPolling,
    fetchFn,
    props.finalVideoArtifact,
    props.outputPlanId,
    props.outputPlanRevision,
    props.selectedConnectionId,
    stopPolling,
  ]);

  async function submit() {
    if (
      submitBusyRef.current ||
      !props.selectedConnectionId ||
      !props.finalVideoArtifact ||
      !props.publicationPackageReady ||
      loading ||
      state.inFlight ||
      blocksSubmit(record) ||
      state.needsReauth ||
      (scheduleMode === "future" && !scheduledAtIso)
    ) {
      return;
    }

    submitBusyRef.current = true;
    setSubmitting(true);
    setError("");
    const submitRun = ++submitRunRef.current;
    const submitContextKey = contextKeyRef.current;

    try {
      const retrying = !!record && state.canRetry;
      const response = await fetchFn(
        retrying
          ? `/api/video/publications/${encodeURIComponent(record.publication.id)}/retry`
          : "/api/video/publications",
        retrying
          ? { method: "POST" }
          : {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                connectionId: props.selectedConnectionId,
                outputPlanId: props.outputPlanId,
                expectedRevision: props.outputPlanRevision,
                renderArtifactId: props.finalVideoArtifact.id,
                privacyStatus,
                scheduledAt: scheduledAtIso,
              }),
            },
      );
      const payload = await response.json().catch(() => null);
      const nextRecord = parseMutation(payload);
      if (!response.ok || !nextRecord) {
        throw new Error("publication_submit_failed");
      }
      if (
        !mountedRef.current ||
        submitRun !== submitRunRef.current ||
        submitContextKey !== contextKeyRef.current
      ) {
        return;
      }
      setRecord(nextRecord);
      if (shouldPoll(nextRecord)) {
        beginPolling(nextRecord.publication.id);
      } else {
        stopPolling();
      }
    } catch {
      if (
        !mountedRef.current ||
        submitRun !== submitRunRef.current ||
        submitContextKey !== contextKeyRef.current
      ) {
        return;
      }
      setError(SUBMIT_ERROR_MESSAGE);
    } finally {
      submitBusyRef.current = false;
      if (
        mountedRef.current &&
        submitRun === submitRunRef.current &&
        submitContextKey === contextKeyRef.current
      ) {
        setSubmitting(false);
      }
    }
  }

  const publishDisabled =
    !props.selectedConnectionId ||
    !props.finalVideoArtifact ||
    !props.publicationPackageReady ||
    loading ||
    submitting ||
    state.inFlight ||
    blocksSubmit(record) ||
    state.needsReauth ||
    (scheduleMode === "future" && !scheduledAtIso);

  return (
    <section className={styles.control} aria-label="YouTube 发布">
      <div className="videoops-property-heading">
        <span>YouTube 发布</span>
        <strong>发布设置与进度</strong>
        <small>只会提交当前成片，不会重新渲染视频或复用其他轮询逻辑。</small>
      </div>

      <div className={styles.readiness} aria-label="发布前检查">
        <span className={props.selectedConnectionId ? styles.ready : undefined}>频道</span>
        <span className={props.finalVideoArtifact ? styles.ready : undefined}>最终成片</span>
        <span className={props.publicationPackageReady ? styles.ready : undefined}>发布文案</span>
      </div>

      <ol className={styles.lifecycle} aria-label="YouTube 发布进度">
        {LIFECYCLE_STEPS.map((label, index) => {
          const stepState = index < currentLifecycleStep
            ? "complete"
            : index === currentLifecycleStep
              ? "current"
              : "pending";
          return (
            <li className={styles.lifecycleStep} data-state={stepState} key={label}>
              <span aria-hidden="true">{index < currentLifecycleStep ? "✓" : index + 1}</span>
              <strong>{label}</strong>
            </li>
          );
        })}
      </ol>

      <div className={styles.grid}>
        <fieldset className={styles.fieldset}>
          <legend>可见性</legend>
          <label>
            <input type="radio" name="youtube-privacy" checked={privacyStatus === "private"} onChange={() => setPrivacyStatus("private")} />
            私密
          </label>
          <label>
            <input
              type="radio"
              name="youtube-privacy"
              checked={privacyStatus === "unlisted"}
              disabled={scheduledPrivacyLocked}
              onChange={() => setPrivacyStatus("unlisted")}
            />
            不公开
          </label>
          <label>
            <input
              type="radio"
              name="youtube-privacy"
              checked={privacyStatus === "public"}
              disabled={scheduledPrivacyLocked}
              onChange={() => setPrivacyStatus("public")}
            />
            公开
          </label>
        </fieldset>

        <fieldset className={styles.fieldset}>
          <legend>发布时间</legend>
          <label>
            <input type="radio" name="youtube-schedule-mode" checked={scheduleMode === "immediate"} onChange={() => setScheduleMode("immediate")} />
            立即发布
          </label>
          <label>
            <input
              type="radio"
              name="youtube-schedule-mode"
              checked={scheduleMode === "future"}
              onChange={() => {
                setScheduleMode("future");
                setPrivacyStatus("private");
              }}
            />
            定时发布
          </label>
          {scheduleMode === "future" ? (
            <label className={styles.datetime}>
              计划发布时间
              <input
                aria-label="计划发布时间"
                type="datetime-local"
                value={scheduledAtLocal}
                onChange={(event) => setScheduledAtLocal(event.target.value)}
              />
            </label>
          ) : null}
        </fieldset>
      </div>

      <div
        className={[styles.status, toneClassName(state.tone)].filter(Boolean).join(" ")}
        role={state.tone === "danger" || state.tone === "warning" ? "alert" : "status"}
      >
        <strong>{state.title}</strong>
        <p>{state.detail}</p>
        {state.progressPercent !== undefined && props.finalVideoArtifact ? (
          <div className={styles.progress}>
            <div>
              <span>{state.progressPercent}%</span>
              <span>{formatBytes(state.uploadedBytes ?? 0)} / {formatBytes(props.finalVideoArtifact.sizeBytes)}</span>
            </div>
            <progress aria-label="YouTube 上传进度" max={100} value={state.progressPercent} />
          </div>
        ) : null}
        {record?.publication.status === "processing" ? (
          <div
            className={styles.processingActivity}
            data-testid="youtube-processing-activity"
            aria-label="YouTube 正在处理"
          >
            <span aria-hidden="true" />
          </div>
        ) : null}
        {state.publishedUrl ? (
          <a href={state.publishedUrl} target="_blank" rel="noreferrer">
            在 YouTube 查看
          </a>
        ) : null}
      </div>

      {error ? <p className={styles.error} role="alert">{error}</p> : null}

      <div className="videoops-property-actions">
        <button type="button" onClick={() => void submit()} disabled={publishDisabled}>
          {submitting
            ? "提交中..."
            : state.canRetry
              ? "重试发布到 YouTube"
              : scheduleMode === "future"
                ? "安排定时发布"
                : "立即发布到 YouTube"}
        </button>
      </div>
    </section>
  );
}
