"use client";

import React, { useState } from "react";

const TABS = ["方案", "字幕", "解说", "配音", "音乐", "画面", "导出"] as const;
type InspectorTab = typeof TABS[number];

const EMPTY_COPY: Record<Exclude<InspectorTab, "方案">, string> = {
  字幕: "选择输出方案后，可在这里编辑字幕内容与样式。",
  解说: "解说脚本将在成片方案确认后生成。",
  配音: "配音配置将在解说脚本就绪后开放。",
  音乐: "背景音乐和音量控制保留在当前方案中。",
  画面: "画幅、裁切与轻量动效设置将在这里集中管理。",
  导出: "渲染格式、字幕模式和交付文件将在这里集中管理。",
};

export function VideoEditorInspector(props: { editing: boolean; children: React.ReactNode }) {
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
        {activeTab === "方案" ? props.children : <div className="videoops-inspector-empty"><strong>{activeTab}</strong><p>{EMPTY_COPY[activeTab]}</p></div>}
      </div>
    </aside>
  );
}
