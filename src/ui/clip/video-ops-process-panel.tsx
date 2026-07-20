import React from "react";

export type VideoOpsStage = "source" | "analysis" | "confirmation" | "portrait" | "brief" | "edit";

const STAGES: Array<{ id: VideoOpsStage; label: string }> = [
  { id: "source", label: "来源" },
  { id: "analysis", label: "分析" },
  { id: "confirmation", label: "确认" },
  { id: "portrait", label: "视频画像" },
  { id: "brief", label: "运营策略" },
  { id: "edit", label: "剪辑与导出" },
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
