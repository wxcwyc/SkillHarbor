import React from "react";

export type VideoOpsStage = "source_context" | "analysis" | "portrait" | "slices" | "campaign" | "edit" | "publish";

const STAGES: Array<{ id: VideoOpsStage; label: string }> = [
  { id: "source_context", label: "素材与资料" },
  { id: "analysis", label: "内容分析" },
  { id: "portrait", label: "视频画像" },
  { id: "slices", label: "内容切片" },
  { id: "campaign", label: "运营策略" },
  { id: "edit", label: "成片编辑" },
  { id: "publish", label: "发布" },
];

export function VideoOpsProcessPanel(props: {
  stage: VideoOpsStage;
  canOpenStage: (stage: VideoOpsStage) => boolean;
  onStageChange: (stage: VideoOpsStage) => void;
}) {
  return (
    <nav className="videoops-process-panel" aria-label="处理流程">
      <p className="videoops-panel-label">处理流程</p>
      {STAGES.map((item, index) => (
        <button
          key={item.id}
          type="button"
          aria-label={item.label}
          className={props.stage === item.id ? "is-active" : ""}
          disabled={!props.canOpenStage(item.id)}
          onClick={() => props.onStageChange(item.id)}
        >
          <span>{index + 1}</span>
          {item.label}
        </button>
      ))}
    </nav>
  );
}
