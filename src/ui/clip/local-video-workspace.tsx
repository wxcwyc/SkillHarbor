"use client";

import React, { useState } from "react";

import { getYoutubeHighlights, saveYoutubeCompositionPlan } from "../../youtube/client";
import type {
  YoutubeHighlightRecord,
  YoutubeHighlightTimelineRecord
} from "../../youtube/types";
import type { YoutubeCompositionPlan } from "../../youtube/highlights/composer-types";
import { VideoPreview } from "./video-preview";
import { HighlightCompositionEditor } from "../youtube/highlight-composition-editor";
import { HighlightsPanel } from "../youtube/highlights-panel";

type LocalVideoWorkspaceProps = {
  videoId: string;
};

type FeedbackState =
  | { kind: "idle"; message?: undefined }
  | { kind: "loading" | "success" | "error"; message: string };

function buildTimelineFromHighlightRecord(record: YoutubeHighlightRecord): YoutubeHighlightTimelineRecord {
  return {
    id: `timeline:${record.id}`,
    videoId: record.videoId,
    profileId: "local.videoops.generated",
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
    updatedAt: record.updatedAt
  };
}

export function LocalVideoWorkspace({ videoId }: LocalVideoWorkspaceProps) {
  const [timeline, setTimeline] = useState<YoutubeHighlightTimelineRecord | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState>({ kind: "idle" });

  async function handleSave(plan: YoutubeCompositionPlan) {
    setFeedback({ kind: "loading", message: "正在保存本地视频合成方案..." });
    try {
      const result = await saveYoutubeCompositionPlan(plan);
      setFeedback({
        kind: "success",
        message: `合成方案已保存：${result.id} v${result.version}`
      });
    } catch (error) {
      setFeedback({
        kind: "error",
        message: error instanceof Error ? error.message : "合成方案保存失败"
      });
      throw error;
    }
  }

  return (
    <div className="youtube-workspace" aria-label="本地视频工作台">
      <section className="youtube-video-hero" aria-label="本地视频概览">
        <div>
          <span className="youtube-kicker">Local VideoOps</span>
          <h2>{videoId}</h2>
          <p>本地上传视频不再进入旧剪辑页，直接生成高光、组合片段、配置 BGM/画幅并保存合成方案。</p>
        </div>
      </section>

      <VideoPreview
        src={`/api/video/local-media?videoId=${encodeURIComponent(videoId)}`}
        label="本地视频播放器"
        title={videoId}
        hint="本地上传文件使用受控媒体接口播放；YouTube 视频仍使用平台 iframe。"
      />

      <section className="youtube-analysis-board" aria-label="本地剪辑控制台">
        <div className="youtube-analysis-bento">
          <section className="youtube-bento-card youtube-bento-highlights">
            <div className="youtube-section-heading">
              <span>01</span>
              <h3>候选片段</h3>
            </div>
            <HighlightsPanel
              buttonLabel="生成候选片段"
              onLoad={() => getYoutubeHighlights(videoId)}
              onRecord={(record) => setTimeline(buildTimelineFromHighlightRecord(record))}
            />
          </section>

          <section className="youtube-bento-card youtube-bento-composition">
            <div className="youtube-section-heading">
              <span>02</span>
              <h3>剪辑合成</h3>
            </div>
            <div className="youtube-local-preview" aria-label="本地视频预览">
              <span className="youtube-kicker">Uploaded Asset</span>
              <strong>{videoId}</strong>
              <p>当前使用本地上传资产生成剪辑方案；文件预览源会在本地媒体服务接入后显示。导出阶段暂时保存合成方案。</p>
            </div>
            <HighlightCompositionEditor videoId={videoId} timeline={timeline} onSave={handleSave} />
            {feedback.kind !== "idle" ? (
              <p
                className={`youtube-inline-status ${feedback.kind}`}
                role={feedback.kind === "error" ? "alert" : "status"}
              >
                {feedback.message}
              </p>
            ) : null}
          </section>
        </div>
      </section>
    </div>
  );
}
