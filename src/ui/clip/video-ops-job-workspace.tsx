"use client";

import React, { useEffect, useRef, useState } from "react";
import { VideoEditor } from "./video-editor";
import { VideoAnalysisProgress, type VideoAnalysisState } from "./video-analysis-progress";
import { VideoOpsContextPanel } from "./video-ops-context-panel";
import { VideoOpsPlayerPanel, type VideoOpsPreview } from "./video-ops-player-panel";
import { VideoOpsProcessPanel, type VideoOpsStage } from "./video-ops-process-panel";
import type { VideoAnalysisBundle, VideoContentType, VideoObjective, VideoOpsJob, VideoSource } from "../../video/types";
import type { VideoPortrait } from "../../video/portrait/types";

type Props = { job: VideoOpsJob; assetId: string };

const CONTENT_TYPE_LABELS: Record<VideoContentType, string> = {
  game: "游戏",
  short_drama: "短剧 / 剧情",
  knowledge: "知识科普",
  seeding: "种草 / 带货",
  local_life: "探店 / 本地生活",
  tutorial: "教程 / 评测",
  product_review: "产品评测",
  interview: "访谈",
  vlog: "Vlog",
  unknown: "其他 / 待确认",
};

export function VideoOpsJobWorkspace({ job, assetId }: Props) {
  const [stage, setStage] = useState<VideoOpsStage>("source");
  const [analysisState, setAnalysisState] = useState<VideoAnalysisState>("idle");
  const [analysisMessage, setAnalysisMessage] = useState("准备开始分析");
  const [analysisStartedAt, setAnalysisStartedAt] = useState<number | null>(null);
  const [classification, setClassification] = useState<string | null>(null);
  const [contentType, setContentType] = useState<VideoContentType>(job.contentType);
  const [bundle, setBundle] = useState<VideoAnalysisBundle | null>(null);
  const [objective, setObjective] = useState<VideoObjective>(job.objective);
  const [targetPlatform, setTargetPlatform] = useState<VideoSource>(job.targetPlatform);
  const [keywords, setKeywords] = useState("");
  const [planning, setPlanning] = useState(false);
  const [planMessage, setPlanMessage] = useState("");
  const [portrait, setPortrait] = useState<VideoPortrait | null>(null);
  const [portraitMessage, setPortraitMessage] = useState("");
  const [portraitSummary, setPortraitSummary] = useState("");
  const [preview, setPreview] = useState<VideoOpsPreview | null>(null);
  const [youtubeStartAt, setYoutubeStartAt] = useState(0);
  const [youtubeAutoplay, setYoutubeAutoplay] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [entityLabel, setEntityLabel] = useState("");
  const [backgroundText, setBackgroundText] = useState("");
  const [trustedText, setTrustedText] = useState("");
  const [trustedUrlsText, setTrustedUrlsText] = useState("");

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/video/analysis/${encodeURIComponent(assetId)}`)
      .then(async (response) => response.ok ? response.json() as Promise<{ bundle?: VideoAnalysisBundle }> : null)
      .then((body) => {
        if (cancelled || !body?.bundle) return;
        setBundle(body.bundle);
        setClassification(body.bundle.classification.contentType);
        setAnalysisState("done");
        setAnalysisStartedAt(null);
        setAnalysisMessage("已恢复上次分析结果");
      })
      .catch(() => undefined);
    void fetch(`/api/video/portraits?jobId=${encodeURIComponent(job.id)}`)
      .then(async (response) => response.ok ? response.json() as Promise<{ portrait?: VideoPortrait }> : null)
      .then((body) => {
        if (!cancelled && body?.portrait) {
          setPortrait(body.portrait);
          setPortraitSummary(body.portrait.summary);
        }
      })
      .catch(() => undefined);
    void fetch(`/api/video/assets?assetId=${encodeURIComponent(assetId)}`)
      .then(async (response) => response.ok ? response.json() as Promise<{ asset?: {
        source?: string;
        originalUrl?: string;
        platformVideoId?: string;
        platformMetadata?: Record<string, unknown>;
      } }> : null)
      .then((body) => {
        if (cancelled || !body?.asset) return;
        const metadata = body.asset.platformMetadata;
        if (body.asset.source === "youtube" && body.asset.platformVideoId) {
          setPreview({ kind: "youtube", src: body.asset.platformVideoId });
          return;
        }
        const src = typeof metadata?.playbackUrl === "string"
          ? metadata.playbackUrl
          : typeof metadata?.localVideoId === "string"
            ? `/api/video/local-media?videoId=${encodeURIComponent(metadata.localVideoId)}`
            : body.asset.originalUrl;
        if (src) setPreview({ kind: "video", src });
      })
      .catch(() => undefined);
    void fetch(`/api/video/jobs/${encodeURIComponent(job.id)}/context`)
      .then(async (response) => response.ok ? response.json() as Promise<{ context?: {
        entityLabel?: string;
        backgroundText?: string;
        trustedText?: string;
        trustedUrls?: string[];
      } | null }> : null)
      .then((body) => {
        if (cancelled || !body?.context) return;
        setEntityLabel(body.context.entityLabel ?? "");
        setBackgroundText(body.context.backgroundText ?? "");
        setTrustedText(body.context.trustedText ?? "");
        setTrustedUrlsText(body.context.trustedUrls?.join("\n") ?? "");
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [assetId, job.id]);

  async function startAnalysis() {
    setStage("analysis");
    setBundle(null);
    setAnalysisStartedAt(Date.now());
    setAnalysisState("running");
    setAnalysisMessage("正在读取字幕、音频和画面信号…");
    try {
      const response = await fetch("/api/video/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assetId, jobId: job.id }),
      });
      const body = await response.json() as { error?: string; bundle?: VideoAnalysisBundle };
      if (!response.ok) throw new Error(body.error ?? "分析失败");
      setBundle(body.bundle ?? null);
      setClassification(body.bundle?.classification?.contentType ?? "待确认");
      setAnalysisState("done");
      setAnalysisMessage("分析完成，可以确认分类和实体");
    } catch (error) {
      setAnalysisState("error");
      setAnalysisMessage(error instanceof Error ? error.message : "分析失败");
    }
  }

  async function createPlan() {
    if (!bundle) return;
    setPlanning(true);
    setPlanMessage("正在根据视频画像生成剪辑方案…");
    try {
      const response = await fetch("/api/video/edit-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bundle, objective, targetPlatform, keywords, jobId: job.id }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "剪辑方案生成失败");
      setPlanMessage("方案已生成，可以进入剪辑与导出");
      setStage("edit");
    } catch (error) {
      setPlanMessage(error instanceof Error ? error.message : "剪辑方案生成失败");
    } finally {
      setPlanning(false);
    }
  }

  async function confirmClassification() {
    setPortraitMessage("正在生成视频画像…");
    const trustedUrls = trustedUrlsText.split(/\r?\n/).map((url) => url.trim()).filter(Boolean);
    const contextResponse = await fetch(`/api/video/jobs/${encodeURIComponent(job.id)}/context`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entityLabel, backgroundText, trustedText, trustedUrls }),
    });
    if (!contextResponse.ok) {
      const contextBody = await contextResponse.json().catch(() => null) as { error?: string } | null;
      setPortraitMessage(contextBody?.error ?? "补充资料保存失败");
      return;
    }
    const response = await fetch(`/api/video/jobs/${encodeURIComponent(job.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contentType }),
    });
    if (!response.ok) {
      setPortraitMessage("内容类型保存失败");
      return;
    }
    setBundle((current) => current ? {
      ...current,
      classification: { ...current.classification, contentType },
    } : current);
    const portraitResponse = await fetch("/api/video/portraits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId: job.id }),
    });
    const portraitBody = await portraitResponse.json() as { portrait?: VideoPortrait; error?: string };
    if (!portraitResponse.ok || !portraitBody.portrait) {
      setPortraitMessage(portraitBody.error ?? "画像生成失败");
      return;
    }
    setPortrait(portraitBody.portrait);
    setPortraitSummary(portraitBody.portrait.summary);
    setPortraitMessage("");
    setStage("portrait");
  }

  async function confirmPortrait() {
    if (!portrait) return;
    const response = await fetch(`/api/video/portraits/${encodeURIComponent(portrait.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "confirm", summary: portraitSummary }),
    });
    const body = await response.json() as { portrait?: VideoPortrait; error?: string };
    if (!response.ok || !body.portrait) {
      setPortraitMessage(body.error ?? "画像确认失败");
      return;
    }
    setPortrait(body.portrait);
    setPortraitMessage("画像已确认，可以配置运营策略");
  }

  function canOpenStage(target: VideoOpsStage) {
    if (target === "confirmation" || target === "portrait") return analysisState === "done";
    if (target === "brief" || target === "edit") return portrait?.status === "confirmed";
    return true;
  }

  function formatTime(milliseconds: number) {
    const seconds = Math.floor(milliseconds / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }

  function playTimelineUnit(startMs: number) {
    const seconds = startMs / 1000;
    if (preview?.kind === "youtube") {
      setYoutubeStartAt(seconds);
      setYoutubeAutoplay(true);
      return;
    }
    if (!videoRef.current) return;
    videoRef.current.currentTime = seconds;
    void videoRef.current.play().catch(() => undefined);
  }

  return (
    <div className="videoops-job-workspace">
      <header className="videoops-workspace-toolbar">
        <div><p className="videoops-panel-label">VideoOps</p><strong>视频运营工作台</strong></div>
        <span>{job.id}</span>
      </header>
      <VideoOpsProcessPanel stage={stage} canOpenStage={canOpenStage} onStageChange={setStage} />
      <VideoOpsContextPanel assetCount={job.sourceAssetIds.length} bundle={bundle} portrait={portrait} entityLabel={entityLabel} />
      <VideoOpsPlayerPanel preview={preview} videoRef={videoRef} youtubeStartAt={youtubeStartAt} youtubeAutoplay={youtubeAutoplay} />
      <main className="videoops-stage-workspace" aria-label="阶段工作区">

      {stage === "source" && (
        <section className="videoops-stage-panel">
          <div>
            <p className="videoops-eyebrow">任务来源</p>
            <h2>确认视频已准备好</h2>
            <p>当前任务包含 {job.sourceAssetIds.length} 个视频资产。先完成分析，系统再根据视频实际内容生成画像。</p>
          </div>
          <button type="button" className="videoops-primary-action" onClick={() => void startAnalysis()}>
            开始分析
          </button>
        </section>
      )}

      {stage === "analysis" && (
        <section className="videoops-stage-panel videoops-analysis-stage">
          <aside className="videoops-analysis-heading" aria-label="分析控制">
            <div className="videoops-analysis-copy">
              <p className="videoops-eyebrow">内容理解</p>
              <h2>分析视频内容</h2>
              <p>{analysisMessage}</p>
            </div>
            <div className={`videoops-analysis-control-state is-${analysisState}`}>
              <span>当前状态</span>
              <strong>{analysisState === "running" ? "多模态分析执行中" : analysisState === "done" ? "分析结果已就绪" : analysisState === "error" ? "需要重新执行" : "等待启动"}</strong>
            </div>
            <div className="videoops-analysis-actions">
              {analysisState === "done" && (
                <button type="button" className="videoops-primary-action" onClick={() => setStage("confirmation")}>检查并确认</button>
              )}
              <button type="button" className="videoops-secondary-action" onClick={() => void startAnalysis()} disabled={analysisState === "running"}>
                {analysisState === "running" ? "分析中…" : analysisState === "done" ? "重新分析" : "开始分析"}
              </button>
            </div>
          </aside>
          <VideoAnalysisProgress
            state={analysisState}
            assetId={assetId}
            startedAt={analysisStartedAt}
            bundle={bundle}
            errorMessage={analysisState === "error" ? analysisMessage : undefined}
          />
        </section>
      )}

      {(stage === "confirmation" || stage === "portrait" || stage === "brief") && (
        <section className={`videoops-stage-panel${stage === "confirmation" ? " videoops-confirmation-stage" : ""}`}>
          <p className="videoops-eyebrow">{stage === "confirmation" ? "理解校准" : "下一步"}</p>
          <h2>{stage === "confirmation" ? "确认内容理解" : stage === "portrait" ? "视频画像" : "运营策略"}</h2>
          {stage === "confirmation" ? (
            <div className="videoops-confirmation-shell">
              <div className="videoops-confirmation-intro">
                <p>检查系统对视频的理解，并补充只有你掌握的上下文。确认后将以这些信息生成视频画像。</p>
                <span>步骤 3 / 6</span>
              </div>

              <div className="videoops-confirmation-grid">
                <section className="videoops-detection-panel" aria-label="系统识别结果">
                  <div className="videoops-confirm-section-heading">
                    <div><span>01</span><strong>系统识别</strong></div>
                    <small>自动分析结果</small>
                  </div>
                  <div className="videoops-detection-result">
                    <span>内容类型</span>
                    <strong>{CONTENT_TYPE_LABELS[(classification ?? "unknown") as VideoContentType] ?? "其他 / 待确认"}</strong>
                    <em>{Math.round((bundle?.classification.confidence ?? 0) * 100)}%</em>
                  </div>
                  <meter
                    aria-label="分类置信度"
                    min="0"
                    max="1"
                    value={bundle?.classification.confidence ?? 0}
                  />
                  <p className="videoops-detection-note">
                    {bundle?.classification.confidence && bundle.classification.confidence >= 0.7
                      ? "识别结果可信度较高，仍建议确认具体对象。"
                      : "当前证据不足，请结合视频预览修正分类。"}
                  </p>
                  {bundle?.classification.reasons.length ? (
                    <ul className="videoops-detection-reasons">
                      {bundle.classification.reasons.slice(0, 3).map((reason) => <li key={reason}>{reason}</li>)}
                    </ul>
                  ) : null}
                  <label className="videoops-field">确认内容类型
                    <select value={contentType} onChange={(event) => setContentType(event.target.value as VideoContentType)}>
                      <option value="game">游戏</option>
                      <option value="short_drama">短剧 / 剧情</option>
                      <option value="knowledge">知识科普</option>
                      <option value="seeding">种草 / 带货</option>
                      <option value="local_life">探店 / 本地生活</option>
                      <option value="tutorial">教程 / 评测</option>
                      <option value="product_review">产品评测</option>
                      <option value="interview">访谈</option>
                      <option value="vlog">Vlog</option>
                      <option value="unknown">其他</option>
                    </select>
                  </label>
                </section>

                <section className="videoops-context-form" aria-label="补充视频上下文">
                  <div className="videoops-confirm-section-heading">
                    <div><span>02</span><strong>补充上下文</strong></div>
                    <small>可选，但有助于提高画像质量</small>
                  </div>
                  <label className="videoops-field">具体实体
                    <input value={entityLabel} onChange={(event) => setEntityLabel(event.target.value)} placeholder="例如：游戏、产品、系列或主题名称" />
                  </label>
                  <label className="videoops-field">视频背景说明
                    <textarea value={backgroundText} onChange={(event) => setBackgroundText(event.target.value)} placeholder="说明视频在讲什么、录制背景和希望系统理解的上下文" />
                  </label>
                  <div className="videoops-trusted-fields">
                    <label className="videoops-field">可信资料
                      <textarea value={trustedText} onChange={(event) => setTrustedText(event.target.value)} placeholder="粘贴官方说明或你确认无误的事实" />
                    </label>
                    <label className="videoops-field">可信资料 URL
                      <textarea value={trustedUrlsText} onChange={(event) => setTrustedUrlsText(event.target.value)} placeholder="每行一个 http/https URL" />
                    </label>
                  </div>
                  <p className="videoops-context-caution">补充资料只辅助理解，不会被当作视频画面中实际发生内容的时间轴证据。</p>
                </section>
              </div>

              <footer className="videoops-confirmation-footer">
                <div><strong>准备生成 VideoPortrait</strong><span>将结合分析证据、确认分类和补充资料建立视频画像。</span></div>
                {portraitMessage && <p role="alert">{portraitMessage}</p>}
                <button type="button" className="videoops-primary-action" onClick={() => void confirmClassification()}>
                  确认并生成画像
                </button>
              </footer>
            </div>
          ) : stage === "portrait" ? (
            <div className="videoops-portrait">
              {portrait ? (
                <>
                  <label className="videoops-field">画像摘要
                    <textarea value={portraitSummary} onChange={(event) => setPortraitSummary(event.target.value)} disabled={portrait.status === "confirmed"} />
                  </label>
                  <p>画像质量 {Math.round(portrait.quality * 100)}% · {portrait.timelineUnits.length} 个时间单元</p>
                  {portrait.degradedReasons.length > 0 && <p>质量降级：{portrait.degradedReasons.join("、")}</p>}
                  <div className="videoops-portrait-units">
                    {portrait.timelineUnits.map((unit) => (
                      <button type="button" key={unit.id} className="videoops-portrait-unit" onClick={() => playTimelineUnit(unit.startMs)}>
                        <span>{formatTime(unit.startMs)} - {formatTime(unit.endMs)}</span>
                        <strong>{unit.summary}</strong>
                      </button>
                    ))}
                  </div>
                  <p>{portraitMessage}</p>
                  {portrait.status === "confirmed" ? (
                    <button type="button" className="videoops-primary-action" onClick={() => setStage("brief")}>进入运营策略</button>
                  ) : (
                    <button type="button" className="videoops-primary-action" onClick={() => void confirmPortrait()}>确认画像</button>
                  )}
                </>
              ) : <p>{portraitMessage || "尚未生成视频画像"}</p>}
            </div>
          ) : (
            <div>
              <label className="videoops-field">运营目标
                <select value={objective} onChange={(event) => setObjective(event.target.value as VideoObjective)}>
                  <option value="growth">传播增长</option>
                  <option value="seeding">引流种草</option>
                  <option value="education">知识转化</option>
                  <option value="brand">品牌曝光</option>
                </select>
              </label>
              <label className="videoops-field">目标平台
                <select value={targetPlatform} onChange={(event) => setTargetPlatform(event.target.value as VideoSource)}>
                  <option value="douyin">抖音</option>
                  <option value="tiktok">TikTok</option>
                  <option value="xiaohongshu">小红书</option>
                  <option value="youtube">YouTube</option>
                  <option value="bilibili">B站</option>
                </select>
              </label>
              <label className="videoops-field">剪辑关注点
                <input value={keywords} onChange={(event) => setKeywords(event.target.value)} placeholder="例如：反转、击杀、产品卖点" />
              </label>
              <p>{planMessage || "确认后将调用现有候选切片和语义重排链路。"}</p>
              <button type="button" className="videoops-primary-action" onClick={() => void createPlan()} disabled={!bundle || planning}>
                {planning ? "生成中…" : "生成剪辑方案"}
              </button>
            </div>
          )}
          {stage === "confirmation" && analysisState !== "done" && (
            <button type="button" className="videoops-primary-action" onClick={() => void startAnalysis()}>
              先完成分析
            </button>
          )}
        </section>
      )}

      {stage === "edit" && (
        <VideoEditor videoId={assetId} initialObjective={job.objective} initialTargetPlatform={job.targetPlatform} />
      )}
      </main>
    </div>
  );
}
