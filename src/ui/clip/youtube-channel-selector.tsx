"use client";

import React, { useEffect, useRef, useState } from "react";

import styles from "./youtube-channel-selector.module.css";

export type YouTubeChannelConnectionStatus =
  | "active"
  | "needs_reauth"
  | "revoked"
  | "error";

export type YouTubeChannelConnection = {
  id: string;
  channelId: string;
  channelTitle: string;
  scopes: string[];
  status: YouTubeChannelConnectionStatus;
  hasRefreshToken: boolean;
  lastValidatedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type Props = {
  selectedConnectionId: string | null;
  onSelectionChange: (connection: YouTubeChannelConnection | null) => void;
  navigate?: (url: string) => void;
};

type LoadOptions = {
  autoSelectSingleActive: boolean;
  phase?: "initial" | "refresh";
};

const LOAD_ERROR_MESSAGE = "暂时无法加载 YouTube 频道列表，请稍后刷新重试。";
const AUTHORIZE_ERROR_MESSAGE = "暂时无法开始 YouTube 授权，请稍后重试。";
const REMOVE_ERROR_MESSAGE = "暂时无法删除该 YouTube 频道授权，请稍后重试。";

function defaultNavigate(url: string) {
  window.location.assign(url);
}

function statusLabel(status: YouTubeChannelConnectionStatus) {
  if (status === "active") return "已授权，可直接发布";
  if (status === "needs_reauth") return "授权失效，需要重新连接";
  if (status === "revoked") return "授权已移除";
  return "连接异常，请重新授权";
}

function scopeSummary(scopes: string[]) {
  if (scopes.length === 0) return "未返回权限范围";
  return `${scopes.length} 项 YouTube 权限`;
}

function formatTime(value: string | null) {
  if (!value) return "尚未校验";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.valueOf())) return "时间未知";
  return parsed.toLocaleString("zh-CN", {
    hour12: false,
  });
}

function normalizeConnection(raw: unknown): YouTubeChannelConnection | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const status = value.status;
  if (
    typeof value.id !== "string"
    || typeof value.channelId !== "string"
    || typeof value.channelTitle !== "string"
    || !Array.isArray(value.scopes)
    || (status !== "active" && status !== "needs_reauth" && status !== "revoked" && status !== "error")
    || typeof value.hasRefreshToken !== "boolean"
    || typeof value.createdAt !== "string"
    || typeof value.updatedAt !== "string"
  ) {
    return null;
  }
  return {
    id: value.id,
    channelId: value.channelId,
    channelTitle: value.channelTitle,
    scopes: value.scopes.filter((item): item is string => typeof item === "string"),
    status,
    hasRefreshToken: value.hasRefreshToken,
    lastValidatedAt: typeof value.lastValidatedAt === "string" ? value.lastValidatedAt : null,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

function normalizeConnections(payload: unknown) {
  if (!payload || typeof payload !== "object") return [];
  const rawConnections = (payload as { connections?: unknown }).connections;
  if (!Array.isArray(rawConnections)) return [];
  return rawConnections.map(normalizeConnection).filter((item): item is YouTubeChannelConnection => item !== null);
}

function resolveSelection(
  connections: YouTubeChannelConnection[],
  selectedConnectionId: string | null,
  autoSelectSingleActive: boolean,
) {
  const activeConnections = connections.filter((item) => item.status === "active");
  const selected = activeConnections.find((item) => item.id === selectedConnectionId) ?? null;
  if (selected) return selected;
  if (autoSelectSingleActive && activeConnections.length === 1) {
    return activeConnections[0] ?? null;
  }
  return null;
}

function shouldNotifySelectionChange(
  selectedConnectionId: string | null,
  nextSelection: YouTubeChannelConnection | null,
) {
  return (nextSelection?.id ?? null) !== selectedConnectionId;
}

function badgeClassName(status: YouTubeChannelConnectionStatus) {
  if (status === "active") return styles.badgeActive;
  if (status === "needs_reauth") return styles.badgeNeedsReauth;
  if (status === "revoked") return styles.badgeRevoked;
  return styles.badgeError;
}

export function YoutubeChannelSelector(props: Props) {
  const navigate = props.navigate ?? defaultNavigate;
  const [connections, setConnections] = useState<YouTubeChannelConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [authorizeBusy, setAuthorizeBusy] = useState(false);
  const [removingConnectionIds, setRemovingConnectionIds] = useState<string[]>([]);
  const loadStartedRef = useRef(false);
  const mountedRef = useRef(false);
  const loadRunSequenceRef = useRef(0);
  const authorizeBusyRef = useRef(false);
  const removingConnectionIdsRef = useRef(new Set<string>());

  function setErrorIfMounted(message: string) {
    if (mountedRef.current) {
      setError(message);
    }
  }

  function clearErrorIfMounted() {
    if (mountedRef.current) {
      setError("");
    }
  }

  function setLoadingStateIfMounted(phase: NonNullable<LoadOptions["phase"]>, value: boolean) {
    if (!mountedRef.current) return;
    if (phase === "refresh") {
      setRefreshing(value);
    } else {
      setLoading(value);
    }
  }

  function setRemovingStateIfMounted(nextIds: Set<string>) {
    if (mountedRef.current) {
      setRemovingConnectionIds(Array.from(nextIds));
    }
  }

  async function loadConnections(options: LoadOptions = { autoSelectSingleActive: true }) {
    const phase = options.phase ?? (loadStartedRef.current ? "refresh" : "initial");
    const runSequence = ++loadRunSequenceRef.current;
    setLoadingStateIfMounted(phase, true);
    clearErrorIfMounted();
    try {
      const response = await fetch("/api/youtube/connections");
      const payload = await response.json().catch(() => null) as { connections?: unknown } | null;
      if (!response.ok) {
        throw new Error("youtube_connections_load_failed");
      }
      const nextConnections = normalizeConnections(payload);
      const nextSelection = resolveSelection(
        nextConnections,
        props.selectedConnectionId,
        options.autoSelectSingleActive,
      );
      if (!mountedRef.current || runSequence !== loadRunSequenceRef.current) return;
      setConnections(nextConnections);
      if (shouldNotifySelectionChange(props.selectedConnectionId, nextSelection)) {
        props.onSelectionChange(nextSelection);
      }
    } catch {
      if (!mountedRef.current || runSequence !== loadRunSequenceRef.current) return;
      setError(LOAD_ERROR_MESSAGE);
    } finally {
      if (!mountedRef.current || runSequence !== loadRunSequenceRef.current) return;
      setLoadingStateIfMounted(phase, false);
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    if (!loadStartedRef.current) {
      loadStartedRef.current = true;

      const url = new URL(window.location.href);
      if (url.searchParams.get("youtube") === "connected") {
        url.searchParams.delete("youtube");
        const nextSearch = url.searchParams.toString();
        const nextUrl = `${url.pathname}${nextSearch ? `?${nextSearch}` : ""}${url.hash}`;
        window.history.replaceState(window.history.state, "", nextUrl);
      }

      void loadConnections({ autoSelectSingleActive: true, phase: "initial" });
    }

    return () => {
      mountedRef.current = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startAuthorization() {
    if (authorizeBusyRef.current) return;
    authorizeBusyRef.current = true;
    if (mountedRef.current) {
      setAuthorizeBusy(true);
    }
    clearErrorIfMounted();
    try {
      const response = await fetch("/api/youtube/oauth/start", {
        method: "POST",
      });
      const payload = await response.json().catch(() => null) as { authorizationUrl?: string } | null;
      const authorizationUrl = payload?.authorizationUrl;
      if (!response.ok || typeof authorizationUrl !== "string") {
        throw new Error("youtube_oauth_start_failed");
      }
      if (!mountedRef.current) return;
      navigate(authorizationUrl);
    } catch {
      if (!mountedRef.current) return;
      setError(AUTHORIZE_ERROR_MESSAGE);
    } finally {
      authorizeBusyRef.current = false;
      if (mountedRef.current) {
        setAuthorizeBusy(false);
      }
    }
  }

  async function removeConnection(connectionId: string) {
    if (removingConnectionIdsRef.current.has(connectionId)) return;
    removingConnectionIdsRef.current.add(connectionId);
    setRemovingStateIfMounted(removingConnectionIdsRef.current);
    setError("");
    const removingSelected = props.selectedConnectionId === connectionId;
    if (removingSelected) {
      props.onSelectionChange(null);
    }
    try {
      const response = await fetch(`/api/youtube/connections/${encodeURIComponent(connectionId)}`, {
        method: "DELETE",
      });
      await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error("youtube_connection_delete_failed");
      }
      await loadConnections({ autoSelectSingleActive: !removingSelected, phase: "refresh" });
    } catch {
      if (mountedRef.current && removingSelected) {
        const restoredSelection = connections.find((item) => item.id === connectionId && item.status === "active") ?? null;
        props.onSelectionChange(restoredSelection);
      }
      setErrorIfMounted(REMOVE_ERROR_MESSAGE);
    } finally {
      removingConnectionIdsRef.current.delete(connectionId);
      setRemovingStateIfMounted(removingConnectionIdsRef.current);
    }
  }

  return (
    <section className={styles.shell} aria-label="YouTube 频道授权与选择">
      <div className={styles.header}>
        <div>
          <span className={styles.kicker}>YouTube 发布</span>
          <strong>频道授权与发布账号</strong>
          <p className={styles.description}>发布阶段只管理 YouTube 频道连接与选择，不会改写当前发布文案。</p>
        </div>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => void loadConnections({ autoSelectSingleActive: true, phase: "refresh" })}
          disabled={loading || refreshing}
        >
          {refreshing ? "刷新中..." : "刷新列表"}
        </button>
      </div>

      {loading ? (
        <p className={styles.status} role="status" aria-live="polite">正在加载 YouTube 频道...</p>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert" aria-live="assertive">{error}</p>
      ) : null}

      {!loading && connections.length === 0 ? (
        <div className={styles.emptyState}>
          <p>当前还没有可用的 YouTube 频道授权。</p>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={() => void startAuthorization()}
            disabled={authorizeBusy}
          >
            {authorizeBusy ? "跳转中..." : "授权 YouTube 频道"}
          </button>
        </div>
      ) : null}

      {connections.length > 0 ? (
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>选择发布频道</legend>
          <div className={styles.list}>
            {connections.map((connection) => {
              const active = connection.status === "active";
              const checked = active && props.selectedConnectionId === connection.id;
              const removeBusy = removingConnectionIds.includes(connection.id);
              return (
                <div
                  key={connection.id}
                  className={`${styles.row} ${checked ? styles.rowSelected : ""} ${active ? styles.rowInteractive : styles.rowPassive}`}
                  onClick={active ? () => props.onSelectionChange(connection) : undefined}
                >
                  <div className={styles.rowMain}>
                    {active ? (
                      <input
                        type="radio"
                        name="youtube-channel"
                        aria-label={`${connection.channelTitle} ${connection.channelId}`}
                        checked={checked}
                        onClick={(event) => {
                          event.stopPropagation();
                        }}
                        onChange={() => props.onSelectionChange(connection)}
                      />
                    ) : (
                      <span className={styles.statusDot} aria-hidden="true" />
                    )}
                    <div className={styles.identity}>
                      <strong className={styles.title}>{connection.channelTitle}</strong>
                      <span className={styles.channelId}>{connection.channelId}</span>
                    </div>
                  </div>
                  <div className={styles.meta}>
                    <span className={`${styles.badge} ${badgeClassName(connection.status)}`}>{statusLabel(connection.status)}</span>
                    <span>{scopeSummary(connection.scopes)}</span>
                    <span>最近校验：{formatTime(connection.lastValidatedAt)}</span>
                  </div>
                  <div className={styles.actions}>
                    {active ? null : (
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={(event) => {
                          event.stopPropagation();
                          void startAuthorization();
                        }}
                        disabled={authorizeBusy || removeBusy}
                        aria-label={`重新授权 ${connection.channelTitle}`}
                      >
                        {authorizeBusy ? "跳转中..." : "重新授权"}
                      </button>
                    )}
                    <button
                      type="button"
                      className={styles.ghostButton}
                      onClick={(event) => {
                        event.stopPropagation();
                        void removeConnection(connection.id);
                      }}
                      disabled={removeBusy}
                      aria-label={`删除授权 ${connection.channelTitle}`}
                    >
                      {removeBusy ? "删除中..." : "删除授权"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </fieldset>
      ) : null}
    </section>
  );
}
