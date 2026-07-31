"use client";

import React, { useEffect, useState } from "react";

import type {
  StrategyInsight,
  StrategyInsightStatus,
  StrategyInsightVariable,
} from "../../video/publishing/types";
import { PublishingWorkspaceTabs } from "./publishing-workspace-tabs";
import styles from "./publishing-workspace.module.css";

const STATUS_LABELS: Record<StrategyInsightStatus, string> = {
  proposed: "待审核",
  accepted: "已接受",
  rejected: "已拒绝",
  superseded: "已替代",
};

const VARIABLE_LABELS: Record<StrategyInsightVariable, string> = {
  duration: "视频时长",
  clip_structure: "片段结构",
  narration: "口播结构",
  cta: "行动引导",
  title_angle: "标题角度",
  description: "发布描述",
  tags: "发布标签",
  publish_time: "发布时间",
  format: "视频形态",
};

function statusClass(status: StrategyInsightStatus) {
  if (status === "accepted") return styles.statusGood;
  if (status === "rejected" || status === "superseded") {
    return styles.statusBad;
  }
  return styles.statusPending;
}

function buildQuery(filters: {
  status: string;
  entityName: string;
  objective: string;
}) {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.entityName.trim()) params.set("entityName", filters.entityName.trim());
  if (filters.objective.trim()) params.set("objective", filters.objective.trim());
  return params.toString();
}

export function StrategyInsightList() {
  const [insights, setInsights] = useState<StrategyInsight[]>([]);
  const [filters, setFilters] = useState({
    status: "proposed",
    entityName: "",
    objective: "",
  });
  const [appliedFilters, setAppliedFilters] = useState(filters);
  const [busyIds, setBusyIds] = useState<string[]>([]);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(
          `/api/video/strategy-insights?${buildQuery(appliedFilters)}`,
          { signal: controller.signal },
        );
        const payload = (await response.json()) as {
          insights?: StrategyInsight[];
        };
        if (!response.ok) throw new Error("load_failed");
        setInsights(Array.isArray(payload.insights) ? payload.insights : []);
      } catch (loadError) {
        if ((loadError as Error).name !== "AbortError") {
          setError("暂时无法加载策略洞察，请稍后重试。");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [appliedFilters, reloadVersion]);

  async function transition(
    insight: StrategyInsight,
    target: "accept" | "reject",
  ) {
    if (busyIds.includes(insight.id)) return;
    setBusyIds((current) => [...current, insight.id]);
    setError("");
    try {
      const response = await fetch(
        `/api/video/strategy-insights/${encodeURIComponent(insight.id)}/${target}`,
        { method: "POST" },
      );
      const payload = (await response.json()) as { insight?: StrategyInsight };
      if (response.status === 409) {
        setReloadVersion((current) => current + 1);
        return;
      }
      if (!response.ok || !payload.insight) throw new Error("transition_failed");
      setInsights((current) =>
        current.map((item) =>
          item.id === insight.id ? payload.insight! : item,
        ),
      );
    } catch {
      setError("审核结果保存失败，请刷新后重试。");
    } finally {
      setBusyIds((current) => current.filter((id) => id !== insight.id));
    }
  }

  return (
    <section className={styles.workspace}>
      <header className={styles.workspaceHeader}>
        <div>
          <p className={styles.eyebrow}>发布运营</p>
          <h1>策略洞察</h1>
          <p>审核由真实发布数据形成的建议，决定是否用于后续新视频。</p>
        </div>
        <PublishingWorkspaceTabs active="insights" />
      </header>

      <form
        className={styles.filterBar}
        onSubmit={(event) => {
          event.preventDefault();
          setAppliedFilters(filters);
        }}
      >
        <label>
          状态
          <select
            value={filters.status}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                status: event.target.value,
              }))
            }
          >
            <option value="">全部</option>
            <option value="proposed">待审核</option>
            <option value="accepted">已接受</option>
            <option value="rejected">已拒绝</option>
            <option value="superseded">已替代</option>
          </select>
        </label>
        <label>
          内容对象
          <input
            value={filters.entityName}
            placeholder="游戏、产品或系列"
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                entityName: event.target.value,
              }))
            }
          />
        </label>
        <label>
          运营目标
          <input
            value={filters.objective}
            placeholder="例如 growth"
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                objective: event.target.value,
              }))
            }
          />
        </label>
        <button type="submit" className={styles.secondaryButton}>
          筛选
        </button>
      </form>

      <p className={styles.futureNotice}>
        接受后只会用于匹配的未来新视频，不会修改或重发旧视频。
      </p>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {loading ? <p className={styles.emptyDetail}>正在加载策略洞察...</p> : null}
      {!loading && insights.length === 0 ? (
        <p className={styles.emptyDetail}>当前筛选范围内没有策略洞察。</p>
      ) : null}

      <div className={styles.insightList}>
        {insights.map((insight) => (
          <article className={styles.insight} key={insight.id}>
            <header className={styles.insightHeader}>
              <div>
                <span className={statusClass(insight.status)}>
                  {STATUS_LABELS[insight.status]}
                </span>
                <h2>{insight.finding}</h2>
              </div>
              <div className={styles.confidence}>
                <strong>{Math.round(insight.confidence * 100)}%</strong>
                <span>置信度</span>
              </div>
            </header>

            <dl className={styles.scopeGrid} aria-label="适用范围">
              <div>
                <dt>平台</dt>
                <dd>YouTube</dd>
              </div>
              <div>
                <dt>运营目标</dt>
                <dd>{insight.scope.objective}</dd>
              </div>
              <div>
                <dt>内容类型</dt>
                <dd>{insight.scope.contentType}</dd>
              </div>
              <div>
                <dt>内容对象</dt>
                <dd>{insight.scope.entityName ?? "频道通用"}</dd>
              </div>
              <div>
                <dt>目标受众</dt>
                <dd>{insight.scope.audience ?? "未指定"}</dd>
              </div>
              <div>
                <dt>视频形态</dt>
                <dd>{insight.scope.format}</dd>
              </div>
            </dl>

            <section className={styles.recommendation}>
              <p className={styles.contextLabel}>下一条新视频建议</p>
              <p>{insight.recommendation}</p>
            </section>

            <div className={styles.variableList}>
              {insight.variablesToChange.slice(0, 2).map((change) => (
                <div className={styles.variable} key={change.variable}>
                  <strong>{VARIABLE_LABELS[change.variable]}</strong>
                  <p>{change.currentObservation}</p>
                  <span>{change.nextVideoChange}</span>
                </div>
              ))}
            </div>

            <div className={styles.evidenceGrid}>
              <div>
                <p className={styles.contextLabel}>证据发布</p>
                <div className={styles.evidenceIds}>
                  {insight.supportingPublicationIds.map((id) => (
                    <code key={id}>{id}</code>
                  ))}
                </div>
              </div>
              <div>
                <p className={styles.contextLabel}>置信度说明</p>
                <p>{insight.confidenceExplanation}</p>
              </div>
            </div>

            {insight.limitations.length > 0 ? (
              <ul className={styles.limitations}>
                {insight.limitations.map((limitation) => (
                  <li key={limitation}>{limitation}</li>
                ))}
              </ul>
            ) : null}

            {insight.status === "proposed" ? (
              <footer className={styles.insightActions}>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  aria-label={`拒绝洞察 ${insight.id}`}
                  disabled={busyIds.includes(insight.id)}
                  onClick={() => void transition(insight, "reject")}
                >
                  拒绝
                </button>
                <button
                  type="button"
                  className={styles.primaryButton}
                  aria-label={`接受洞察 ${insight.id}`}
                  disabled={busyIds.includes(insight.id)}
                  onClick={() => void transition(insight, "accept")}
                >
                  接受并用于未来视频
                </button>
              </footer>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}
