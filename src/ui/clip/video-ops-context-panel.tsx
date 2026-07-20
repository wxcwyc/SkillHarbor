import React from "react";
import type { VideoAnalysisBundle } from "../../video/types";
import type { VideoPortrait } from "../../video/portrait/types";

export function VideoOpsContextPanel(props: {
  assetCount: number;
  bundle: VideoAnalysisBundle | null;
  portrait: VideoPortrait | null;
  entityLabel: string;
}) {
  const technicalSignals = props.bundle?.signals.filter((signal) =>
    ["silenceBreak", "sceneChange", "audioPeak", "subtitleDensity"].includes(signal.kind)
  ) ?? [];
  return (
    <section className="videoops-context-panel" aria-label="任务资料">
      <div className="videoops-panel-header">
        <p className="videoops-panel-label">任务资料</p>
        <span>{props.assetCount} 个素材</span>
      </div>
      <dl className="videoops-context-facts">
        <div><dt>内容类型</dt><dd>{props.bundle?.classification.contentType ?? "待分析"}</dd></div>
        <div><dt>具体实体</dt><dd>{props.entityLabel || "待确认"}</dd></div>
        <div><dt>语义单元</dt><dd>{props.portrait?.timelineUnits.length ?? 0}</dd></div>
        <div><dt>技术信号</dt><dd>{technicalSignals.length}</dd></div>
      </dl>
      <details className="videoops-evidence-details">
        <summary>分析证据</summary>
        <p>技术信号仅用于定位候选窗口，不直接作为视频画像内容。</p>
        <ul>{technicalSignals.slice(0, 12).map((signal, index) => <li key={`${signal.kind}:${index}`}>{signal.kind}</li>)}</ul>
      </details>
    </section>
  );
}
