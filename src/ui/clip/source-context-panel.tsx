"use client";

import React from "react";

import { EvidencePanel } from "./evidence-panel";

export function SourceContextPanel(props: {
  jobId?: string;
  assetId: string;
  busy: boolean;
  onStartAnalysis: (options: { researchMode: "auto" | "off"; depth: "standard" | "deep"; requireLlm: true }) => void;
}) {
  return (
    <section className="videoops-source-context" aria-label="来源资料">
      <header>
        <span>分析准备</span>
        <strong>先补充系统无法从画面判断的背景</strong>
        <p>可填写录制背景、对象名称、官方页面或必须保留的事实。资料只辅助理解，视频内容仍是画像事实的唯一依据。</p>
      </header>
      <EvidencePanel jobId={props.jobId} assetId={props.assetId} />
      <div className="videoops-source-context-actions">
        <button type="button" className="videoops-primary-action" disabled={props.busy} onClick={() => props.onStartAnalysis({ researchMode: "auto", depth: "deep", requireLlm: true })}>
          {props.busy ? "分析中..." : "开始深度分析"}
        </button>
        <button type="button" className="videoops-secondary-action" disabled={props.busy} onClick={() => props.onStartAnalysis({ researchMode: "auto", depth: "standard", requireLlm: true })}>
          标准分析
        </button>
      </div>
    </section>
  );
}
