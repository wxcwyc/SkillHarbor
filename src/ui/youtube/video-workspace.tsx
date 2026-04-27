"use client";

import React, { useMemo, useState } from "react";

import { getYoutubeHighlights } from "../../youtube/client";
import type { YoutubeVideoPageModel } from "../../youtube/view-model";
import { Panel } from "../signal-deck";
import { HighlightsPanel } from "./highlights-panel";
import { TranscriptViewer } from "./transcript-viewer";
import { YoutubePlayer } from "./youtube-player";

type VideoWorkspaceProps = {
  model: YoutubeVideoPageModel;
};

export function VideoWorkspace({ model }: VideoWorkspaceProps) {
  const firstSegmentIndex = model.transcript?.segments[0]?.index;
  const [activeSegmentIndex, setActiveSegmentIndex] = useState<number | undefined>(firstSegmentIndex);
  const [playerStartSec, setPlayerStartSec] = useState(0);

  const transcriptPanel = useMemo(() => {
    if (!model.transcript) {
      return (
        <p>
          当前字幕状态：
          {model.status.transcriptStatus}
        </p>
      );
    }

    return (
      <TranscriptViewer
        transcript={model.transcript}
        activeSegmentIndex={activeSegmentIndex}
        onSeek={(startSec, segmentIndex) => {
          setPlayerStartSec(startSec);
          setActiveSegmentIndex(segmentIndex);
        }}
      />
    );
  }, [activeSegmentIndex, model.status.transcriptStatus, model.transcript]);

  return (
    <div className="youtube-workspace" aria-label="视频工作台">
      <div className="youtube-workspace-grid">
        <div className="youtube-workspace-main">
          <Panel title="播放器">
            <YoutubePlayer videoId={model.videoId} startAtSec={playerStartSec} />
            <div className="meta-row">
              <a
                href={`https://www.youtube.com/watch?v=${model.videoId}`}
                target="_blank"
                rel="noreferrer"
                className="meta-chip"
              >
                打开原视频
              </a>
              <a href="/search" className="meta-chip">
                返回搜索
              </a>
            </div>
          </Panel>
          <Panel title="字幕">{transcriptPanel}</Panel>
        </div>
        <aside className="youtube-workspace-side">
          <Panel title="视频概要">
            <p>{model.summary ?? "暂时没有可展示的摘要。"}</p>
          </Panel>
          {model.languageOptions.length > 1 ? (
            <Panel title="语言切换">
              <div className="youtube-action-row" role="group" aria-label="语言切换">
                {model.languageOptions.map((option, index) => (
                  <button
                    key={`${option.kind}:${option.lang}`}
                    type="button"
                    className={index === 0 ? "youtube-action-button active" : "youtube-action-button"}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </Panel>
          ) : null}
          <Panel title="高光">
            <HighlightsPanel
              buttonLabel={model.highlightButtonLabel}
              onLoad={() => getYoutubeHighlights(model.videoId)}
              onSeek={(startSec) => {
                setPlayerStartSec(startSec);
              }}
            />
          </Panel>
        </aside>
      </div>
    </div>
  );
}
