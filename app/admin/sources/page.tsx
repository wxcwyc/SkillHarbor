import React from "react";
import { Panel, SignalDeck } from "../../../src/ui/signal-deck";
import { SourcesAdminView } from "../../../src/ui/admin/sources-admin-view";

export default function AdminSourcesPage() {
  return (
    <SignalDeck
      eyebrow="Admin"
      title="来源管理"
      lede="Control the built-in and manual discovery sources that feed the platform."
    >
      <div className="grid two">
        <Panel title="默认来源">
          <ul>
            <li>GitHub Skills</li>
            <li>GitHub Projects</li>
            <li>YouTube Agent Videos</li>
          </ul>
        </Panel>
        <Panel title="手动添加来源">
          <p>支持输入 GitHub URL 直接解析并存库，也支持后续扩展 RSS、awesome 列表和 YouTube 查询。</p>
          <SourcesAdminView />
        </Panel>
      </div>
    </SignalDeck>
  );
}
