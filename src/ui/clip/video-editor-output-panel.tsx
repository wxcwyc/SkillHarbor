"use client";

import React, { useEffect, useRef, useState } from "react";

import type { NarrationItem, OutputLanguage, OutputPlan, VoiceoverMode } from "../../video/output-plan/types";
import type { InspectorPanelTab } from "./video-editor-inspector";

type Props = {
  tab: InspectorPanelTab;
  plan: OutputPlan | null;
  subtitleText: string;
  subtitleStyle: "clean" | "emphasis" | "minimal";
  narrationText: string;
  bgmUrl: string;
  bgmVolume: number;
  aspectRatio: "16:9" | "9:16" | "1:1";
  subtitleMode: "burn_in" | "sidecar";
  onSubtitleTextChange: (value: string) => void;
  onSubtitleStyleChange: (value: Props["subtitleStyle"]) => void;
  onAddSubtitle: () => void;
  onUpdateSubtitle: (id: string, text: string) => void;
  onDeleteSubtitle: (id: string) => void;
  onNarrationTextChange: (value: string) => void;
  onAddNarration: () => void;
  onUpdateNarration: (id: string, text: string) => void;
  onDeleteNarration: (id: string) => void;
  onVoiceoverVolumeChange: (value: number) => void;
  onVoiceoverModeChange: (value: VoiceoverMode) => void;
  onLanguageChange: (value: OutputLanguage) => void;
  languageSwitchBusy: boolean;
  onVoiceSettingsChange: (value: NonNullable<OutputPlan["timeline"]["audio"]["voice"]>) => void;
  onRetryNarrationVoiceover: (narrationId: string) => void;
  onRetryAllVoiceovers: () => void;
  onRewriteNarration: () => void;
  narrationRewriteBusy: boolean;
  onSubtitleAppearanceChange: (value: NonNullable<OutputPlan["timeline"]["subtitleStyle"]>) => void;
  onBgmUrlChange: (value: string) => void;
  onApplyBgm: () => void;
  onRemoveBgm: () => void;
  onOriginalVolumeChange: (value: number) => void;
  onBgmVolumeChange: (value: number) => void;
  onAspectRatioChange: (value: Props["aspectRatio"]) => void;
  onSubtitleModeChange: (value: Props["subtitleMode"]) => void;
};

type VoiceoverStatusMeta = {
  label: string;
  tone: "neutral" | "progress" | "ready" | "danger" | "warning";
  detail?: string;
  retryable: boolean;
};

function EmptyPlan() {
  return <div className="videoops-inspector-empty"><p>请先生成并选择一个运营输出方案</p></div>;
}

function time(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function voiceoverFailureDetail(reason?: string) {
  if (reason === "tts_provider_unavailable") return "AI 配音服务未配置或暂时不可用";
  if (reason === "process_interrupted") return "服务器重启中断了配音任务，请重新生成";
  if (reason === "tts_storage_path_mismatch") return "配音文件保存失败";
  if (reason === "tts_duration_unavailable") return "无法读取配音时长，请检查 ffprobe 后重试";
  if (reason === "tts_duration_mismatch_short") return "解说过短，无法覆盖成片时长，请重新生成解说字幕";
  if (reason === "tts_duration_mismatch_long") return "解说过长，无法在结尾前自然读完，请重新生成解说字幕";
  if (reason === "voiceover_generation_failed" || reason === "tts_generation_failed") return "AI 配音生成失败";
  return "AI 配音生成失败，请重试";
}

function voiceoverStatusMeta(item: NarrationItem): VoiceoverStatusMeta {
  const status = item.voiceover?.status ?? "queued";
  if (status === "ready") return { label: "可播放", tone: "ready", retryable: false };
  if (status === "generating") return { label: "生成中", tone: "progress", retryable: false };
  if (status === "failed") {
    return {
      label: "生成失败",
      tone: "danger",
      detail: voiceoverFailureDetail(item.voiceover?.reason),
      retryable: true,
    };
  }
  if (status === "degraded") {
    return {
      label: "服务不可用",
      tone: "warning",
      detail: voiceoverFailureDetail(item.voiceover?.reason),
      retryable: true,
    };
  }
  return { label: "等待生成", tone: "neutral", retryable: false };
}

function narrationVariantAvailable(
  variant: OutputPlan["narrationVariants"][OutputLanguage] | undefined,
) {
  if (!variant || variant.narrationGeneration?.status === "failed") return false;
  return variant.narration === undefined || variant.narration.length > 0;
}

export function VideoEditorOutputPanel(props: Props) {
  const { plan } = props;
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewState, setPreviewState] = useState<"idle" | "loading" | "error">("idle");
  const previewUrlRef = useRef("");

  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, []);

  if (!plan) return <EmptyPlan />;

  const previewVoice = async (text: string) => {
    const voice = plan.timeline.audio.voice ?? { language: "zh-CN" as const, voice: "alloy", speed: 1 };
    setPreviewState("loading");
    try {
      const response = await fetch("/api/video/voiceover-preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, ...voice }),
      });
      if (!response.ok) throw new Error("preview_failed");
      const url = URL.createObjectURL(await response.blob());
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = url;
      setPreviewUrl(url);
      setPreviewState("idle");
    } catch {
      setPreviewState("error");
    }
  };

  if (props.tab === "解说字幕") {
    const appearance = plan.timeline.subtitleStyle ?? {
      preset: "clean" as const,
      fontColor: "#FFFFFF",
      backgroundColor: "#000000",
      position: "bottom" as const,
      fontSize: 46,
      effect: "outline" as const,
      marginV: 72,
    };
    const fontSize = appearance.fontSize ?? 46;
    const effect = appearance.effect ?? "outline";
    const marginV = appearance.marginV ?? 72;
    return (
      <section className="videoops-property-panel" aria-label="解说字幕编辑">
        <div className="videoops-property-heading">
          <div>
            <span>成片文案</span>
            <strong>运营解说与画面字幕</strong>
            <small>一篇完整口播，对应一条连续配音</small>
          </div>
          <button
            type="button"
            className="videoops-property-heading-action"
            disabled={props.narrationRewriteBusy || !plan.timeline.clips.some((clip) => clip.enabled)}
            onClick={props.onRewriteNarration}
          >
            {props.narrationRewriteBusy
              ? "正在重写..."
              : plan.narrationGeneration?.status === "failed"
                ? "重新生成解说"
                : "重写整条解说"}
          </button>
        </div>
        {plan.narrationGeneration?.status === "failed" ? (
          <div className="videoops-brief-error" role="alert">
            <strong>解说生成失败</strong>
            <p>分镜和片段方案已保留，请重新生成解说。</p>
            {plan.narrationGeneration.validationErrors[0]?.message ? (
              <small>{plan.narrationGeneration.validationErrors[0].message}</small>
            ) : null}
          </div>
        ) : null}
        <div className="videoops-property-row">
          <label>
            样式
            <select aria-label="字幕样式" value={appearance.preset} onChange={(event) => props.onSubtitleStyleChange(event.target.value as Props["subtitleStyle"])}>
              <option value="clean">清晰</option>
              <option value="emphasis">强调</option>
              <option value="minimal">极简</option>
            </select>
          </label>
          <label>
            位置
            <select aria-label="字幕位置" value={appearance.position} onChange={(event) => props.onSubtitleAppearanceChange({ ...appearance, position: event.target.value as typeof appearance.position })}>
              <option value="top">顶部</option>
              <option value="center">居中</option>
              <option value="bottom">底部</option>
            </select>
          </label>
        </div>
        <div className="videoops-property-row">
          <label>
            字号 {fontSize}px
            <input
              aria-label="字幕字号"
              type="range"
              min={24}
              max={72}
              step={1}
              value={fontSize}
              onChange={(event) => props.onSubtitleAppearanceChange({ ...appearance, fontSize: Number(event.target.value) })}
            />
          </label>
          <label>
            效果
            <select
              aria-label="字幕效果"
              value={effect}
              onChange={(event) => props.onSubtitleAppearanceChange({
                ...appearance,
                effect: event.target.value as NonNullable<typeof appearance.effect>,
              })}
            >
              <option value="outline">描边</option>
              <option value="shadow">阴影</option>
              <option value="background">背景框</option>
              <option value="none">无效果</option>
            </select>
          </label>
        </div>
        <div className="videoops-property-row">
          <label>
            字幕颜色
            <input aria-label="字幕颜色" type="color" value={appearance.fontColor} onChange={(event) => props.onSubtitleAppearanceChange({ ...appearance, fontColor: event.target.value.toUpperCase() })} />
          </label>
          <label>
            背景颜色
            <input aria-label="字幕背景颜色" type="color" value={appearance.backgroundColor} onChange={(event) => props.onSubtitleAppearanceChange({ ...appearance, backgroundColor: event.target.value.toUpperCase() })} />
          </label>
        </div>
        <label>
          边缘距离 {marginV}px
          <input
            aria-label="字幕边缘距离"
            type="range"
            min={24}
            max={240}
            step={4}
            value={marginV}
            disabled={appearance.position === "center"}
            onChange={(event) => props.onSubtitleAppearanceChange({ ...appearance, marginV: Number(event.target.value) })}
          />
        </label>
        {plan.timeline.narration.length ? plan.timeline.narration.map((item) => (
          <div key={item.id} className="videoops-property-item is-stacked videoops-narration-card">
            <div className="videoops-property-meta">
              <span>{time(item.startMs)} - {time(item.endMs)}</span>
              <span>{item.evidenceIds.length} 条证据</span>
            </div>
            <textarea aria-label={`编辑解说字幕 ${item.text}`} value={item.text} onChange={(event) => props.onUpdateNarration(item.id, event.target.value)} />
            <div className="videoops-property-actions">
              <button type="button" onClick={() => props.onDeleteNarration(item.id)}>删除</button>
            </div>
          </div>
        )) : <p>请先选择片段并添加解说字幕。</p>}
      </section>
    );
  }

  if (props.tab === "AI 配音") {
    const voice = plan.timeline.audio.voice ?? { language: "zh-CN" as const, voice: "alloy", speed: 1 };
    const voiceoverMode = plan.timeline.audio.voiceoverMode
      ?? (plan.timeline.narration.length || Object.values(plan.narrationVariants ?? {}).some(Boolean)
        ? "replacement"
        : "original");
    const voiceoverDisabled = voiceoverMode === "original";
    const strategy = plan.timeline.audio.voiceoverStrategy;
    const activeLanguage = plan.activeLanguage ?? voice.language;
    const narrationVariants = plan.narrationVariants ?? { [activeLanguage]: { language: activeLanguage } };
    return (
      <section className="videoops-property-panel" aria-label="AI 配音设置">
        <div className="videoops-property-heading">
          <span>语音合成</span>
          <strong>{strategy?.source === "user_override" ? "人工设置" : "系统推荐"}</strong>
          <small>{strategy?.reason ?? "根据旁白轨状态选择配音方式"}</small>
        </div>
        <label>
          配音方式
          <select aria-label="配音方式" value={voiceoverMode} onChange={(event) => props.onVoiceoverModeChange(event.target.value as VoiceoverMode)}>
            <option value="original">保留原声</option>
            <option value="commentary">短评配音</option>
            <option value="replacement">连续配音</option>
          </select>
        </label>
        <p>{voiceoverMode === "original"
          ? "当前保留素材原声，不会调用 AI 配音服务。"
          : voiceoverMode === "commentary"
            ? "短评配音会在前半段结束，其余部分保留原声。"
            : "连续配音覆盖主要成片时长，素材原声作为背景。"}</p>
        <div className="videoops-property-row">
          <label>
            配音语言
            <select
              aria-label="配音语言"
              value={activeLanguage}
              disabled={voiceoverDisabled || props.languageSwitchBusy}
              onChange={(event) => props.onLanguageChange(event.target.value as OutputLanguage)}
            >
              <option value="zh-CN" disabled={!narrationVariantAvailable(narrationVariants["zh-CN"])}>中文</option>
              <option value="en-US" disabled={!narrationVariantAvailable(narrationVariants["en-US"])}>English</option>
            </select>
          </label>
          <label>
            配音音色
            <select aria-label="配音音色" disabled={voiceoverDisabled} value={voice.voice} onChange={(event) => props.onVoiceSettingsChange({ ...voice, voice: event.target.value })}>
              <option value="marin">Marin（官方推荐）</option>
              <option value="cedar">Cedar（官方推荐）</option>
              <option value="alloy">Alloy</option>
              <option value="nova">Nova</option>
              <option value="coral">Coral</option>
              <option value="sage">Sage</option>
              <option value="verse">Verse</option>
            </select>
          </label>
        </div>
        <label>
          配音速度 {voice.speed.toFixed(2)}x
          <input aria-label="配音速度" disabled={voiceoverDisabled} type="range" min={0.5} max={2} step={0.05} value={voice.speed} onChange={(event) => props.onVoiceSettingsChange({ ...voice, speed: Number(event.target.value) })} />
        </label>
        <label>
          配音音量 {Math.round(plan.timeline.audio.voiceoverVolume * 100)}%
          <input aria-label="配音音量" disabled={voiceoverDisabled} type="range" min={0} max={1} step={0.05} value={plan.timeline.audio.voiceoverVolume} onChange={(event) => props.onVoiceoverVolumeChange(Number(event.target.value))} />
        </label>
        {!voiceoverDisabled && plan.timeline.narration.length ? (
          <>
            <div className="videoops-property-actions">
              <button type="button" onClick={props.onRetryAllVoiceovers}>重新生成全部</button>
            </div>
            {plan.timeline.narration.map((item) => {
              const meta = voiceoverStatusMeta(item);
              return (
                <div key={item.id} className="videoops-property-item is-stacked videoops-voiceover-card">
                  <div className="videoops-property-topline">
                    <strong>{item.text}</strong>
                    <span className={`videoops-status-chip is-${meta.tone}`}>{meta.label}</span>
                  </div>
                  <div className="videoops-property-meta">
                    <span>{time(item.startMs)} - {time(item.endMs)}</span>
                    <span>{item.evidenceIds.length} 条证据</span>
                  </div>
                  {meta.detail ? <p className="videoops-status-copy">{meta.detail}</p> : null}
                  {item.voiceover?.status === "ready" ? (
                    <audio
                      aria-label={`AI 配音 ${item.id}`}
                      className="videoops-voiceover-audio"
                      controls
                      preload="none"
                      src={`/api/video/output-plans/${encodeURIComponent(plan.id)}/voiceover/${encodeURIComponent(item.id)}`}
                    />
                  ) : null}
                  <div className="videoops-property-actions">
                    <button type="button" disabled={previewState === "loading"} onClick={() => void previewVoice(item.text)}>
                      {previewState === "loading" ? "生成试听中..." : "试听"}
                    </button>
                    {meta.retryable ? <button type="button" onClick={() => props.onRetryNarrationVoiceover(item.id)}>重试生成</button> : null}
                  </div>
                </div>
              );
            })}
          </>
        ) : !voiceoverDisabled ? <p>正在生成当前配音方式所需的解说字幕。</p> : null}
        {previewUrl ? <audio aria-label="AI 配音试听" controls autoPlay src={previewUrl} /> : null}
        {previewState === "error" ? <p>试听生成失败，请检查 TTS 配置后重试。</p> : null}
      </section>
    );
  }

  if (props.tab === "BGM") {
    return (
      <section className="videoops-property-panel" aria-label="BGM设置">
        <label>
          选择 BGM
          <input aria-label="背景音乐 URL" type="url" value={props.bgmUrl} onChange={(event) => props.onBgmUrlChange(event.target.value)} placeholder="粘贴可访问的 HTTPS 音频地址" />
        </label>
        <div className="videoops-property-row">
          <button type="button" disabled={!props.bgmUrl.trim()} onClick={props.onApplyBgm}>加入时间轴</button>
          <button type="button" disabled={!plan.timeline.audio.bgm} onClick={props.onRemoveBgm}>移除 BGM</button>
        </div>
        <p>加入后可在下方时间轴拖动 BGM 两端，调整使用区间。</p>
        <label>
          原声音量 {Math.round(plan.timeline.audio.originalVolume * 100)}%
          <input aria-label="原声音量" type="range" min={0} max={1} step={0.05} value={plan.timeline.audio.originalVolume} onChange={(event) => props.onOriginalVolumeChange(Number(event.target.value))} />
        </label>
        <label>
          BGM 音量 {Math.round(props.bgmVolume * 100)}%
          <input aria-label="BGM 音量" type="range" min={0} max={1} step={0.05} value={props.bgmVolume} onChange={(event) => props.onBgmVolumeChange(Number(event.target.value))} />
        </label>
      </section>
    );
  }

  return (
    <section className="videoops-property-panel" aria-label="画面设置">
      <span>画幅比例</span>
      <div className="videoops-property-row">
        {(["16:9", "9:16", "1:1"] as const).map((ratio) => (
          <button type="button" aria-pressed={props.aspectRatio === ratio} key={ratio} onClick={() => props.onAspectRatioChange(ratio)}>{ratio}</button>
        ))}
      </div>
      <span>字幕输出</span>
      <div className="videoops-property-row">
        <button type="button" aria-pressed={props.subtitleMode === "burn_in"} onClick={() => props.onSubtitleModeChange("burn_in")}>烧录字幕</button>
        <button type="button" aria-pressed={props.subtitleMode === "sidecar"} onClick={() => props.onSubtitleModeChange("sidecar")}>独立字幕</button>
      </div>
    </section>
  );
}
