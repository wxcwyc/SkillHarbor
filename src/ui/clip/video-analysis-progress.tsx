"use client";

import React, { useEffect, useMemo, useState } from "react";
import type { VideoAnalysisBundle } from "../../video/types";

export type VideoAnalysisState = "idle" | "running" | "done" | "error";

type Props = {
  state: VideoAnalysisState;
  assetId: string;
  startedAt: number | null;
  bundle: VideoAnalysisBundle | null;
  errorMessage?: string;
  onRetry?: () => void;
};

type StepStatus = "queued" | "running" | "complete" | "degraded" | "error";

type AnalysisStep = {
  key: string;
  label: string;
  detail: string;
  status: StepStatus;
};

function stageStep(
  bundle: VideoAnalysisBundle,
  key: string,
  label: string,
  pendingDetail: string,
): AnalysisStep {
  const metrics = bundle.stageCosts?.[key];
  if (!metrics || metrics.status === "pending") {
    return { key, label, detail: pendingDetail, status: "queued" };
  }
  const provider = metrics.provider ? ` · ${metrics.provider}` : "";
  if (metrics.status === "running") {
    return { key, label, detail: `处理中${provider}`, status: "running" };
  }
  if (metrics.status === "failed") {
    return { key, label, detail: metrics.reason || "执行失败", status: "error" };
  }
  if (metrics.status === "degraded") {
    return { key, label, detail: metrics.reason || `降级完成${provider}`, status: "degraded" };
  }
  if (metrics.status === "skipped") {
    return { key, label, detail: metrics.reason || "本次无需执行", status: "complete" };
  }
  return { key, label, detail: `完成${provider}`, status: "complete" };
}

function formatElapsed(milliseconds: number) {
  return `${(Math.max(0, milliseconds) / 1000).toFixed(1)}s`;
}

function hasSignal(bundle: VideoAnalysisBundle, kinds: VideoAnalysisBundle["signals"][number]["kind"][]) {
  return bundle.signals.some((signal) => kinds.includes(signal.kind));
}

function resultSteps(bundle: VideoAnalysisBundle, running = false): AnalysisStep[] {
  const hasTranscript = Boolean(bundle.transcriptText?.trim()) || hasSignal(bundle, ["transcript", "subtitleDensity"]);
  const hasVisual = Boolean(bundle.visualSummary?.trim() || bundle.ocrText?.some((text) => text.trim()))
    || hasSignal(bundle, ["frameOcr", "metadata", "hud"]);
  const technicalCount = bundle.signals.filter((signal) => ["audioPeak", "silenceBreak", "sceneChange"].includes(signal.kind)).length;
  const partitions = bundle.analysisPartitions ?? [];
  if (partitions.length > 0) {
    const completedPartitions = partitions.filter((partition) => partition.status === "completed").length;
    const failedPartitions = partitions.filter((partition) => partition.status === "failed").length;
    const pendingPartitions = partitions.filter((partition) => partition.status === "pending" || partition.status === "running").length;
    const candidateCount = bundle.eventCandidates?.length ?? 0;
    const eventCount = bundle.localEventObservations?.length ?? 0;
    const global = bundle.globalUnderstanding;
    return [
      { key: "source", label: "源文件", detail: bundle.metadata.source ?? "来源已建档", status: "complete" },
      { key: "speech", label: "字幕 / ASR", detail: hasTranscript ? "已取得语义文本" : "未取得字幕，使用画面与资料理解", status: hasTranscript ? "complete" : "degraded" },
      { key: "partitions", label: "分区处理", detail: `${completedPartitions}/${partitions.length} 个时段完成`, status: failedPartitions > 0 ? "degraded" : pendingPartitions > 0 ? "running" : "complete" },
      { key: "events", label: "局部事件理解", detail: `${eventCount}/${candidateCount} 个候选形成可验证事件`, status: running ? "running" : eventCount > 0 && failedPartitions === 0 ? "complete" : "degraded" },
      { key: "global", label: "全局内容理解", detail: global?.theme || (running ? "等待局部事件汇总" : "尚未形成可靠主题"), status: global?.status === "completed" && failedPartitions === 0 ? "complete" : running ? "queued" : "degraded" },
      { key: "persist", label: "分析建档", detail: running ? "分区结果持续写入" : "事件与理解结果已持久化", status: running ? "running" : "complete" },
    ];
  }

  return [
    { key: "source", label: "源文件", detail: bundle.metadata.source ?? "来源已建档", status: "complete" },
    { key: "speech", label: "字幕 / ASR", detail: hasTranscript ? "已取得语义文本" : "本次未取得字幕或转录", status: hasTranscript ? "complete" : "degraded" },
    { key: "vision", label: "视觉 / OCR", detail: hasVisual ? "已取得画面语义" : "本次未取得视觉语义", status: hasVisual ? "complete" : "degraded" },
    { key: "signals", label: "技术信号", detail: `${technicalCount} 个有效定位信号`, status: technicalCount > 0 ? "complete" : "degraded" },
    { key: "classification", label: "内容分类", detail: `${bundle.classification.contentType} · ${Math.round(bundle.classification.confidence * 100)}%`, status: "complete" },
    { key: "persist", label: "分析建档", detail: "分析包已持久化", status: "complete" },
  ];
}

function buildSteps(state: VideoAnalysisState, bundle: VideoAnalysisBundle | null): AnalysisStep[] {
  if (state === "done" && bundle) return resultSteps(bundle);
  if (state === "running" && bundle?.analysisPartitions?.length) return resultSteps(bundle, true);
  if (state === "running" && bundle) {
    return [
      { key: "source", label: "源文件", detail: bundle.metadata.source ?? "来源已建档", status: "complete" },
      stageStep(bundle, "technical_probe", "媒体探测", "等待媒体信息"),
      stageStep(bundle, "transcript_acquisition", "字幕获取", "等待平台字幕"),
      stageStep(bundle, "asr", "语音转录", "等待字幕结果"),
      stageStep(bundle, "visual_llm", "画面理解", "等待视觉候选"),
      stageStep(bundle, "partitioning", "分区处理", "等待前置分析"),
    ];
  }
  if (state === "error") {
    return [
      { key: "source", label: "源文件", detail: "视频资产可用", status: "complete" },
      { key: "pipeline", label: "内容理解", detail: "分析请求执行失败", status: "error" },
      { key: "persist", label: "分析建档", detail: "未产生新分析包", status: "queued" },
    ];
  }
  return [
    { key: "source", label: "源文件", detail: "视频资产可用", status: "complete" },
    { key: "pipeline", label: "多模态理解", detail: state === "running" ? "字幕、音频、画面链路执行中" : "等待开始", status: state === "running" ? "running" : "queued" },
    { key: "classification", label: "内容分类", detail: "等待分析结果", status: "queued" },
    { key: "persist", label: "分析建档", detail: "等待分析结果", status: "queued" },
  ];
}

function buildLogs(state: VideoAnalysisState, assetId: string, bundle: VideoAnalysisBundle | null, errorMessage?: string) {
  const logs = [`TASK  资产 ${assetId} 已进入内容理解队列`];
  if (state === "idle") return logs;
  logs.push("SOURCE  视频资产校验通过");
  logs.push("ANALYZE  分析请求已提交");
  if (state === "running" && !bundle) {
    logs.push("WAIT  等待分析服务返回实际结果");
    return logs;
  }
  if (state === "error") {
    logs.push(`ERROR  ${errorMessage || "分析请求失败"}`);
    return logs;
  }
  if (!bundle) return logs;

  const stageLogDefinitions = [
    ["technical_probe", "PROBE", "媒体信息与编码探测"],
    ["transcript_acquisition", "TRANSCRIPT", "平台字幕获取"],
    ["asr", "ASR", "语音缺口转录"],
    ["audio_scene_analysis", "SIGNAL", "音频与镜头定位"],
    ["visual_llm", "VISION", "候选画面理解"],
  ] as const;
  for (const [key, tag, label] of stageLogDefinitions) {
    const metrics = bundle.stageCosts?.[key];
    if (!metrics || metrics.status === "pending" || metrics.status === "skipped") continue;
    const provider = metrics.provider ? ` · ${metrics.provider}` : "";
    const status = metrics.status === "running" ? "处理中" : metrics.status === "completed" ? "完成" : metrics.status === "degraded" ? "降级" : "失败";
    logs.push(`${tag}  ${label}${status}${provider}`);
  }

  const partitions = bundle.analysisPartitions ?? [];
  if (partitions.length > 0) {
    const completedPartitions = partitions.filter((partition) => partition.status === "completed").length;
    const failedPartitions = partitions.filter((partition) => partition.status === "failed").length;
    const candidateCount = bundle.eventCandidates?.length ?? 0;
    const eventCount = bundle.localEventObservations?.length ?? 0;
    logs.push(`PARTITION  已完成 ${completedPartitions}/${partitions.length} 个视频时段`);
    logs.push(`EVENT  识别 ${eventCount}/${candidateCount} 个候选事件，保留可验证结果`);
    if (bundle.globalUnderstanding) logs.push(`GLOBAL  形成视频主题“${bundle.globalUnderstanding.theme}”`);
    if (failedPartitions > 0) logs.push(`DEGRADED  ${failedPartitions} 个分区分析失败，需要重试缺失时段`);
    logs.push(state === "running"
      ? "STORE  当前分区结果已写入，继续处理剩余时段"
      : "STORE  事件理解已建档，可用于视频画像和后续切片");
    return logs;
  }

  if (state === "running") {
    logs.push("STORE  当前阶段结果已写入，等待后续分析");
    return logs;
  }

  const hasTranscript = Boolean(bundle.transcriptText?.trim()) || hasSignal(bundle, ["transcript", "subtitleDensity"]);
  const hasVisual = Boolean(bundle.visualSummary?.trim() || bundle.ocrText?.some((text) => text.trim()))
    || hasSignal(bundle, ["frameOcr", "metadata", "hud"]);
  const technicalSignals = bundle.signals.filter((signal) => ["audioPeak", "silenceBreak", "sceneChange"].includes(signal.kind));
  logs.push(hasTranscript ? "SPEECH  字幕 / ASR 可用" : "DEGRADED  未检测到字幕或 ASR");
  logs.push(hasVisual ? "VISION  OCR / 视觉摘要可用" : "DEGRADED  未检测到 OCR 或视觉摘要");
  logs.push(`SIGNAL  提取 ${technicalSignals.length} 个音频 / 场景定位信号`);
  logs.push(`CLASSIFY  分类 ${bundle.classification.contentType}，置信度 ${Math.round(bundle.classification.confidence * 100)}%`);
  logs.push("STORE  分析结果已建档，可供画像阶段复用");
  return logs;
}

export function VideoAnalysisProgress({ state, assetId, startedAt, bundle, errorMessage, onRetry }: Props) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());
    if (state !== "running") return;
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, [state]);

  const steps = useMemo(() => buildSteps(state, bundle), [state, bundle]);
  const logs = useMemo(() => buildLogs(state, assetId, bundle, errorMessage), [state, assetId, bundle, errorMessage]);
  const resolved = steps.filter((step) => step.status === "complete" || step.status === "degraded").length;
  const failedPartitions = bundle?.analysisPartitions?.filter((partition) => partition.status === "failed") ?? [];
  const signalCounts = bundle?.signals.reduce<Record<string, number>>((counts, signal) => {
    counts[signal.kind] = (counts[signal.kind] ?? 0) + 1;
    return counts;
  }, {}) ?? {};
  const title = state === "done" ? "内容理解完成" : state === "error" ? "分析执行失败" : state === "running" ? "分析任务执行中" : "等待开始分析";

  return (
    <div className={`videoops-analysis-console is-${state}`} role="status" aria-label="视频分析进度">
      <div className="videoops-analysis-summary">
        <div>
          <span className="videoops-analysis-kicker">ANALYSIS PIPELINE</span>
          <strong>{title}</strong>
        </div>
        <div className="videoops-analysis-runtime">
          <span>{state === "running" ? "LIVE" : state.toUpperCase()}</span>
          <b>{startedAt ? formatElapsed(now - startedAt) : "0.0s"}</b>
        </div>
      </div>

      <div className="videoops-analysis-track" aria-label={`已结算 ${resolved}/${steps.length} 项`}>
        {steps.map((step) => <span key={step.key} className={`is-${step.status}`} />)}
      </div>

      <div className="videoops-analysis-steps">
        {steps.map((step) => (
          <div className={`videoops-analysis-step is-${step.status}`} key={step.key}>
            <i aria-hidden="true" />
            <div><strong>{step.label}</strong><span>{step.detail}</span></div>
            <small>{step.status === "complete" ? "完成" : step.status === "degraded" ? "降级" : step.status === "running" ? "执行中" : step.status === "error" ? "失败" : "等待"}</small>
          </div>
        ))}
      </div>

      {failedPartitions.length > 0 ? (
        <div className="videoops-analysis-retry" role="alert">
          <span>{failedPartitions.length} 个分区分析失败，相关时段不会进入画像和切片。</span>
          {onRetry ? <button type="button" onClick={onRetry}>重试缺失时段</button> : null}
        </div>
      ) : null}

      <div className="videoops-analysis-log" role="log" aria-label="分析活动日志" aria-live="polite">
        <div className="videoops-analysis-logbar"><span /> ACTIVITY LOG <b>{logs.length} EVENTS</b></div>
        <ol>
          {logs.map((line, index) => {
            const marker = state === "running" && index === logs.length - 1
              ? "LIVE"
              : (state === "done" && index >= 3) || (state === "error" && index >= 3)
                ? "RESULT"
                : "0.0s";
            return <li key={line}><time>[{marker}]</time><span>{line}</span></li>;
          })}
        </ol>
      </div>
      {bundle && Object.keys(signalCounts).length > 0 ? (
        <details className="videoops-analysis-diagnostics">
          <summary>技术诊断</summary>
          <ul>
            {Object.entries(signalCounts).map(([kind, count]) => <li key={kind}><code>{kind}</code><span>{count}</span></li>)}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
