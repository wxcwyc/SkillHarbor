"use client";

import React, { useEffect, useState } from "react";

type RunsDashboardStats = {
  generatedAt: string;
  latestSnapshot: {
    capturedAt?: string;
    githubDaily: number;
    githubWeekly: number;
    githubMonthly: number;
    youtubeHot: number;
  };
  recentSnapshots: Array<{
    capturedAt: string;
    githubTotal: number;
    youtubeHot: number;
  }>;
  parsedSummary: {
    total: number;
    llm: number;
    fallback: number;
    llmRate: number;
    fallbackRate: number;
  };
  cacheGrowth: {
    current24h: number;
    previous24h: number;
    delta: number;
  };
  topLanguages: Array<{ name: string; count: number }>;
  topProjectTypes: Array<{ name: string; count: number }>;
};

type RunsDashboardPayload = {
  ok: boolean;
  error?: string;
  stats: RunsDashboardStats;
};

function formatDateTime(value: string | undefined) {
  if (!value) {
    return "N/A";
  }

  const epoch = Date.parse(value);
  if (Number.isNaN(epoch)) {
    return "N/A";
  }

  return new Date(epoch).toLocaleString("zh-CN", {
    hour12: false
  });
}

export function RunsDashboardView() {
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [stats, setStats] = useState<RunsDashboardStats | null>(null);

  const refresh = async () => {
    setLoading(true);

    try {
      const response = await fetch("/api/admin/runs-dashboard");
      const payload = (await response.json()) as RunsDashboardPayload;
      if (!response.ok || !payload.ok) {
        setError(payload.error ?? "统计数据不可用");
      } else {
        setError(null);
      }
      setStats(payload.stats);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "统计请求失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const retrySnapshot = async () => {
    setRetrying(true);
    setActionMessage(null);

    try {
      const response = await fetch("/api/jobs/leaderboard-snapshot?prefetch=background", {
        method: "POST"
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(text || `retry failed with ${response.status}`);
      }

      setActionMessage("已触发快照重试任务，后台会继续解析。");
      await refresh();
    } catch (requestError) {
      setActionMessage(
        requestError instanceof Error ? `重试失败：${requestError.message}` : "重试失败"
      );
    } finally {
      setRetrying(false);
    }
  };

  const currentStats = stats;

  return (
    <div className="admin-runs-dashboard">
      <div className="admin-runs-toolbar">
        <span className="meta-chip">
          {loading ? "加载中..." : `最后刷新：${formatDateTime(currentStats?.generatedAt)}`}
        </span>
        <button type="button" className="meta-chip admin-runs-btn" onClick={() => void refresh()} disabled={loading}>
          刷新统计
        </button>
      </div>

      {error ? <p className="admin-runs-error">统计数据部分不可用：{error}</p> : null}
      {actionMessage ? <p className="admin-runs-tip">{actionMessage}</p> : null}

      <div className="admin-runs-grid">
        <div className="admin-runs-card">
          <strong>最新快照</strong>
          <p>时间：{formatDateTime(currentStats?.latestSnapshot.capturedAt)}</p>
          <p>
            GitHub 日/周/月：{currentStats?.latestSnapshot.githubDaily ?? 0}/
            {currentStats?.latestSnapshot.githubWeekly ?? 0}/
            {currentStats?.latestSnapshot.githubMonthly ?? 0}
          </p>
          <p>YouTube 热门：{currentStats?.latestSnapshot.youtubeHot ?? 0}</p>
        </div>

        <div className="admin-runs-card">
          <strong>解析成功率</strong>
          <p>总缓存：{currentStats?.parsedSummary.total ?? 0}</p>
          <p>
            LLM：{currentStats?.parsedSummary.llm ?? 0}（{currentStats?.parsedSummary.llmRate ?? 0}%）
          </p>
          <p>
            Fallback：{currentStats?.parsedSummary.fallback ?? 0}（
            {currentStats?.parsedSummary.fallbackRate ?? 0}%）
          </p>
        </div>

        <div className="admin-runs-card">
          <strong>缓存增长（24h）</strong>
          <p>当前 24h：{currentStats?.cacheGrowth.current24h ?? 0}</p>
          <p>前一周期：{currentStats?.cacheGrowth.previous24h ?? 0}</p>
          <p>
            增量：
            <span
              className={
                (currentStats?.cacheGrowth.delta ?? 0) >= 0
                  ? "admin-runs-delta positive"
                  : "admin-runs-delta negative"
              }
            >
              {currentStats?.cacheGrowth.delta ?? 0}
            </span>
          </p>
        </div>
      </div>

      <div className="admin-runs-grid">
        <div className="admin-runs-card">
          <strong>最近探索任务</strong>
          {currentStats && currentStats.recentSnapshots.length > 0 ? (
            <ul>
              {currentStats.recentSnapshots.map((entry) => (
                <li key={entry.capturedAt}>
                  {formatDateTime(entry.capturedAt)} | GitHub 合计 {entry.githubTotal} | YouTube{" "}
                  {entry.youtubeHot}
                </li>
              ))}
            </ul>
          ) : (
            <p>暂无快照历史。</p>
          )}
        </div>

        <div className="admin-runs-card">
          <strong>失败与重试</strong>
          <p>当快照或解析失败时，可在这里直接触发一轮重试。</p>
          <button
            type="button"
            className="meta-chip admin-runs-btn"
            onClick={() => void retrySnapshot()}
            disabled={retrying}
          >
            {retrying ? "重试中..." : "立即重试快照任务"}
          </button>
        </div>
      </div>

      <div className="admin-runs-grid">
        <div className="admin-runs-card">
          <strong>热门语言</strong>
          <div className="meta-row">
            {(currentStats?.topLanguages ?? []).map((entry) => (
              <span key={`lang-${entry.name}`} className="meta-chip">
                {entry.name} {entry.count}
              </span>
            ))}
          </div>
        </div>

        <div className="admin-runs-card">
          <strong>热门项目类型</strong>
          <div className="meta-row">
            {(currentStats?.topProjectTypes ?? []).map((entry) => (
              <span key={`type-${entry.name}`} className="meta-chip">
                {entry.name} {entry.count}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
