"use client";

import Link from "next/link";
import React from "react";

export function VideoEditorToolbar(props: {
  title: string;
  metadata: string;
  primaryAction?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="videoops-editor-toolbar" role="toolbar" aria-label="视频编辑工具栏">
      <Link href="/clip/library" className="videoops-toolbar-back">素材库</Link>
      <div className="videoops-toolbar-title">
        <strong>{props.title}</strong>
        <span>{props.metadata}</span>
      </div>
      <div className="videoops-toolbar-actions">{props.primaryAction}{props.actions}</div>
    </div>
  );
}
