"use client";

import Link from "next/link";
import React, { useEffect, useRef, useState } from "react";

import styles from "./youtube-channel-selector.module.css";

export type YouTubeChannelConnectionStatus = "active" | "needs_reauth" | "revoked" | "error";
export type YouTubeConnectionDefaultPrivacyStatus = "private" | "unlisted" | "public";
export type YouTubeConnectionDefaultScheduleMode = "immediate" | "future";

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
  defaultPrivacyStatus: YouTubeConnectionDefaultPrivacyStatus;
  defaultScheduleMode: YouTubeConnectionDefaultScheduleMode;
};

type Props = {
  selectedConnectionId: string | null;
  onSelectionChange: (connection: YouTubeChannelConnection | null) => void;
  fetchFn?: typeof fetch;
};

const UPLOAD_SCOPE = "https://www.googleapis.com/auth/youtube.upload";
const LOAD_ERROR_MESSAGE = "暂时无法加载 YouTube 频道列表，请稍后重试。";

function normalizeConnection(raw: unknown): YouTubeChannelConnection | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const status = value.status;
  const privacy = value.defaultPrivacyStatus ?? "private";
  const schedule = value.defaultScheduleMode ?? "immediate";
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
    status: status as YouTubeChannelConnectionStatus,
    hasRefreshToken: value.hasRefreshToken,
    lastValidatedAt: typeof value.lastValidatedAt === "string" ? value.lastValidatedAt : null,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    defaultPrivacyStatus: privacy as YouTubeConnectionDefaultPrivacyStatus,
    defaultScheduleMode: schedule as YouTubeConnectionDefaultScheduleMode,
  };
}

function normalizeConnections(payload: unknown) {
  if (!payload || typeof payload !== "object") return [];
  const values = (payload as { connections?: unknown }).connections;
  if (!Array.isArray(values)) return [];
  return values
    .map(normalizeConnection)
    .filter((item): item is YouTubeChannelConnection => item !== null)
    .filter((item) => item.status === "active" && item.hasRefreshToken && item.scopes.includes(UPLOAD_SCOPE));
}

export function YoutubeChannelSelector({
  selectedConnectionId,
  onSelectionChange,
  fetchFn = fetch,
}: Props) {
  const [connections, setConnections] = useState<YouTubeChannelConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const selectedConnectionIdRef = useRef(selectedConnectionId);
  const onSelectionChangeRef = useRef(onSelectionChange);

  selectedConnectionIdRef.current = selectedConnectionId;
  onSelectionChangeRef.current = onSelectionChange;

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetchFn("/api/youtube/connections", { cache: "no-store" });
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error("load_failed");
        const next = normalizeConnections(payload);
        if (!active) return;
        setConnections(next);
        const currentSelectionId = selectedConnectionIdRef.current;
        const selected = next.find((item) => item.id === currentSelectionId) ?? null;
        if (selected) return;
        if (next.length === 1) onSelectionChangeRef.current(next[0] ?? null);
        else if (currentSelectionId !== null) onSelectionChangeRef.current(null);
      } catch {
        if (active) setError(LOAD_ERROR_MESSAGE);
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [fetchFn]);

  return (
    <section className={styles.shell} aria-label="选择 YouTube 发布频道">
      <div className={styles.header}>
        <div>
          <span className={styles.kicker}>发布账号</span>
          <strong>选择 YouTube 频道</strong>
          <p className={styles.description}>仅显示授权有效且具备上传权限的频道。</p>
        </div>
        <Link className={styles.secondaryButton} href="/clip/publications/channels?from=editor">
          管理频道
        </Link>
      </div>

      {loading ? <p className={styles.status} role="status">正在加载可发布频道...</p> : null}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {!loading && !error && connections.length === 0 ? (
        <div className={styles.emptyState}>
          <p>当前没有符合发布条件的 YouTube 频道。</p>
          <Link className={styles.primaryButton} href="/clip/publications/channels?from=editor">
            前往发布运营授权
          </Link>
        </div>
      ) : null}

      {connections.length > 0 ? (
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>可发布频道</legend>
          <div className={styles.list}>
            {connections.map((connection) => {
              const checked = selectedConnectionId === connection.id
                || (selectedConnectionId === null && connections.length === 1);
              return (
                <label key={connection.id} className={`${styles.row} ${checked ? styles.rowSelected : ""}`}>
                  <span className={styles.rowMain}>
                    <input
                      type="radio"
                      name="youtube-channel"
                      aria-label={`${connection.channelTitle} ${connection.channelId}`}
                      checked={checked}
                      onChange={() => onSelectionChange(connection)}
                    />
                    <span className={styles.identity}>
                      <strong className={styles.title}>{connection.channelTitle}</strong>
                      <span className={styles.channelId}>{connection.channelId}</span>
                    </span>
                  </span>
                  <span className={styles.meta}>
                    <span className={`${styles.badge} ${styles.badgeActive}`}>可发布</span>
                    <span>默认：{connection.defaultScheduleMode === "future" ? "预约发布" : "立即发布"}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ) : null}
    </section>
  );
}
