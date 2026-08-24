"use client";

import React, { useEffect, useRef, useState } from "react";

import { PublishingWorkspaceTabs } from "./publishing-workspace-tabs";
import styles from "./youtube-channel-operations.module.css";

type PrivacyStatus = "private" | "unlisted" | "public";
type ScheduleMode = "immediate" | "future";
type ConnectionStatus = "active" | "needs_reauth" | "revoked" | "error";

type Connection = {
  id: string;
  channelId: string;
  channelTitle: string;
  scopes: string[];
  status: ConnectionStatus;
  hasRefreshToken: boolean;
  lastValidatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  defaultPrivacyStatus: PrivacyStatus;
  defaultScheduleMode: ScheduleMode;
};

type Draft = {
  defaultPrivacyStatus: PrivacyStatus;
  defaultScheduleMode: ScheduleMode;
};

type Props = {
  fetchFn?: typeof fetch;
  navigate?: (url: string) => void;
  confirmRemove?: (channelTitle: string) => boolean;
};

const STATUS_LABELS: Record<ConnectionStatus, string> = {
  active: "已授权",
  needs_reauth: "需要重新授权",
  revoked: "授权已删除",
  error: "连接异常",
};

function defaultNavigate(url: string) {
  window.location.assign(url);
}

function defaultConfirmRemove(channelTitle: string) {
  return window.confirm(`确认删除 ${channelTitle} 的 YouTube 授权？`);
}

function normalizeConnection(raw: unknown): Connection | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const status = value.status;
  const privacy = value.defaultPrivacyStatus;
  const schedule = value.defaultScheduleMode;
  if (
    typeof value.id !== "string"
    || typeof value.channelId !== "string"
    || typeof value.channelTitle !== "string"
    || !Array.isArray(value.scopes)
    || !["active", "needs_reauth", "revoked", "error"].includes(String(status))
    || typeof value.hasRefreshToken !== "boolean"
    || typeof value.createdAt !== "string"
    || typeof value.updatedAt !== "string"
    || !["private", "unlisted", "public"].includes(String(privacy))
    || !["immediate", "future"].includes(String(schedule))
  ) return null;

  return {
    id: value.id,
    channelId: value.channelId,
    channelTitle: value.channelTitle,
    scopes: value.scopes.filter((scope): scope is string => typeof scope === "string"),
    status: status as ConnectionStatus,
    hasRefreshToken: value.hasRefreshToken,
    lastValidatedAt: typeof value.lastValidatedAt === "string" ? value.lastValidatedAt : null,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    defaultPrivacyStatus: privacy as PrivacyStatus,
    defaultScheduleMode: schedule as ScheduleMode,
  };
}

function normalizeConnections(payload: unknown) {
  if (!payload || typeof payload !== "object") return [];
  const values = (payload as { connections?: unknown }).connections;
  if (!Array.isArray(values)) return [];
  return values.map(normalizeConnection).filter((item): item is Connection => item !== null);
}

function formatValidationTime(value: string | null) {
  if (!value) return "尚未校验";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "时间未知";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function YoutubeChannelOperations({
  fetchFn = fetch,
  navigate = defaultNavigate,
  confirmRemove = defaultConfirmRemove,
}: Props = {}) {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loading, setLoading] = useState(true);
  const [authorizing, setAuthorizing] = useState(false);
  const [busy, setBusy] = useState<Record<string, "save" | "refresh" | "delete">>({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const loadStarted = useRef(false);

  function applyConnections(next: Connection[]) {
    setConnections(next);
    setDrafts(Object.fromEntries(next.map((connection) => [connection.id, {
      defaultPrivacyStatus: connection.defaultPrivacyStatus,
      defaultScheduleMode: connection.defaultScheduleMode,
    }])));
  }

  async function loadConnections() {
    setError("");
    try {
      const response = await fetchFn("/api/youtube/connections", { cache: "no-store" });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error("load_failed");
      applyConnections(normalizeConnections(payload));
    } catch {
      setError("暂时无法加载 YouTube 频道，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (loadStarted.current) return;
    loadStarted.current = true;
    const url = new URL(window.location.href);
    if (url.searchParams.get("youtube") === "connected") {
      setMessage("YouTube 频道授权成功");
      url.searchParams.delete("youtube");
      const search = url.searchParams.toString();
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${search ? `?${search}` : ""}${url.hash}`,
      );
    }
    void loadConnections();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function updateConnection(next: Connection) {
    setConnections((current) => current.map((item) => item.id === next.id ? next : item));
    setDrafts((current) => ({
      ...current,
      [next.id]: {
        defaultPrivacyStatus: next.defaultPrivacyStatus,
        defaultScheduleMode: next.defaultScheduleMode,
      },
    }));
  }

  async function startAuthorization() {
    if (authorizing) return;
    setAuthorizing(true);
    setError("");
    try {
      const response = await fetchFn("/api/youtube/oauth/start", { method: "POST" });
      const payload = await response.json().catch(() => null) as { authorizationUrl?: unknown } | null;
      if (!response.ok || typeof payload?.authorizationUrl !== "string") throw new Error("oauth_failed");
      navigate(payload.authorizationUrl);
    } catch {
      setError("暂时无法开始 YouTube 授权，请稍后重试。");
    } finally {
      setAuthorizing(false);
    }
  }

  async function runConnectionAction(
    connection: Connection,
    action: "save" | "refresh" | "delete",
  ) {
    if (busy[connection.id]) return;
    if (action === "delete" && !confirmRemove(connection.channelTitle)) return;
    const draft = drafts[connection.id];
    setBusy((current) => ({ ...current, [connection.id]: action }));
    setError("");
    setMessage("");
    try {
      const endpoint = action === "refresh"
        ? `/api/youtube/connections/${encodeURIComponent(connection.id)}/refresh`
        : `/api/youtube/connections/${encodeURIComponent(connection.id)}`;
      const response = await fetchFn(endpoint, action === "save" ? {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
      } : { method: action === "delete" ? "DELETE" : "POST" });
      const payload = await response.json().catch(() => null) as { connection?: unknown } | null;
      if (!response.ok) throw new Error(`${action}_failed`);
      if (action === "delete") {
        setConnections((current) => current.filter((item) => item.id !== connection.id));
        setDrafts((current) => {
          const next = { ...current };
          delete next[connection.id];
          return next;
        });
        setMessage("频道授权已删除");
      } else {
        const next = normalizeConnection(payload?.connection);
        if (next) updateConnection(next);
        setMessage(action === "save" ? "默认策略已保存" : "授权状态已刷新");
      }
    } catch {
      setError(action === "save"
        ? "默认策略保存失败，请稍后重试。"
        : action === "refresh"
          ? "授权状态刷新失败，请稍后重试。"
          : "频道授权删除失败，请稍后重试。");
    } finally {
      setBusy((current) => {
        const next = { ...current };
        delete next[connection.id];
        return next;
      });
    }
  }

  return (
    <section className={styles.workspace}>
      <header className={styles.workspaceHeader}>
        <div>
          <p className={styles.eyebrow}>发布运营</p>
          <h1>频道账号</h1>
          <p>集中管理 YouTube 授权和每个频道的默认发布策略。</p>
        </div>
        <PublishingWorkspaceTabs active="channels" />
      </header>

      <div className={styles.toolbar}>
        <div>
          <strong>已连接频道</strong>
          <span>{connections.length} 个账号</span>
        </div>
        <button type="button" className={styles.primaryButton} onClick={() => void startAuthorization()} disabled={authorizing}>
          {authorizing ? "正在跳转..." : "授权新的 YouTube 频道"}
        </button>
      </div>

      {message ? <p className={styles.success} role="status">{message}</p> : null}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {loading ? <p className={styles.empty}>正在加载频道账号...</p> : null}
      {!loading && connections.length === 0 ? (
        <div className={styles.empty}>
          <strong>尚未授权 YouTube 频道</strong>
          <p>授权后可在剪辑发布时直接选择符合发布条件的账号。</p>
        </div>
      ) : null}

      <div className={styles.accountList}>
        {connections.map((connection) => {
          const draft = drafts[connection.id];
          const currentBusy = busy[connection.id];
          if (!draft) return null;
          return (
            <article className={styles.account} key={connection.id}>
              <div className={styles.identity}>
                <div className={styles.identityMain}>
                  <span className={styles.avatar} aria-hidden="true">YT</span>
                  <div>
                    <h2>{connection.channelTitle}</h2>
                    <p>{connection.channelId}</p>
                  </div>
                </div>
                <span className={connection.status === "active" ? styles.statusActive : styles.statusWarning}>
                  {STATUS_LABELS[connection.status]}
                </span>
              </div>

              <div className={styles.policy}>
                <label>
                  默认可见性
                  <select
                    aria-label={`${connection.channelTitle} 默认可见性`}
                    value={draft.defaultPrivacyStatus}
                    onChange={(event) => setDrafts((current) => ({
                      ...current,
                      [connection.id]: { ...draft, defaultPrivacyStatus: event.target.value as PrivacyStatus },
                    }))}
                  >
                    <option value="private">私密</option>
                    <option value="unlisted">不公开列出</option>
                    <option value="public">公开</option>
                  </select>
                </label>
                <fieldset>
                  <legend>默认发布时间</legend>
                  <label>
                    <input
                      type="radio"
                      name={`schedule-${connection.id}`}
                      aria-label={`${connection.channelTitle} 默认立即发布`}
                      checked={draft.defaultScheduleMode === "immediate"}
                      onChange={() => setDrafts((current) => ({
                        ...current,
                        [connection.id]: { ...draft, defaultScheduleMode: "immediate" },
                      }))}
                    />
                    立即发布
                  </label>
                  <label>
                    <input
                      type="radio"
                      name={`schedule-${connection.id}`}
                      aria-label={`${connection.channelTitle} 默认预约发布`}
                      checked={draft.defaultScheduleMode === "future"}
                      onChange={() => setDrafts((current) => ({
                        ...current,
                        [connection.id]: { ...draft, defaultScheduleMode: "future" },
                      }))}
                    />
                    预约发布
                  </label>
                </fieldset>
              </div>

              <div className={styles.accountFooter}>
                <span>最近校验：{formatValidationTime(connection.lastValidatedAt)}</span>
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    aria-label={`刷新 ${connection.channelTitle} 授权状态`}
                    disabled={Boolean(currentBusy)}
                    onClick={() => void runConnectionAction(connection, "refresh")}
                  >
                    {currentBusy === "refresh" ? "刷新中..." : "刷新"}
                  </button>
                  {connection.status !== "active" ? (
                    <button type="button" className={styles.secondaryButton} onClick={() => void startAuthorization()} disabled={authorizing}>
                      重新授权
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={styles.dangerButton}
                    aria-label={`删除 ${connection.channelTitle} 授权`}
                    disabled={Boolean(currentBusy)}
                    onClick={() => void runConnectionAction(connection, "delete")}
                  >
                    {currentBusy === "delete" ? "删除中..." : "删除授权"}
                  </button>
                  <button
                    type="button"
                    className={styles.primaryButton}
                    aria-label={`保存 ${connection.channelTitle} 默认策略`}
                    disabled={Boolean(currentBusy) || connection.status !== "active"}
                    onClick={() => void runConnectionAction(connection, "save")}
                  >
                    {currentBusy === "save" ? "保存中..." : "保存策略"}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
