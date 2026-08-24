"use client";

import Link from "next/link";
import React, { useEffect, useRef, useState } from "react";

import { PublishingWorkspaceTabs } from "./publishing-workspace-tabs";
import workspaceStyles from "./publishing-workspace.module.css";
import styles from "./direct-publication-workspace.module.css";

type PrivacyStatus = "private" | "unlisted" | "public";
type ScheduleMode = "immediate" | "future";

type Channel = {
  id: string;
  channelTitle: string;
  status: string;
  hasRefreshToken: boolean;
  defaultPrivacyStatus: PrivacyStatus;
  defaultScheduleMode: ScheduleMode;
};

type TaskStatus = "uploading" | "ready" | "submitting" | "queued" | "error";

type PublicationTask = {
  id: string;
  fileName: string;
  assetId: string | null;
  title: string;
  description: string;
  tags: string;
  connectionId: string;
  privacyStatus: PrivacyStatus;
  scheduleMode: ScheduleMode;
  scheduledLocal: string;
  copyConnectionId: string;
  selected: boolean;
  status: TaskStatus;
  error: string;
  publicationId: string | null;
};

type Props = {
  fetchFn?: typeof fetch;
};

const PRIVACY_LABELS: Record<PrivacyStatus, string> = {
  private: "私密",
  unlisted: "不公开",
  public: "公开",
};

function taskTitle(fileName: string) {
  return fileName.replace(/\.mp4$/i, "");
}

function newTaskId() {
  return `direct-task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function channelPolicy(channel: Channel | undefined) {
  const scheduleMode = channel?.defaultScheduleMode ?? "immediate";
  return {
    scheduleMode,
    privacyStatus:
      scheduleMode === "future"
        ? "private" as const
        : channel?.defaultPrivacyStatus ?? "private",
  };
}

function normalizedChannels(payload: unknown): Channel[] {
  if (!payload || typeof payload !== "object") return [];
  const connections = (payload as { connections?: unknown }).connections;
  if (!Array.isArray(connections)) return [];
  return connections.filter((item): item is Channel => {
    if (!item || typeof item !== "object") return false;
    const value = item as Record<string, unknown>;
    return (
      typeof value.id === "string" &&
      typeof value.channelTitle === "string" &&
      value.status === "active" &&
      value.hasRefreshToken === true &&
      ["private", "unlisted", "public"].includes(String(value.defaultPrivacyStatus)) &&
      ["immediate", "future"].includes(String(value.defaultScheduleMode))
    );
  });
}

function taskStatusLabel(task: PublicationTask) {
  if (task.status === "uploading") return "正在上传素材";
  if (task.status === "submitting") return "正在提交";
  if (task.status === "queued") return "已进入发布队列";
  if (task.status === "error") return task.error || "任务处理失败";
  return "待提交";
}

export function DirectPublicationWorkspace({ fetchFn = fetch }: Props = {}) {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [tasks, setTasks] = useState<PublicationTask[]>([]);
  const [loadingChannels, setLoadingChannels] = useState(true);
  const [pageError, setPageError] = useState("");
  const [batchConnectionId, setBatchConnectionId] = useState("");
  const [batchPrivacy, setBatchPrivacy] = useState<PrivacyStatus>("private");
  const [batchMode, setBatchMode] = useState<ScheduleMode>("immediate");
  const [batchScheduledLocal, setBatchScheduledLocal] = useState("");
  const loadStarted = useRef(false);

  useEffect(() => {
    if (loadStarted.current) return;
    loadStarted.current = true;
    void (async () => {
      try {
        const response = await fetchFn("/api/youtube/connections", {
          cache: "no-store",
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error("connections_failed");
        const next = normalizedChannels(payload);
        setChannels(next);
        setBatchConnectionId(next[0]?.id ?? "");
        const policy = channelPolicy(next[0]);
        setBatchPrivacy(policy.privacyStatus);
        setBatchMode(policy.scheduleMode);
      } catch {
        setPageError("暂时无法加载可发布频道，请稍后重试。");
      } finally {
        setLoadingChannels(false);
      }
    })();
  }, [fetchFn]);

  function updateTask(id: string, update: Partial<PublicationTask>) {
    setTasks((current) => current.map((task) =>
      task.id === id ? { ...task, ...update } : task,
    ));
  }

  async function uploadFile(file: File, task: PublicationTask) {
    const formData = new FormData();
    formData.set("file", file);
    try {
      const response = await fetchFn("/api/video/assets/upload", {
        method: "POST",
        body: formData,
      });
      const payload = await response.json().catch(() => null) as {
        assetId?: unknown;
        error?: unknown;
      } | null;
      if (!response.ok || typeof payload?.assetId !== "string") {
        throw new Error(
          typeof payload?.error === "string" ? payload.error : "素材上传失败",
        );
      }
      updateTask(task.id, {
        assetId: payload.assetId,
        status: "ready",
        error: "",
      });
    } catch (error) {
      updateTask(task.id, {
        status: "error",
        error: error instanceof Error ? error.message : "素材上传失败",
      });
    }
  }

  function addFiles(fileList: FileList | null) {
    const files = Array.from(fileList ?? []);
    if (!files.length) return;
    const defaultChannel = channels[0];
    const policy = channelPolicy(defaultChannel);
    const next = files.map((file) => {
      const isMp4 = file.type === "video/mp4" || file.name.toLowerCase().endsWith(".mp4");
      const task: PublicationTask = {
        id: newTaskId(),
        fileName: file.name,
        assetId: null,
        title: taskTitle(file.name),
        description: "",
        tags: "",
        connectionId: defaultChannel?.id ?? "",
        privacyStatus: policy.privacyStatus,
        scheduleMode: policy.scheduleMode,
        scheduledLocal: "",
        copyConnectionId:
          channels.find((channel) => channel.id !== defaultChannel?.id)?.id ??
          defaultChannel?.id ??
          "",
        selected: true,
        status: isMp4 ? "uploading" : "error",
        error: isMp4 ? "" : "仅支持 MP4 视频",
        publicationId: null,
      };
      return { file, task, isMp4 };
    });
    setTasks((current) => [...current, ...next.map((item) => item.task)]);
    for (const item of next) {
      if (item.isMp4) void uploadFile(item.file, item.task);
    }
  }

  function changeTaskChannel(task: PublicationTask, connectionId: string) {
    const policy = channelPolicy(channels.find((channel) => channel.id === connectionId));
    updateTask(task.id, {
      connectionId,
      privacyStatus: policy.privacyStatus,
      scheduleMode: policy.scheduleMode,
      scheduledLocal: "",
    });
  }

  function copyTask(task: PublicationTask) {
    const connectionId = task.copyConnectionId;
    if (!connectionId || connectionId === task.connectionId) return;
    const policy = channelPolicy(channels.find((channel) => channel.id === connectionId));
    setTasks((current) => [...current, {
      ...task,
      id: newTaskId(),
      connectionId,
      privacyStatus: policy.privacyStatus,
      scheduleMode: policy.scheduleMode,
      scheduledLocal: "",
      copyConnectionId:
        channels.find((channel) => channel.id !== connectionId)?.id ?? connectionId,
      status: task.assetId ? "ready" : task.status,
      error: "",
      publicationId: null,
    }]);
  }

  function applyBatchSettings() {
    const selectedChannel = channels.find((channel) => channel.id === batchConnectionId);
    setTasks((current) => current.map((task) => {
      if (!task.selected || task.status === "queued") return task;
      return {
        ...task,
        connectionId: selectedChannel?.id ?? task.connectionId,
        privacyStatus: batchMode === "future" ? "private" : batchPrivacy,
        scheduleMode: batchMode,
        scheduledLocal: batchMode === "future" ? batchScheduledLocal : "",
      };
    }));
  }

  async function submitTask(task: PublicationTask) {
    if (!task.assetId || task.status === "uploading" || task.status === "queued") return;
    if (!task.title.trim()) {
      updateTask(task.id, { status: "error", error: "请填写视频标题" });
      return;
    }
    let scheduledAt: string | null = null;
    if (task.scheduleMode === "future") {
      const date = new Date(task.scheduledLocal);
      if (!task.scheduledLocal || !Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) {
        updateTask(task.id, { status: "error", error: "请选择未来的预约时间" });
        return;
      }
      scheduledAt = date.toISOString();
    }

    updateTask(task.id, { status: "submitting", error: "" });
    try {
      const response = await fetchFn("/api/video/publications/direct", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          connectionId: task.connectionId,
          assetId: task.assetId,
          metadata: {
            title: task.title,
            description: task.description,
            tags: task.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
          },
          privacyStatus:
            task.scheduleMode === "future" ? "private" : task.privacyStatus,
          scheduledAt,
        }),
      });
      const payload = await response.json().catch(() => null) as {
        publication?: { id?: unknown };
        error?: unknown;
      } | null;
      if (!response.ok || typeof payload?.publication?.id !== "string") {
        throw new Error(
          typeof payload?.error === "string" ? payload.error : "发布任务提交失败",
        );
      }
      updateTask(task.id, {
        status: "queued",
        publicationId: payload.publication.id,
      });
    } catch (error) {
      updateTask(task.id, {
        status: "error",
        error: error instanceof Error ? error.message : "发布任务提交失败",
      });
    }
  }

  async function submitAll() {
    const pending = tasks.filter((task) =>
      task.selected && task.assetId && task.status !== "queued" && task.status !== "uploading",
    );
    let cursor = 0;
    async function runNext() {
      while (cursor < pending.length) {
        const task = pending[cursor++];
        await submitTask(task);
      }
    }
    await Promise.all(Array.from(
      { length: Math.min(3, pending.length) },
      () => runNext(),
    ));
  }

  const selectedCount = tasks.filter((task) => task.selected).length;
  const queuedCount = tasks.filter((task) => task.status === "queued").length;

  return (
    <section className={workspaceStyles.workspace}>
      <header className={workspaceStyles.workspaceHeader}>
        <div>
          <p className={workspaceStyles.eyebrow}>发布运营</p>
          <h1>内容发布</h1>
          <p>上传已剪辑完成的视频，创建独立的 YouTube 发布任务。</p>
        </div>
        <PublishingWorkspaceTabs active="create" />
      </header>

      <div className={styles.commandBar}>
        <div>
          <strong>发布任务</strong>
          <span>{tasks.length} 条任务 · {selectedCount} 条已选 · {queuedCount} 条已提交</span>
        </div>
        <div className={styles.commandActions}>
          <label className={styles.uploadButton} htmlFor="direct-video-upload">
            上传成片
          </label>
          <input
            id="direct-video-upload"
            className={styles.fileInput}
            type="file"
            accept="video/mp4,.mp4"
            multiple
            onChange={(event) => {
              addFiles(event.currentTarget.files);
              event.currentTarget.value = "";
            }}
            disabled={loadingChannels || channels.length === 0}
          />
          <button
            type="button"
            className={styles.primaryButton}
            disabled={!tasks.some((task) => task.selected && task.assetId && task.status !== "queued")}
            onClick={() => void submitAll()}
          >
            提交全部任务
          </button>
        </div>
      </div>

      {pageError ? <p className={styles.errorBanner} role="alert">{pageError}</p> : null}
      {!loadingChannels && channels.length === 0 ? (
        <div className={styles.emptyState}>
          <strong>没有可用于发布的 YouTube 频道</strong>
          <span>请先完成频道授权并确认授权状态有效。</span>
          <Link href="/clip/publications/channels">前往频道账号</Link>
        </div>
      ) : null}

      {tasks.length > 0 ? (
        <div className={styles.batchBar} aria-label="批量设置">
          <label>
            <span>频道</span>
            <select value={batchConnectionId} onChange={(event) => setBatchConnectionId(event.target.value)}>
              {channels.map((channel) => (
                <option key={channel.id} value={channel.id}>{channel.channelTitle}</option>
              ))}
            </select>
          </label>
          <label>
            <span>可见性</span>
            <select value={batchMode === "future" ? "private" : batchPrivacy} onChange={(event) => setBatchPrivacy(event.target.value as PrivacyStatus)} disabled={batchMode === "future"}>
              {(Object.keys(PRIVACY_LABELS) as PrivacyStatus[]).map((privacy) => (
                <option key={privacy} value={privacy}>{PRIVACY_LABELS[privacy]}</option>
              ))}
            </select>
          </label>
          <label>
            <span>发布时间</span>
            <select value={batchMode} onChange={(event) => {
              const mode = event.target.value as ScheduleMode;
              setBatchMode(mode);
              if (mode === "future") setBatchPrivacy("private");
            }}>
              <option value="immediate">立即发布</option>
              <option value="future">预约发布</option>
            </select>
          </label>
          {batchMode === "future" ? (
            <label>
              <span>预约时间</span>
              <input type="datetime-local" value={batchScheduledLocal} onChange={(event) => setBatchScheduledLocal(event.target.value)} />
            </label>
          ) : null}
          <button type="button" className={styles.secondaryButton} onClick={applyBatchSettings} disabled={selectedCount === 0}>
            应用到已选任务
          </button>
        </div>
      ) : null}

      {tasks.length === 0 && channels.length > 0 ? (
        <div className={styles.emptyState}>
          <strong>上传第一批成片</strong>
          <span>支持同时选择多个 MP4 文件，每个文件会生成一条独立任务。</span>
        </div>
      ) : null}

      {tasks.length > 0 ? (
        <div className={styles.taskMatrix}>
          {tasks.map((task, index) => {
            const displayTitle = task.title.trim() || taskTitle(task.fileName);
            return (
              <article className={styles.taskRow} key={task.id}>
                <div className={styles.taskIdentity}>
                  <input
                    type="checkbox"
                    aria-label={`选择 ${displayTitle}`}
                    checked={task.selected}
                    onChange={(event) => updateTask(task.id, { selected: event.target.checked })}
                  />
                  <div>
                    <strong>{String(index + 1).padStart(2, "0")}</strong>
                    <span title={task.fileName}>{task.fileName}</span>
                  </div>
                </div>

                <div className={styles.metadataFields}>
                  <label>
                    <span>标题</span>
                    <input value={task.title} maxLength={100} onChange={(event) => updateTask(task.id, { title: event.target.value })} />
                  </label>
                  <label>
                    <span>描述</span>
                    <textarea value={task.description} maxLength={5000} rows={2} onChange={(event) => updateTask(task.id, { description: event.target.value })} />
                  </label>
                  <label>
                    <span>标签</span>
                    <input value={task.tags} placeholder="多个标签用逗号分隔" onChange={(event) => updateTask(task.id, { tags: event.target.value })} />
                  </label>
                </div>

                <div className={styles.deliveryFields}>
                  <label>
                    <span>平台</span>
                    <select value="youtube" disabled aria-label={`${displayTitle} 发布平台`}>
                      <option value="youtube">YouTube</option>
                    </select>
                  </label>
                  <label>
                    <span>频道</span>
                    <select value={task.connectionId} aria-label={`${displayTitle} 发布频道`} onChange={(event) => changeTaskChannel(task, event.target.value)}>
                      {channels.map((channel) => (
                        <option key={channel.id} value={channel.id}>{channel.channelTitle}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>可见性</span>
                    <select aria-label={`${displayTitle} 可见性`} value={task.scheduleMode === "future" ? "private" : task.privacyStatus} disabled={task.scheduleMode === "future"} onChange={(event) => updateTask(task.id, { privacyStatus: event.target.value as PrivacyStatus })}>
                      {(Object.keys(PRIVACY_LABELS) as PrivacyStatus[]).map((privacy) => (
                        <option key={privacy} value={privacy}>{PRIVACY_LABELS[privacy]}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>发布时间</span>
                    <select value={task.scheduleMode} onChange={(event) => {
                      const mode = event.target.value as ScheduleMode;
                      updateTask(task.id, {
                        scheduleMode: mode,
                        privacyStatus: mode === "future" ? "private" : task.privacyStatus,
                        scheduledLocal: mode === "immediate" ? "" : task.scheduledLocal,
                      });
                    }}>
                      <option value="immediate">立即发布</option>
                      <option value="future">预约发布</option>
                    </select>
                  </label>
                  {task.scheduleMode === "future" ? (
                    <label className={styles.scheduleField}>
                      <span>预约时间</span>
                      <input aria-label={`${displayTitle} 预约时间`} type="datetime-local" value={task.scheduledLocal} onChange={(event) => updateTask(task.id, { scheduledLocal: event.target.value })} />
                    </label>
                  ) : null}
                </div>

                <div className={styles.taskFooter}>
                  <span className={styles[`status_${task.status}`]} role={task.status === "error" ? "alert" : "status"}>
                    {taskStatusLabel(task)}
                  </span>
                  <div className={styles.rowActions}>
                    {channels.length > 1 && task.status !== "queued" ? (
                      <>
                        <select value={task.copyConnectionId} aria-label={`${displayTitle} 复制到频道`} onChange={(event) => updateTask(task.id, { copyConnectionId: event.target.value })}>
                          {channels.filter((channel) => channel.id !== task.connectionId).map((channel) => (
                            <option key={channel.id} value={channel.id}>{channel.channelTitle}</option>
                          ))}
                        </select>
                        <button type="button" className={styles.textButton} aria-label={`复制 ${displayTitle} 到所选频道`} onClick={() => copyTask(task)}>
                          复制到频道
                        </button>
                      </>
                    ) : null}
                    {task.publicationId ? <Link href="/clip/publications">查看进度</Link> : null}
                    <button type="button" className={styles.textButtonDanger} onClick={() => setTasks((current) => current.filter((item) => item.id !== task.id))}>
                      删除
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
