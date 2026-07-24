"use client";

import React, { useEffect, useState } from "react";

import {
  creativeFocusLabel,
  OBJECTIVE_LABELS,
  objectiveLabel,
  platformLabel,
} from "../../video/brief/presentation";
import { SlicePreviewList, type SlicePreviewItem } from "./slice-preview-list";

export type BriefPanelValue = {
  id: string;
  version: number;
  videoPortraitId: string;
  videoPortraitVersion: number;
  status: "needs_confirmation" | "confirmed" | "stale";
  audience: string;
  objective: string;
  targetPlatforms: string[];
  outputCount: 1 | 2 | 3;
  durationRangeMs: { min: number; max: number };
  focusPoints: string[];
  maxCrossOutputOverlap: number;
  tone: string;
  cta: string;
  strategySource: "system_suggested" | "user_provided";
  staleReason?: string;
};

type Props = {
  jobId?: string;
  portrait: { id: string; version: number; status: string } | null;
  objective: string;
  targetPlatform: string;
  selectedSliceCount?: number;
  selectedDurationMs?: number;
  slices?: SlicePreviewItem[];
  selectedSliceId?: string;
  onSelectSlice?: (slice: SlicePreviewItem) => void;
  onStatusChange?: (brief: BriefPanelValue | null) => void;
  onGeneratePlan?: (brief: BriefPanelValue) => Promise<void> | void;
};

const SOCIAL_PLATFORMS = ["douyin", "xiaohongshu", "bilibili", "youtube", "tiktok"];

function formatDuration(ms: number) {
  const seconds = Math.round(ms / 1000);
  return seconds >= 60
    ? `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`
    : `${seconds} 秒`;
}

function recommendedOutputCount(sliceCount: number, durationMs: number): 1 | 2 | 3 {
  if (sliceCount >= 7 && durationMs >= 75_000) return 3;
  if (sliceCount >= 4 && durationMs >= 30_000) return 2;
  return 1;
}

function feasibilityIssue(input: {
  selectedSliceCount?: number;
  selectedDurationMs?: number;
  outputCount: number;
  minSeconds: number;
  overlap: number;
}) {
  if (input.selectedSliceCount === undefined || input.selectedDurationMs === undefined) return null;
  const material = `当前 ${input.selectedSliceCount} 个片段约 ${formatDuration(input.selectedDurationMs)}`;
  if (input.selectedSliceCount === 0 || input.selectedDurationMs <= 0) {
    return `${material}，请先返回内容切片选择可用片段。`;
  }
  if (input.outputCount > input.selectedSliceCount) {
    return `${material}，不足以形成 ${input.outputCount} 个彼此独立的输出。`;
  }
  const minimumUniqueDurationMs = input.minSeconds * 1000
    * (1 + Math.max(0, input.outputCount - 1) * (1 - input.overlap));
  if (input.selectedDurationMs < minimumUniqueDurationMs) {
    return `${material}，无法在当前重复上限下生成 ${input.outputCount} 个至少 ${input.minSeconds} 秒的输出。`;
  }
  return null;
}

export function BriefPanel({
  jobId,
  portrait,
  objective,
  targetPlatform,
  selectedSliceCount,
  selectedDurationMs,
  slices = [],
  selectedSliceId,
  onSelectSlice,
  onStatusChange,
  onGeneratePlan,
}: Props) {
  const [brief, setBrief] = useState<BriefPanelValue | null>(null);
  const [selectedObjective, setSelectedObjective] = useState(objective);
  const [selectedPlatform, setSelectedPlatform] = useState(targetPlatform);
  const [audience, setAudience] = useState("");
  const [outputCount, setOutputCount] = useState<1 | 2 | 3>(1);
  const [minSeconds, setMinSeconds] = useState(15);
  const [maxSeconds, setMaxSeconds] = useState(45);
  const [focusPoints, setFocusPoints] = useState<string[]>([]);
  const [availableFocusPoints, setAvailableFocusPoints] = useState<string[]>([]);
  const [overlap, setOverlap] = useState(0.65);
  const [tone, setTone] = useState("");
  const [cta, setCta] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function apply(next: BriefPanelValue | null) {
    setBrief(next);
    setSelectedObjective(next?.objective ?? objective);
    setSelectedPlatform(next?.targetPlatforms[0] ?? targetPlatform);
    setAudience(next?.audience ?? "");
    setOutputCount(next?.outputCount ?? 1);
    setMinSeconds(Math.round((next?.durationRangeMs.min ?? 15_000) / 1000));
    setMaxSeconds(Math.round((next?.durationRangeMs.max ?? 45_000) / 1000));
    setFocusPoints(next?.focusPoints ?? []);
    setAvailableFocusPoints(next?.focusPoints ?? []);
    setOverlap(next?.maxCrossOutputOverlap ?? 0.65);
    setTone(next?.tone ?? "");
    setCta(next?.cta ?? "");
    setDirty(false);
    onStatusChange?.(next);
  }

  useEffect(() => {
    setError(null);
    if (!jobId || !portrait || portrait.status !== "confirmed") {
      apply(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void fetch(`/api/video/briefs?jobId=${encodeURIComponent(jobId)}`)
      .then(async (response) => response.ok ? response.json() : Promise.reject(new Error("运营策略加载失败")))
      .then((body: { briefs?: BriefPanelValue[] }) => {
        if (!cancelled) apply(body.briefs?.find((item) => item.videoPortraitId === portrait.id) ?? null);
      })
      .catch((reason) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "运营策略加载失败");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [jobId, portrait?.id, portrait?.status, onStatusChange]);

  async function createSuggestion() {
    if (!jobId || !portrait) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/video/briefs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobId,
          videoPortraitId: portrait.id,
          objective: selectedObjective,
          targetPlatforms: [selectedPlatform],
        }),
      });
      const body = await response.json() as { brief?: BriefPanelValue; message?: string; error?: string };
      if (!response.ok || !body.brief) throw new Error(body.message ?? body.error ?? "运营策略生成失败");
      apply(body.brief);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "运营策略生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function patch(body: Record<string, unknown>) {
    if (!brief) return null;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/video/briefs/${encodeURIComponent(brief.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json() as { brief?: BriefPanelValue; error?: string };
      if (!response.ok || !payload.brief) throw new Error(payload.error ?? "运营策略更新失败");
      apply(payload.brief);
      return payload.brief;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "运营策略更新失败");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function confirmAndGenerate() {
    const confirmed = await patch({ action: "confirm" });
    if (!confirmed || !onGeneratePlan) return;
    setBusy(true);
    setError(null);
    try {
      await onGeneratePlan(confirmed);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "剪辑方案生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function generatePlan() {
    if (!brief || !onGeneratePlan) return;
    setBusy(true);
    setError(null);
    try {
      await onGeneratePlan(brief);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "剪辑方案生成失败");
    } finally {
      setBusy(false);
    }
  }

  function change(update: () => void) {
    update();
    setDirty(true);
  }

  const editable = brief?.status === "needs_confirmation";
  const recommendedCount = selectedSliceCount !== undefined && selectedDurationMs !== undefined
    ? recommendedOutputCount(selectedSliceCount, selectedDurationMs)
    : null;
  const platformOptions = SOCIAL_PLATFORMS.includes(selectedPlatform)
    ? SOCIAL_PLATFORMS
    : [selectedPlatform, ...SOCIAL_PLATFORMS].filter(Boolean);
  const issue = feasibilityIssue({
    selectedSliceCount,
    selectedDurationMs,
    outputCount,
    minSeconds,
    overlap,
  });
  const valid = audience.trim().length > 0
    && minSeconds > 0
    && maxSeconds >= minSeconds
    && !issue;

  function toggleFocus(value: string) {
    if (!editable) return;
    change(() => setFocusPoints((current) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
    ));
  }

  return (
    <section className="videoops-brief-panel" aria-label="运营策略">
      <header className="videoops-brief-heading">
        <div>
          <span>画像与切片驱动</span>
          <strong>运营策略</strong>
          <p>确定这批素材要为谁、在哪个平台、以什么角度生成成片。</p>
        </div>
        <b>{brief ? brief.status === "confirmed" ? `已确认 v${brief.version}` : brief.status === "stale" ? "已失效" : "待确认" : "未生成"}</b>
      </header>

      <div className="videoops-brief-context" aria-label="策略上下文">
        <div><span>运营目标</span><strong>{objectiveLabel(selectedObjective)}</strong></div>
        <div><span>目标平台</span><strong>{platformLabel(selectedPlatform)}</strong></div>
        <div>
          <span>可用素材</span>
          <strong>{selectedSliceCount ?? 0} 段 · {formatDuration(selectedDurationMs ?? 0)}</strong>
        </div>
      </div>

      {slices.length > 0 ? (
        <section className="videoops-brief-material" aria-label="本次使用素材">
          <div className="videoops-brief-section-title">
            <div><strong>本次使用素材</strong><span>{slices.length} 段</span></div>
            <p>点击片段可从对应位置播放，策略只会使用这些已确认素材。</p>
          </div>
          <SlicePreviewList
            items={slices}
            selectedId={selectedSliceId}
            onSelect={onSelectSlice}
            className="is-compact"
          />
        </section>
      ) : null}

      {loading ? <div className="videoops-brief-loading" role="status">正在恢复运营策略...</div> : null}

      {!loading && !brief ? (
        <div className="videoops-brief-create">
          <div className="videoops-brief-grid">
            <label>运营目标
              <select aria-label="运营目标" value={selectedObjective} onChange={(event) => setSelectedObjective(event.target.value)}>
                {Object.entries(OBJECTIVE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label>目标平台
              <select aria-label="目标平台" value={selectedPlatform} onChange={(event) => setSelectedPlatform(event.target.value)}>
                {platformOptions.map((value) => <option key={value} value={value}>{platformLabel(value)}</option>)}
              </select>
            </label>
          </div>
          <button
            type="button"
            className="videoops-primary-action"
            disabled={busy || !jobId || portrait?.status !== "confirmed"}
            onClick={() => void createSuggestion()}
          >
            {busy ? "生成中..." : "根据画像生成策略"}
          </button>
        </div>
      ) : null}

      {!loading && brief ? (
        <div className="videoops-brief-body">
          {brief.status === "stale" ? <p className="videoops-brief-error">画像已变化：{brief.staleReason ?? "请重新生成策略"}</p> : null}

          <label className="videoops-brief-field">目标受众
            <textarea
              aria-label="目标受众"
              disabled={!editable}
              value={audience}
              onChange={(event) => change(() => setAudience(event.target.value))}
            />
          </label>

          <div className="videoops-brief-grid">
            <label className="videoops-brief-field">运营目标
              <select
                aria-label="运营目标"
                disabled={!editable}
                value={selectedObjective}
                onChange={(event) => change(() => setSelectedObjective(event.target.value))}
              >
                {Object.entries(OBJECTIVE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="videoops-brief-field">目标平台
              <select
                aria-label="目标平台"
                disabled={!editable}
                value={selectedPlatform}
                onChange={(event) => change(() => setSelectedPlatform(event.target.value))}
              >
                {platformOptions.map((value) => <option key={value} value={value}>{platformLabel(value)}</option>)}
              </select>
            </label>
          </div>

          <section className="videoops-brief-output" aria-label="输出结构">
            <div className="videoops-brief-section-title">
              <div><strong>输出结构</strong><span>系统建议 {recommendedCount ?? outputCount} 个</span></div>
              <p>数量越多，越需要足够的独立片段和更低的内容重复。</p>
            </div>
            <div className="videoops-brief-grid is-three">
              <label className="videoops-brief-field">输出数量
                <select aria-label="输出数量" disabled={!editable} value={outputCount} onChange={(event) => change(() => setOutputCount(Number(event.target.value) as 1 | 2 | 3))}>
                  <option value={1}>1 个</option>
                  <option value={2}>2 个</option>
                  <option value={3}>3 个</option>
                </select>
              </label>
              <label className="videoops-brief-field">最短秒数
                <input aria-label="最短秒数" type="number" min={1} disabled={!editable} value={minSeconds} onChange={(event) => change(() => setMinSeconds(Number(event.target.value)))} />
              </label>
              <label className="videoops-brief-field">最长秒数
                <input aria-label="最长秒数" type="number" min={1} disabled={!editable} value={maxSeconds} onChange={(event) => change(() => setMaxSeconds(Number(event.target.value)))} />
              </label>
            </div>
            <label className="videoops-brief-overlap">
              <span>跨成片重复上限 <b>{Math.round(overlap * 100)}%</b></span>
              <input
                aria-label="重复上限"
                type="range"
                min="0"
                max="0.9"
                step="0.05"
                disabled={!editable}
                value={overlap}
                onChange={(event) => change(() => setOverlap(Number(event.target.value)))}
              />
            </label>
          </section>

          <section className="videoops-brief-focus" aria-label="剪辑关注点">
            <div className="videoops-brief-section-title">
              <div><strong>剪辑关注点</strong><span>可多选</span></div>
              <p>这些标签会参与候选片段排序，但不会覆盖视频证据。</p>
            </div>
            <div className="videoops-brief-focus-options">
              {availableFocusPoints.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={focusPoints.includes(value)}
                  disabled={!editable}
                  onClick={() => toggleFocus(value)}
                >
                  {creativeFocusLabel(value)}
                </button>
              ))}
            </div>
          </section>

          <div className="videoops-brief-grid">
            <label className="videoops-brief-field">表达语气
              <input aria-label="表达语气" disabled={!editable} value={tone} onChange={(event) => change(() => setTone(event.target.value))} />
            </label>
            <label className="videoops-brief-field">行动引导
              <input aria-label="行动引导" disabled={!editable} value={cta} onChange={(event) => change(() => setCta(event.target.value))} />
            </label>
          </div>

          {issue ? <p className="videoops-brief-warning" role="alert">{issue}</p> : null}

          {editable ? (
            <footer className="videoops-brief-actions">
              <button
                type="button"
                disabled={busy || !dirty || !valid}
                onClick={() => void patch({
                  audience: audience.trim(),
                  objective: selectedObjective,
                  targetPlatforms: [selectedPlatform],
                  outputCount,
                  durationRangeMs: { min: minSeconds * 1000, max: maxSeconds * 1000 },
                  focusPoints,
                  maxCrossOutputOverlap: overlap,
                  tone: tone.trim(),
                  cta: cta.trim(),
                })}
              >
                保存修改
              </button>
              <button
                type="button"
                className="videoops-primary-action"
                disabled={busy || dirty || !valid}
                onClick={() => void confirmAndGenerate()}
              >
                {busy ? "生成中..." : onGeneratePlan ? "确认策略并生成剪辑方案" : "确认运营策略"}
              </button>
            </footer>
          ) : null}
          {brief.status === "confirmed" && onGeneratePlan ? (
            <footer className="videoops-brief-actions is-single">
              <button
                type="button"
                className="videoops-primary-action"
                disabled={busy || !valid}
                onClick={() => void generatePlan()}
              >
                {busy ? "生成中..." : "生成剪辑方案"}
              </button>
            </footer>
          ) : null}
        </div>
      ) : null}

      {error ? <p className="videoops-brief-error" role="alert">{error}</p> : null}
    </section>
  );
}
