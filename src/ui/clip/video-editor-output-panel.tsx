"use client";

import React, { useEffect, useRef, useState } from "react";

import type { OutputDeliveryMetadata, OutputPlan } from "../../video/output-plan/types";
import type { InspectorPanelTab } from "./video-editor-inspector";

type Artifact = { kind: "video" | "subtitle" | "voiceover" | "delivery"; downloadUrl: string };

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
  renderBusy: boolean;
  renderMessage: string | null;
  artifacts: Artifact[];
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
  onVoiceSettingsChange: (value: NonNullable<OutputPlan["timeline"]["audio"]["voice"]>) => void;
  onSubtitleAppearanceChange: (value: NonNullable<OutputPlan["timeline"]["subtitleStyle"]>) => void;
  onBgmUrlChange: (value: string) => void;
  onApplyBgm: () => void;
  onRemoveBgm: () => void;
  onOriginalVolumeChange: (value: number) => void;
  onBgmVolumeChange: (value: number) => void;
  onAspectRatioChange: (value: Props["aspectRatio"]) => void;
  onSubtitleModeChange: (value: Props["subtitleMode"]) => void;
  onDeliveryChange: (value: OutputDeliveryMetadata) => void;
  onRender: () => void;
};

function EmptyPlan() {
  return <div className="videoops-inspector-empty"><p>请先生成并选择一个运营输出方案</p></div>;
}

function time(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function VideoEditorOutputPanel(props: Props) {
  const { plan } = props;
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewState, setPreviewState] = useState<"idle" | "loading" | "error">("idle");
  const previewUrlRef = useRef("");

  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, []);

  if (!plan && props.tab !== "音乐") return <EmptyPlan />;

  const previewVoice = async (text: string) => {
    if (!plan) return;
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
    const appearance = plan!.timeline.subtitleStyle ?? {
      preset: "clean" as const,
      fontColor: "#FFFFFF",
      backgroundColor: "#000000",
      position: "bottom" as const,
    };
    return <section className="videoops-property-panel" aria-label="解说字幕编辑">
      <label>新增解说字幕<textarea aria-label="解说字幕文本" value={props.narrationText} onChange={(event) => props.onNarrationTextChange(event.target.value)} placeholder="输入与当前片段事实和运营策略一致的文案" /></label>
      <button type="button" disabled={!props.narrationText.trim()} onClick={props.onAddNarration}>添加到当前片段</button>
      <div className="videoops-property-row">
        <label>样式<select aria-label="字幕样式" value={appearance.preset} onChange={(event) => props.onSubtitleStyleChange(event.target.value as Props["subtitleStyle"])}><option value="clean">清晰</option><option value="emphasis">强调</option><option value="minimal">极简</option></select></label>
        <label>位置<select aria-label="字幕位置" value={appearance.position} onChange={(event) => props.onSubtitleAppearanceChange({ ...appearance, position: event.target.value as typeof appearance.position })}><option value="top">顶部</option><option value="center">居中</option><option value="bottom">底部</option></select></label>
      </div>
      <div className="videoops-property-row">
        <label>字幕颜色<input aria-label="字幕颜色" type="color" value={appearance.fontColor} onChange={(event) => props.onSubtitleAppearanceChange({ ...appearance, fontColor: event.target.value.toUpperCase() })} /></label>
        <label>背景颜色<input aria-label="字幕背景颜色" type="color" value={appearance.backgroundColor} onChange={(event) => props.onSubtitleAppearanceChange({ ...appearance, backgroundColor: event.target.value.toUpperCase() })} /></label>
      </div>
      {plan!.timeline.narration.map((item) => <div key={item.id} className="videoops-property-item is-stacked"><textarea aria-label={`编辑解说字幕 ${item.text}`} value={item.text} onChange={(event) => props.onUpdateNarration(item.id, event.target.value)} /><small>{time(item.startMs)} - {time(item.endMs)} · {item.evidenceIds.length} 条视频证据</small><button type="button" onClick={() => props.onDeleteNarration(item.id)}>删除</button></div>)}
    </section>;
  }

  if (props.tab === "AI 配音") {
    const voice = plan!.timeline.audio.voice ?? { language: "zh-CN" as const, voice: "alloy", speed: 1 };
    return <section className="videoops-property-panel" aria-label="AI 配音设置">
      <p>系统已根据运营目标推荐默认音色，可试听后调整。</p>
      <div className="videoops-property-row">
        <label>语言<select aria-label="配音语言" value={voice.language} onChange={(event) => props.onVoiceSettingsChange({ ...voice, language: event.target.value as typeof voice.language })}><option value="zh-CN">中文</option><option value="en-US">English</option></select></label>
        <label>音色<select aria-label="配音音色" value={voice.voice} onChange={(event) => props.onVoiceSettingsChange({ ...voice, voice: event.target.value })}><option value="alloy">Alloy</option><option value="nova">Nova</option><option value="coral">Coral</option><option value="sage">Sage</option><option value="verse">Verse</option></select></label>
      </div>
      <label>配音速度 {voice.speed.toFixed(2)}x<input aria-label="配音速度" type="range" min={0.5} max={2} step={0.05} value={voice.speed} onChange={(event) => props.onVoiceSettingsChange({ ...voice, speed: Number(event.target.value) })} /></label>
      <label>配音音量 {Math.round(plan!.timeline.audio.voiceoverVolume * 100)}%<input aria-label="配音音量" type="range" min={0} max={1} step={0.05} value={plan!.timeline.audio.voiceoverVolume} onChange={(event) => props.onVoiceoverVolumeChange(Number(event.target.value))} /></label>
      {plan!.timeline.narration.length
        ? plan!.timeline.narration.map((item) => <div key={item.id} className="videoops-property-item is-stacked"><strong>{item.text}</strong><small>{item.voiceover?.status === "ready" ? "配音已就绪" : item.voiceover?.status === "failed" ? "配音失败" : item.voiceover?.status === "degraded" ? "TTS 不可用，导出时保留原声" : "导出时生成配音"}</small><button type="button" disabled={previewState === "loading"} onClick={() => void previewVoice(item.text)}>{previewState === "loading" ? "生成试听中..." : "试听"}</button></div>)
        : <p>请先生成或添加解说字幕。</p>}
      {previewUrl ? <audio aria-label="AI 配音试听" controls autoPlay src={previewUrl} /> : null}
      {previewState === "error" ? <p>试听生成失败，请检查 TTS 配置后重试。</p> : null}
    </section>;
  }

  if (props.tab === "BGM") return <section className="videoops-property-panel" aria-label="BGM 设置">
    <label>选择 BGM<input aria-label="背景音乐 URL" type="url" value={props.bgmUrl} onChange={(event) => props.onBgmUrlChange(event.target.value)} placeholder="粘贴可访问的 HTTPS 音频地址" /></label>
    <div className="videoops-property-row"><button type="button" disabled={!props.bgmUrl.trim()} onClick={props.onApplyBgm}>加入时间轴</button><button type="button" disabled={!plan!.timeline.audio.bgm} onClick={props.onRemoveBgm}>移除 BGM</button></div>
    <p>加入后可在下方时间轴拖动 BGM 两端，调整使用区间。</p>
    <label>原声音量 {Math.round(plan!.timeline.audio.originalVolume * 100)}%<input aria-label="原声音量" type="range" min={0} max={1} step={0.05} value={plan!.timeline.audio.originalVolume} onChange={(event) => props.onOriginalVolumeChange(Number(event.target.value))} /></label>
    <label>BGM 音量 {Math.round(props.bgmVolume * 100)}%<input aria-label="BGM 音量" type="range" min={0} max={1} step={0.05} value={props.bgmVolume} onChange={(event) => props.onBgmVolumeChange(Number(event.target.value))} /></label>
  </section>;

  if (props.tab === "字幕") {
    const appearance = plan!.timeline.subtitleStyle ?? {
      preset: "clean" as const,
      fontColor: "#FFFFFF",
      backgroundColor: "#000000",
      position: "bottom" as const,
    };
    return <section className="videoops-property-panel" aria-label="字幕编辑">
    <label>字幕文本<input aria-label="字幕文本" value={props.subtitleText} onChange={(event) => props.onSubtitleTextChange(event.target.value)} placeholder="输入字幕文本" /></label>
    <div className="videoops-property-row"><select aria-label="字幕样式" value={props.subtitleStyle} onChange={(event) => props.onSubtitleStyleChange(event.target.value as Props["subtitleStyle"])}><option value="clean">清晰</option><option value="emphasis">强调</option><option value="minimal">极简</option></select><button type="button" disabled={!props.subtitleText.trim()} onClick={props.onAddSubtitle}>添加字幕</button></div>
    <div className="videoops-property-row">
      <label>字幕颜色<input aria-label="字幕颜色" type="color" value={appearance.fontColor} onChange={(event) => props.onSubtitleAppearanceChange({ ...appearance, fontColor: event.target.value.toUpperCase() })} /></label>
      <label>背景颜色<input aria-label="字幕背景颜色" type="color" value={appearance.backgroundColor} onChange={(event) => props.onSubtitleAppearanceChange({ ...appearance, backgroundColor: event.target.value.toUpperCase() })} /></label>
    </div>
    <label>字幕位置<select aria-label="字幕位置" value={appearance.position} onChange={(event) => props.onSubtitleAppearanceChange({ ...appearance, position: event.target.value as typeof appearance.position })}><option value="top">顶部</option><option value="center">居中</option><option value="bottom">底部</option></select></label>
    {plan!.timeline.subtitles.map((subtitle) => <div key={subtitle.id} className="videoops-property-item"><input aria-label={`编辑字幕 ${subtitle.text}`} value={subtitle.text} onChange={(event) => props.onUpdateSubtitle(subtitle.id, event.target.value)} /><button type="button" onClick={() => props.onDeleteSubtitle(subtitle.id)}>删除</button></div>)}
  </section>;
  }

  if (props.tab === "解说") return <section className="videoops-property-panel" aria-label="解说编辑">
    <label>证据约束解说<textarea aria-label="解说文本" value={props.narrationText} onChange={(event) => props.onNarrationTextChange(event.target.value)} placeholder="输入与当前片段事实一致的解说" /></label>
    <button type="button" disabled={!props.narrationText.trim()} onClick={props.onAddNarration}>添加到当前片段</button>
    {plan!.timeline.narration.map((item) => <div key={item.id} className="videoops-property-item is-stacked"><textarea aria-label={`编辑解说 ${item.text}`} value={item.text} onChange={(event) => props.onUpdateNarration(item.id, event.target.value)} /><small>{time(item.startMs)} - {time(item.endMs)} · {item.evidenceIds.length} 条视频证据</small><button type="button" onClick={() => props.onDeleteNarration(item.id)}>删除</button></div>)}
  </section>;

  if (props.tab === "配音") return <section className="videoops-property-panel" aria-label="配音设置">
    <label>配音音量 {Math.round(plan!.timeline.audio.voiceoverVolume * 100)}%<input aria-label="配音音量" type="range" min={0} max={1} step={0.05} value={plan!.timeline.audio.voiceoverVolume} onChange={(event) => props.onVoiceoverVolumeChange(Number(event.target.value))} /></label>
    {plan!.timeline.narration.length ? plan!.timeline.narration.map((item) => <div key={item.id} className="videoops-property-item is-stacked"><strong>{item.text}</strong><small>{item.voiceover?.status === "ready" ? "配音已就绪" : item.voiceover?.status === "failed" ? "配音失败" : item.voiceover?.status === "degraded" ? "TTS 不可用，导出时保留原声" : "导出时生成配音"}</small></div>) : <p>先在“解说”中添加脚本</p>}
  </section>;

  if (props.tab === "音乐") return <section className="videoops-property-panel" aria-label="音乐设置">
    <label>背景音乐 URL<input aria-label="背景音乐 URL" type="url" value={props.bgmUrl} onChange={(event) => props.onBgmUrlChange(event.target.value)} placeholder="https://.../music.mp3" /></label>
    <div className="videoops-property-row"><button type="button" disabled={!props.bgmUrl.trim()} onClick={props.onApplyBgm}>应用 BGM</button><button type="button" disabled={!plan?.timeline.audio.bgm} onClick={props.onRemoveBgm}>移除</button></div>
    {plan ? <><label>原声音量 {Math.round(plan.timeline.audio.originalVolume * 100)}%<input aria-label="原声音量" type="range" min={0} max={1} step={0.05} value={plan.timeline.audio.originalVolume} onChange={(event) => props.onOriginalVolumeChange(Number(event.target.value))} /></label><label>BGM 音量 {Math.round(props.bgmVolume * 100)}%<input aria-label="BGM 音量" type="range" min={0} max={1} step={0.05} value={props.bgmVolume} onChange={(event) => props.onBgmVolumeChange(Number(event.target.value))} /></label></> : null}
  </section>;

  if (props.tab === "画面") return <section className="videoops-property-panel" aria-label="画面设置"><span>画幅比例</span><div className="videoops-property-row">{(["16:9", "9:16", "1:1"] as const).map((ratio) => <button type="button" aria-pressed={props.aspectRatio === ratio} key={ratio} onClick={() => props.onAspectRatioChange(ratio)}>{ratio}</button>)}</div></section>;

  return <section className="videoops-property-panel" aria-label={props.tab === "发布" ? "发布设置" : "导出交付"}>
    <label>发布标题<input aria-label="发布标题" value={plan!.delivery.title} onChange={(event) => props.onDeliveryChange({ ...plan!.delivery, title: event.target.value })} /></label>
    <label>发布描述<textarea aria-label="发布描述" value={plan!.delivery.description} onChange={(event) => props.onDeliveryChange({ ...plan!.delivery, description: event.target.value })} /></label>
    <label>标签<input aria-label="发布标签" value={plan!.delivery.tags.join(", ")} onChange={(event) => props.onDeliveryChange({ ...plan!.delivery, tags: event.target.value.split(/[,，]/).map((value) => value.trim()).filter(Boolean) })} /></label>
    {plan!.timeline.subtitles.length ? <div className="videoops-property-row"><button type="button" aria-pressed={props.subtitleMode === "burn_in"} onClick={() => props.onSubtitleModeChange("burn_in")}>烧录字幕</button><button type="button" aria-pressed={props.subtitleMode === "sidecar"} onClick={() => props.onSubtitleModeChange("sidecar")}>独立字幕</button></div> : null}
    <button type="button" disabled={props.renderBusy} onClick={props.onRender}>{props.renderBusy ? "渲染中..." : props.tab === "发布" ? "导出成片" : "渲染交付包"}</button>
    {props.renderMessage ? <p>{props.renderMessage}</p> : null}
    {props.artifacts.length ? <div className="videoops-property-downloads" aria-label="渲染产物">{props.artifacts.map((artifact) => <a key={`${artifact.kind}-${artifact.downloadUrl}`} href={artifact.downloadUrl}>{artifact.kind === "video" ? "下载 MP4" : artifact.kind === "subtitle" ? "下载字幕" : artifact.kind === "voiceover" ? "下载配音" : "下载发布清单"}</a>)}</div> : null}
  </section>;
}
