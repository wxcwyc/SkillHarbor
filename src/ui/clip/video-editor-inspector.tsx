"use client";

import React, { useState } from "react";

const TABS = ["方案", "字幕", "解说", "配音", "音乐", "画面", "导出"] as const;
export type InspectorTab = typeof TABS[number];

export function VideoEditorInspector(props: { editing: boolean; children: React.ReactNode; renderPanel?: (tab: Exclude<InspectorTab, "方案">) => React.ReactNode }) {
  const [activeTab, setActiveTab] = useState<InspectorTab>("方案");
  if (!props.editing) {
    return <aside className="videoops-editor-controls videoops-workflow-controls" aria-label="工作流控制">{props.children}</aside>;
  }
  return (
    <aside className="videoops-editor-controls videoops-editor-inspector" aria-label="编辑检查器">
      <div className="videoops-inspector-tabs" role="tablist" aria-label="编辑属性">
        {TABS.map((tab) => (
          <button key={tab} type="button" role="tab" aria-selected={activeTab === tab} className={activeTab === tab ? "is-active" : ""} onClick={() => setActiveTab(tab)}>{tab}</button>
        ))}
      </div>
      <div className="videoops-inspector-body" role="tabpanel" aria-label={`${activeTab}设置`}>
        {activeTab === "方案" ? props.children : props.renderPanel?.(activeTab) ?? <div className="videoops-inspector-empty"><strong>{activeTab}</strong><p>暂无可编辑内容</p></div>}
      </div>
    </aside>
  );
}
