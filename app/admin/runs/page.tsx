import React from "react";
import { Panel, SignalDeck } from "../../../src/ui/signal-deck";
import { RunsDashboardView } from "../../../src/ui/admin/runs-dashboard-view";

export default function AdminRunsPage() {
  return (
    <SignalDeck
      eyebrow="Admin"
      title="运行状态"
      lede="Inspect recent discovery runs, watch failures, and review the signal quality of agent exploration."
    >
      <Panel title="运行看板">
        <RunsDashboardView />
      </Panel>
    </SignalDeck>
  );
}
