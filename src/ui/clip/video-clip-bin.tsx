"use client";

import React from "react";

export function VideoClipBin(props: { enabledCount: number; totalCount: number; children: React.ReactNode }) {
  return (
    <aside className="videoops-editor-clips" aria-label="片段素材">
      <header className="videoops-clip-bin-header">
        <div><span>当前输出</span><strong>片段素材</strong></div>
        <b>{props.enabledCount}/{props.totalCount}</b>
      </header>
      <div className="videoops-clip-bin-body">{props.children}</div>
    </aside>
  );
}
