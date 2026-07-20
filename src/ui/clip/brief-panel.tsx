"use client";

import React, { useEffect, useState } from "react";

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
  onStatusChange?: (brief: BriefPanelValue | null) => void;
};

export function BriefPanel({ jobId, portrait, objective, targetPlatform, onStatusChange }: Props) {
  const [brief, setBrief] = useState<BriefPanelValue | null>(null);
  const [audience, setAudience] = useState("");
  const [outputCount, setOutputCount] = useState<1 | 2 | 3>(1);
  const [minSeconds, setMinSeconds] = useState(15);
  const [maxSeconds, setMaxSeconds] = useState(45);
  const [focusPoints, setFocusPoints] = useState("");
  const [tone, setTone] = useState("");
  const [cta, setCta] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function apply(next: BriefPanelValue | null) {
    setBrief(next);
    setAudience(next?.audience ?? "");
    setOutputCount(next?.outputCount ?? 1);
    setMinSeconds(Math.round((next?.durationRangeMs.min ?? 15_000) / 1000));
    setMaxSeconds(Math.round((next?.durationRangeMs.max ?? 45_000) / 1000));
    setFocusPoints(next?.focusPoints.join("、") ?? "");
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
    void fetch(`/api/video/briefs?jobId=${encodeURIComponent(jobId)}`)
      .then(async (response) => response.ok ? response.json() : Promise.reject(new Error("运营策略加载失败")))
      .then((body: { briefs?: BriefPanelValue[] }) => {
        if (!cancelled) apply(body.briefs?.find((item) => item.videoPortraitId === portrait.id) ?? null);
      })
      .catch((reason) => { if (!cancelled) setError(reason instanceof Error ? reason.message : "运营策略加载失败"); });
    return () => { cancelled = true; };
  }, [jobId, portrait?.id, portrait?.status, onStatusChange]);

  async function createSuggestion() {
    if (!jobId || !portrait) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/video/briefs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId, videoPortraitId: portrait.id, objective, targetPlatforms: [targetPlatform] }),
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
    if (!brief) return;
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
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "运营策略更新失败");
    } finally {
      setBusy(false);
    }
  }

  function change(update: () => void) {
    update();
    setDirty(true);
  }

  const editable = brief?.status === "needs_confirmation";
  return (
    <section style={s.root} aria-label="运营策略">
      <div style={s.heading}>
        <strong>运营策略</strong>
        <span>{brief ? brief.status === "confirmed" ? `已确认 v${brief.version}` : brief.status === "stale" ? "已失效" : "待确认" : "未生成"}</span>
      </div>
      {!brief ? (
        <button type="button" style={s.primary} disabled={busy || !jobId || portrait?.status !== "confirmed"} onClick={() => void createSuggestion()}>
          {busy ? "生成中..." : "生成策略建议"}
        </button>
      ) : (
        <>
          {brief.status === "stale" ? <p style={s.error}>画像已变化：{brief.staleReason ?? "请重新生成策略"}</p> : null}
          <label style={s.field}>目标受众
            <input aria-label="目标受众" style={s.control} disabled={!editable} value={audience} onChange={(event) => change(() => setAudience(event.target.value))} />
          </label>
          <div style={s.grid}>
            <label style={s.field}>输出数量
              <select aria-label="输出数量" style={s.control} disabled={!editable} value={outputCount} onChange={(event) => change(() => setOutputCount(Number(event.target.value) as 1 | 2 | 3))}>
                <option value={1}>1 个</option><option value={2}>2 个</option><option value={3}>3 个</option>
              </select>
            </label>
            <label style={s.field}>重复上限
              <input aria-label="重复上限" style={s.control} disabled value={`${Math.round(brief.maxCrossOutputOverlap * 100)}%`} />
            </label>
          </div>
          <div style={s.grid}>
            <label style={s.field}>最短秒数
              <input aria-label="最短秒数" type="number" min={1} style={s.control} disabled={!editable} value={minSeconds} onChange={(event) => change(() => setMinSeconds(Number(event.target.value)))} />
            </label>
            <label style={s.field}>最长秒数
              <input aria-label="最长秒数" type="number" min={1} style={s.control} disabled={!editable} value={maxSeconds} onChange={(event) => change(() => setMaxSeconds(Number(event.target.value)))} />
            </label>
          </div>
          <label style={s.field}>剪辑关注点
            <input aria-label="剪辑关注点" style={s.control} disabled={!editable} value={focusPoints} onChange={(event) => change(() => setFocusPoints(event.target.value))} />
          </label>
          <label style={s.field}>表达语气
            <input aria-label="表达语气" style={s.control} disabled={!editable} value={tone} onChange={(event) => change(() => setTone(event.target.value))} />
          </label>
          <label style={s.field}>行动引导
            <input aria-label="行动引导" style={s.control} disabled={!editable} value={cta} onChange={(event) => change(() => setCta(event.target.value))} />
          </label>
          {editable ? (
            <div style={s.actions}>
              <button type="button" style={s.secondary} disabled={busy || !dirty || !audience.trim() || minSeconds > maxSeconds} onClick={() => void patch({
                audience: audience.trim(), outputCount, durationRangeMs: { min: minSeconds * 1000, max: maxSeconds * 1000 },
                focusPoints: focusPoints.split(/[，,、]+/).map((item) => item.trim()).filter(Boolean), tone: tone.trim(), cta: cta.trim(),
              })}>保存策略</button>
              <button type="button" style={s.primary} disabled={busy || dirty} onClick={() => void patch({ action: "confirm" })}>确认运营策略</button>
            </div>
          ) : null}
        </>
      )}
      {error ? <p style={s.error}>{error}</p> : null}
    </section>
  );
}

const s: Record<string, React.CSSProperties> = {
  root: { display: "flex", flexDirection: "column", gap: 8, padding: 12, borderTop: "1px solid rgba(255,255,255,0.08)" },
  heading: { display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, color: "rgba(255,255,255,0.72)" },
  field: { display: "grid", gap: 4, fontSize: 11, color: "rgba(255,255,255,0.48)" },
  grid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 },
  control: { width: "100%", minWidth: 0, height: 30, borderRadius: 4, border: "1px solid rgba(255,255,255,0.12)", background: "#201814", color: "inherit", padding: "0 8px", fontSize: 12 },
  actions: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 },
  primary: { minHeight: 30, border: 0, borderRadius: 4, background: "#bf5a36", color: "white", fontWeight: 600, fontSize: 11, cursor: "pointer" },
  secondary: { minHeight: 30, border: "1px solid rgba(255,255,255,0.12)", borderRadius: 4, background: "rgba(255,255,255,0.06)", color: "inherit", fontSize: 11, cursor: "pointer" },
  error: { margin: 0, fontSize: 11, color: "#ef8e82" },
};
