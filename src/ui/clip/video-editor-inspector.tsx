"use client";

import React, { useState } from "react";

const LEGACY_TABS = ["方案", "字幕", "解说", "配音", "音乐", "画面", "导出"] as const;
const CAMPAIGN_TABS = ["片段", "解说字幕", "AI 配音", "BGM", "画面", "发布"] as const;
export type InspectorTab = typeof LEGACY_TABS[number] | typeof CAMPAIGN_TABS[number];
export type InspectorPanelTab = Exclude<InspectorTab, "方案" | "片段">;

export function VideoEditorInspector(props: {
  editing: boolean;
  campaignMode?: boolean;
  children: React.ReactNode;
  renderPanel?: (tab: InspectorPanelTab) => React.ReactNode;
}) {
  const tabs: readonly InspectorTab[] = props.campaignMode ? CAMPAIGN_TABS : LEGACY_TABS;
  const [activeTab, setActiveTab] = useState<InspectorTab>(props.campaignMode ? "片段" : "方案");
  if (!props.editing) {
    return <aside className="videoops-editor-controls videoops-workflow-controls" aria-label="工作流控制">{props.children}</aside>;
  }
  return (
    <aside className="videoops-editor-controls videoops-editor-inspector" aria-label="编辑检查器">
      <div className="videoops-inspector-tabs" role="tablist" aria-label="编辑属性">
        {tabs.map((tab) => (
          <button key={tab} type="button" role="tab" aria-selected={activeTab === tab} className={activeTab === tab ? "is-active" : ""} onClick={() => setActiveTab(tab)}>{tab}</button>
        ))}
      </div>
      <div className="videoops-inspector-body" role="tabpanel" aria-label={`${activeTab}设置`}>
        {activeTab === "方案" || activeTab === "片段"
          ? props.children
          : props.renderPanel?.(activeTab as InspectorPanelTab) ?? <div className="videoops-inspector-empty"><strong>{activeTab}</strong><p>暂无可编辑内容</p></div>}
      </div>
    </aside>
  );
}
