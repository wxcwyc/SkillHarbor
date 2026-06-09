"use client";

import React, { useEffect, useState } from "react";

import {
  createYoutubeAnalysisJob,
  getYoutubeAnalysisJob,
  getYoutubeAnalysisSnapshot,
  getYoutubeHighlights,
  getYoutubeWorkspaceTranscript,
  saveYoutubeCompositionPlan,
  searchYoutubeAnalysis,
  translateYoutubeSegments
} from "../../youtube/client";
import type { YoutubeVideoPageModel } from "../../youtube/view-model";
import type {
  YoutubeAnalysisSearchResult,
  YoutubeAnalysisSnapshot,
  YoutubeHighlightRecord,
  YoutubeHighlightTimelineRecord,
  YoutubeTranscriptRecord
} from "../../youtube/types";
import type { YoutubeCompositionPlan } from "../../youtube/highlights/composer-types";
import type { YoutubeAnalysisJobRecord } from "../../youtube/jobs";
import { Panel } from "../signal-deck";
import { HighlightCompositionEditor } from "./highlight-composition-editor";
import { HighlightsPanel } from "./highlights-panel";
import { TranscriptViewer } from "./transcript-viewer";
import { YoutubePlayer } from "./youtube-player";

type VideoWorkspaceProps = {
  model: YoutubeVideoPageModel;
};

type WorkspaceFeedbackState =
  | {
      kind: "idle";
      message?: undefined;
    }
  | {
      kind: "loading" | "error";
      message: string;
    };

type AnalysisStage = "transcript" | "summary" | "translation" | "highlights" | "all";

type AnalysisFeedbackState =
  | {
      kind: "idle";
      message?: undefined;
    }
  | {
      kind: "loading" | "success" | "error";
      message: string;
    };

const ANALYSIS_STAGES = [
  ["transcript", "字幕"],
  ["summary", "概要"],
  ["translation", "翻译"],
  ["highlights", "高光"]
] as const;

const REFRESH_ACTIONS = [
  ["summary", "刷新概要"],
  ["translation", "刷新翻译"],
  ["highlights", "刷新高光"],
  ["all", "全部刷新"]
] as const satisfies ReadonlyArray<readonly [AnalysisStage, string]>;

function buildTimelineFromHighlightRecord(record: YoutubeHighlightRecord): YoutubeHighlightTimelineRecord {
  const updatedAt = record.updatedAt ?? record.createdAt;
  return {
    id: `timeline:${record.id}`,
    videoId: record.videoId,
    profileId: "youtube.highlights.generated",
    transcriptVersion: record.transcriptVersion,
    items: record.items.map((item, index) => ({
      candidateId: item.id,
      title: item.title,
      startMs: item.startMs,
      endMs: item.endMs,
      enabled: true,
      order: index
    })),
    createdAt: record.createdAt,
    updatedAt
  };
}

function getStatusClass(status: string) {
  if (status === "ready") {
    return "ready";
  }

  if (status === "failed") {
    return "failed";
  }

  if (status === "stale") {
    return "stale";
  }

  return "missing";
}

function buildTranslatedTranscript(
  sourceTranscript: YoutubeTranscriptRecord,
  targetLang: string,
  translatedSegments: Array<{ index: number; text: string }>
): YoutubeTranscriptRecord {
  const translatedTextByIndex = new Map(
    translatedSegments.map((segment) => [segment.index, segment.text])
  );

  return {
    ...sourceTranscript,
    id: `${sourceTranscript.id}:translation:${targetLang}`,
    lang: targetLang,
    source: "translation",
    segments: sourceTranscript.segments.map((segment) => ({
      ...segment,
      text: translatedTextByIndex.get(segment.index) ?? segment.text
    }))
  };
}

function getTranscriptStageStatus(
  status: YoutubeVideoPageModel["status"]
): YoutubeAnalysisSnapshot["stages"]["transcript"] {
  if (status.transcriptStatus === "ready") {
    return "ready";
  }

  if (status.transcriptStatus === "failed") {
    return "failed";
  }

  if (status.transcriptStatus === "processing") {
    return "stale";
  }

  return "missing";
}

function buildFallbackAnalysisSnapshot(
  model: YoutubeVideoPageModel,
  transcript: YoutubeTranscriptRecord | null
): YoutubeAnalysisSnapshot {
  const transcriptStatus = getTranscriptStageStatus(model.status);
  const summaryStatus = model.summary ? "ready" : "missing";

  return {
    videoId: model.videoId,
    video: null,
    status: model.status,
    sourceTranscript: transcript,
    summary: null,
    translations: [],
    highlights: [],
    stages: {
      transcript: transcriptStatus,
      summary: summaryStatus,
      translation: "missing",
      highlights: "missing"
    },
    stageDetails: {
      transcript: {
        status: transcriptStatus,
        count: transcript?.segmentCount ?? transcript?.segments.length ?? 0,
        provider: model.status.transcriptProvider,
        canRefresh: true,
        canRetry: transcriptStatus !== "ready",
        message: model.status.errorMessage
      },
      summary: {
        status: summaryStatus,
        canRefresh: true,
        canRetry: summaryStatus !== "ready"
      },
      translation: {
        status: "missing",
        canRefresh: true,
        canRetry: true
      },
      highlights: {
        status: "missing",
        canRefresh: true,
        canRetry: true
      }
    },
    diagnostics: {
      transcriptSegmentCount: transcript?.segmentCount ?? transcript?.segments.length ?? 0,
      translationCoveragePercent: 0,
      highlightCount: 0,
      latestError: model.status.errorMessage
    }
  };
}

export function VideoWorkspace({ model }: VideoWorkspaceProps) {
  const sourceTranscript = model.transcript;
  const firstSegmentIndex = sourceTranscript?.segments[0]?.index;
  const [currentAnalysis, setCurrentAnalysis] = useState<YoutubeAnalysisSnapshot | null>(
    model.analysisSnapshot
  );
  const [transcriptByLang, setTranscriptByLang] = useState<Record<string, YoutubeTranscriptRecord>>(
    () => (sourceTranscript ? { [sourceTranscript.lang]: sourceTranscript } : {})
  );
  const [selectedLanguage, setSelectedLanguage] = useState<string | undefined>(
    sourceTranscript?.lang ?? model.languageOptions[0]?.lang
  );
  const [feedback, setFeedback] = useState<WorkspaceFeedbackState>({ kind: "idle" });
  const [analysisFeedback, setAnalysisFeedback] = useState<AnalysisFeedbackState>({ kind: "idle" });
  const [activeJob, setActiveJob] = useState<YoutubeAnalysisJobRecord | null>(null);
  const [compositionTimeline, setCompositionTimeline] = useState<YoutubeHighlightTimelineRecord | null>(
    () => {
      const latestHighlight = model.analysisSnapshot?.highlights[0];
      return latestHighlight ? buildTimelineFromHighlightRecord(latestHighlight) : null;
    }
  );
  const [compositionFeedback, setCompositionFeedback] = useState<AnalysisFeedbackState>({ kind: "idle" });
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<YoutubeAnalysisSearchResult[]>([]);
  const [activeSegmentIndex, setActiveSegmentIndex] = useState<number | undefined>(firstSegmentIndex);
  const [playerStartSec, setPlayerStartSec] = useState(0);

  const transcript =
    (selectedLanguage ? transcriptByLang[selectedLanguage] : null) ?? sourceTranscript;
  const analysis = currentAnalysis ?? buildFallbackAnalysisSnapshot(model, sourceTranscript);
  const videoTitle = analysis?.video?.title ?? `YouTube ${model.videoId}`;
  const summaryText =
    model.summary ??
    (model.status.transcriptStatus === "failed"
      ? `暂时无法生成摘要：${model.status.errorMessage ?? "字幕抓取失败。"}`
      : "暂时没有可展示的摘要。");

  useEffect(() => {
    if (!transcript?.segments.length) {
      return;
    }

    if (!transcript.segments.some((segment) => segment.index === activeSegmentIndex)) {
      setActiveSegmentIndex(transcript.segments[0]?.index);
    }
  }, [activeSegmentIndex, transcript]);

  useEffect(() => {
    if (!activeJob || !["pending", "running"].includes(activeJob.status)) {
      return;
    }

    let cancelled = false;
    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const job = await getYoutubeAnalysisJob(activeJob.id);
          if (cancelled) {
            return;
          }

          setActiveJob(job);
          if (job.status === "succeeded") {
            setCurrentAnalysis(await getYoutubeAnalysisSnapshot(model.videoId));
            setAnalysisFeedback({ kind: "success", message: "分析刷新完成。" });
          } else if (job.status === "failed") {
            setAnalysisFeedback({
              kind: "error",
              message: job.error ?? "分析刷新失败"
            });
          }
        } catch (error) {
          if (!cancelled) {
            setAnalysisFeedback({
              kind: "error",
              message: error instanceof Error ? error.message : "分析任务查询失败"
            });
          }
        }
      })();
    }, 1500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeJob, model.videoId]);

  async function handleLanguageSelect(option: YoutubeVideoPageModel["languageOptions"][number]) {
    if (!sourceTranscript) {
      return;
    }

    setFeedback({ kind: "idle" });

    if (option.kind === "source") {
      setSelectedLanguage(option.lang);
      return;
    }

    const cachedTranscript = transcriptByLang[option.lang];
    if (cachedTranscript) {
      setSelectedLanguage(option.lang);
      return;
    }

    setFeedback({ kind: "loading", message: `正在加载${option.label}...` });

    try {
      if (option.kind === "native") {
        const nextTranscript = await getYoutubeWorkspaceTranscript(model.videoId, option.lang);
        if (!nextTranscript) {
          throw new Error(`${option.label}字幕不存在`);
        }

        setTranscriptByLang((current) => ({
          ...current,
          [option.lang]: nextTranscript
        }));
        setSelectedLanguage(option.lang);
        setFeedback({ kind: "idle" });
        return;
      }

      if (!model.status.sourceLang || !model.status.transcriptVersion) {
        throw new Error("当前视频缺少翻译所需的字幕元数据");
      }

      const translation = await translateYoutubeSegments({
        videoId: model.videoId,
        sourceLang: model.status.sourceLang,
        targetLang: option.lang,
        transcriptVersion: model.status.transcriptVersion,
        segmentIndexes: sourceTranscript.segments.map((segment) => segment.index)
      });
      const translatedTranscript = buildTranslatedTranscript(
        sourceTranscript,
        option.lang,
        translation.segments
      );

      setTranscriptByLang((current) => ({
        ...current,
        [option.lang]: translatedTranscript
      }));
      setSelectedLanguage(option.lang);
      setFeedback({ kind: "idle" });
    } catch (error) {
      setSelectedLanguage(sourceTranscript.lang);
      setFeedback({
        kind: "error",
        message: error instanceof Error ? error.message : "字幕切换失败"
      });
    }
  }

  async function handleRefresh(stage: AnalysisStage) {
    setAnalysisFeedback({ kind: "loading", message: "正在创建刷新任务..." });

    try {
      const job = await createYoutubeAnalysisJob({
        videoId: model.videoId,
        stage
      });
      setActiveJob(job);
      setAnalysisFeedback({
        kind: "loading",
        message: `刷新任务 ${job.status}`
      });
      if (job.status === "succeeded") {
        setCurrentAnalysis(await getYoutubeAnalysisSnapshot(model.videoId));
        setAnalysisFeedback({ kind: "success", message: "分析刷新完成。" });
      } else if (job.status === "failed") {
        setAnalysisFeedback({
          kind: "error",
          message: job.error ?? "分析刷新失败"
        });
      }
    } catch (error) {
      setAnalysisFeedback({
        kind: "error",
        message: error instanceof Error ? error.message : "分析刷新失败"
      });
    }
  }

  async function handleSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = searchQuery.trim();
    if (!query) {
      setSearchResults([]);
      return;
    }

    setAnalysisFeedback({ kind: "loading", message: "正在搜索视频分析..." });

    try {
      const payload = await searchYoutubeAnalysis(model.videoId, query);
      setSearchResults(payload.results);
      setAnalysisFeedback({
        kind: "success",
        message: `找到 ${payload.results.length} 条结果。`
      });
    } catch (error) {
      setAnalysisFeedback({
        kind: "error",
        message: error instanceof Error ? error.message : "视频分析搜索失败"
      });
    }
  }

  async function handleSaveComposition(plan: YoutubeCompositionPlan) {
    setCompositionFeedback({ kind: "loading", message: "正在保存合成方案..." });

    try {
      const result = await saveYoutubeCompositionPlan(plan);
      setCompositionFeedback({
        kind: "success",
        message: `合成方案已保存：${result.id} v${result.version}`
      });
    } catch (error) {
      setCompositionFeedback({
        kind: "error",
        message: error instanceof Error ? error.message : "合成方案保存失败"
      });
      throw error;
    }
  }

  const transcriptPanel = transcript ? (
    <TranscriptViewer
      transcript={transcript}
      activeSegmentIndex={activeSegmentIndex}
      onSeek={(startSec, segmentIndex) => {
        setPlayerStartSec(startSec);
        setActiveSegmentIndex(segmentIndex);
      }}
    />
  ) : (
    <div>
      <p>
        当前字幕状态：
        {model.status.transcriptStatus}
      </p>
      {model.status.errorMessage ? <p role="alert">{model.status.errorMessage}</p> : null}
    </div>
  );

  return (
    <div className="youtube-workspace" aria-label="视频工作台">
      <section className="youtube-video-hero" aria-label="视频分析概览">
        <div>
          <span className="youtube-kicker">VideoOps Workspace</span>
          <h2>{videoTitle}</h2>
          <p>
            先判断内容状态，再用概要、搜索、字幕和高光定位可传播片段。
          </p>
        </div>
        <div className="youtube-hero-actions">
          <a
            href={`https://www.youtube.com/watch?v=${model.videoId}`}
            target="_blank"
            rel="noreferrer"
            className="youtube-pill-link primary"
          >
            打开原视频
          </a>
          <a href="/search" className="youtube-pill-link">
            返回搜索
          </a>
        </div>
      </section>
      {analysis ? (
        <section className="youtube-analysis-board" aria-label="分析控制台">
          <div className="youtube-board-header">
            <div>
              <span className="youtube-kicker">Operations Control</span>
              <h3>分析状态</h3>
            </div>
            <div className="youtube-stage-rail" aria-label="分析阶段">
              {ANALYSIS_STAGES.map(([key, label]) => {
                const status = analysis.stages[key];
                return (
                  <div className="youtube-stage-item" key={key}>
                    <span className={`youtube-stage-dot ${getStatusClass(status)}`} />
                    <span>{label}</span>
                    <strong>{status}</strong>
                    <span className="meta-chip">{label} {status}</span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="youtube-analysis-bento">
            <div className="youtube-bento-card youtube-bento-metrics" aria-label="质量诊断">
                <div>
                  <span>字幕段数</span>
                  <strong>{analysis.diagnostics.transcriptSegmentCount}</strong>
                  <span className="meta-chip">字幕段数 {analysis.diagnostics.transcriptSegmentCount}</span>
                </div>
                <div>
                  <span>翻译覆盖</span>
                  <strong>{analysis.diagnostics.translationCoveragePercent}%</strong>
                  <span className="meta-chip">翻译覆盖 {analysis.diagnostics.translationCoveragePercent}%</span>
                </div>
                <div>
                  <span>高光数</span>
                  <strong>{analysis.diagnostics.highlightCount}</strong>
                  <span className="meta-chip">高光数 {analysis.diagnostics.highlightCount}</span>
                </div>
              </div>
              <div className="youtube-bento-card youtube-bento-summary">
                <div className="youtube-section-heading">
                  <span>01</span>
                  <h3>视频概要</h3>
                </div>
                <p className="youtube-summary-copy">{summaryText}</p>
                {analysis.diagnostics.summaryProvider ? (
                  <span className="youtube-provider-badge">
                    概要 {analysis.diagnostics.summaryProvider}
                    {analysis.diagnostics.summaryModel ? ` · ${analysis.diagnostics.summaryModel}` : ""}
                  </span>
                ) : null}
              </div>
              <div className="youtube-bento-card">
                <div className="youtube-section-heading">
                  <span>02</span>
                  <h3>刷新分析</h3>
                </div>
                <div className="youtube-action-grid" role="group" aria-label="刷新分析">
                  {REFRESH_ACTIONS.map(([stage, label]) => (
                  <button
                    key={stage}
                    type="button"
                    className="youtube-action-button"
                    onClick={() => {
                      void handleRefresh(stage);
                    }}
                    disabled={analysisFeedback.kind === "loading"}
                  >
                    {label}
                  </button>
                ))}
                </div>
                {activeJob ? (
                  <p className="youtube-inline-status" role="status">
                    当前任务：
                    {activeJob.stage} / {activeJob.status}
                  </p>
                ) : null}
                {analysisFeedback.kind !== "idle" ? (
                  <p
                    className={`youtube-inline-status ${analysisFeedback.kind}`}
                    role={analysisFeedback.kind === "error" ? "alert" : "status"}
                  >
                    {analysisFeedback.message}
                  </p>
                ) : null}
              </div>
              <div className="youtube-bento-card">
                <div className="youtube-section-heading">
                  <span>03</span>
                  <h3>搜索与导出</h3>
                </div>
                <form className="youtube-analysis-search" onSubmit={(event) => void handleSearch(event)}>
                  <label htmlFor="youtube-analysis-search">搜索视频分析</label>
                  <div className="youtube-analysis-search-row">
                    <input
                      id="youtube-analysis-search"
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder="搜索概要、字幕、翻译、高光"
                    />
                    <button
                      type="submit"
                      className="youtube-action-button active"
                      disabled={analysisFeedback.kind === "loading"}
                    >
                      搜索
                    </button>
                  </div>
                </form>
                {searchResults.length > 0 ? (
                  <ol className="youtube-analysis-results">
                    {searchResults.map((result, index) => (
                      <li key={`${result.kind}:${result.index ?? index}:${result.startMs ?? "na"}`}>
                        <span className="meta-chip">{result.kind}</span>
                        {typeof result.startMs === "number" ? (
                          <button
                            type="button"
                            className="youtube-inline-button"
                            onClick={() => setPlayerStartSec(Math.floor(result.startMs! / 1000))}
                          >
                            跳转 {Math.floor(result.startMs / 1000)}s
                          </button>
                        ) : null}
                        <p>{result.title ? `${result.title}：${result.text}` : result.text}</p>
                      </li>
                    ))}
                  </ol>
                ) : null}
                <div className="youtube-export-row">
                  <a
                    href={`/api/youtube/analysis/export?videoId=${model.videoId}&format=markdown`}
                    className="youtube-pill-link"
                  >
                    导出 Markdown
                  </a>
                  <a
                    href={`/api/youtube/analysis/export?videoId=${model.videoId}&format=json`}
                    className="youtube-pill-link"
                  >
                    导出 JSON
                  </a>
                </div>
              </div>
          <section className="youtube-bento-card youtube-bento-highlights">
            <div className="youtube-section-heading">
              <span>04</span>
              <h3>高光</h3>
            </div>
            <HighlightsPanel
              buttonLabel={model.highlightButtonLabel}
              onLoad={() => getYoutubeHighlights(model.videoId)}
              onRecord={(record) => setCompositionTimeline(buildTimelineFromHighlightRecord(record))}
              onSeek={(startSec) => {
                setPlayerStartSec(startSec);
              }}
            />
          </section>
          <section className="youtube-bento-card youtube-bento-composition">
            <div className="youtube-section-heading">
              <span>05</span>
              <h3>剪辑合成</h3>
            </div>
            <p className="youtube-summary-copy">
              选择片段、转场、配音、BGM、画幅和发布目标，保存为可渲染的合成方案。
            </p>
            <HighlightCompositionEditor
              videoId={model.videoId}
              timeline={compositionTimeline}
              onSave={handleSaveComposition}
            />
            {compositionFeedback.kind !== "idle" ? (
              <p
                className={`youtube-inline-status ${compositionFeedback.kind}`}
                role={compositionFeedback.kind === "error" ? "alert" : "status"}
              >
                {compositionFeedback.message}
              </p>
            ) : null}
          </section>
          </div>
        </section>
      ) : null}
      <div className="youtube-focus-grid">
        <div className="youtube-player-column">
          <Panel title="小窗播放">
            <YoutubePlayer videoId={model.videoId} startAtSec={playerStartSec} />
            <div className="youtube-nowbar" aria-label="当前播放定位">
              <span>当前定位</span>
              <strong>{playerStartSec}s</strong>
            </div>
          </Panel>
        </div>
        <section className="youtube-reader-shell" aria-label="字幕阅读器">
          <div className="youtube-reader-header">
            <div>
              <span className="youtube-kicker">Transcript</span>
              <h3>字幕阅读</h3>
            </div>
            <span className="youtube-reader-count">
              {transcript?.segmentCount ?? transcript?.segments.length ?? 0} 段
            </span>
          </div>
          {model.languageOptions.length > 1 ? (
            <div className="youtube-language-strip" role="group" aria-label="语言切换">
              {model.languageOptions.map((option) => (
                <button
                  key={`${option.kind}:${option.lang}`}
                  type="button"
                  className={
                    selectedLanguage === option.lang
                      ? "youtube-action-button active"
                      : "youtube-action-button"
                  }
                  onClick={() => {
                    void handleLanguageSelect(option);
                  }}
                  disabled={feedback.kind === "loading"}
                >
                  {option.label}
                </button>
              ))}
            </div>
          ) : null}
          {feedback.kind === "loading" ? <p className="youtube-inline-status" role="status">{feedback.message}</p> : null}
          {feedback.kind === "error" ? <p className="youtube-inline-status error" role="alert">{feedback.message}</p> : null}
          <div className="youtube-transcript-scroll">{transcriptPanel}</div>
        </section>
      </div>
    </div>
  );
}
