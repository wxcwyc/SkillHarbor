import { beforeEach, describe, expect, test } from "vitest";

import { createChatRuntimeRunStore } from "../../src/chat/runtime/run-store";
import { clearSharedDatabaseForTests, getSharedDatabase } from "../../src/db/shared";

describe("chat runtime stream route", () => {
  beforeEach(() => {
    clearSharedDatabaseForTests();
  });

  test("streams granular runtime events plus the completed run snapshot", async () => {
    const store = createChatRuntimeRunStore(getSharedDatabase());
    const run = store.createRun({
      sessionId: "session-stream-1",
      turn: {
        mode: "action",
        action: "write_report",
        requiresConfirmation: false
      }
    });

    if (!run) {
      throw new Error("Expected runtime run");
    }

    store.startRun(run.id);
    store.completeRun(run.id, {
      result: {
        mode: "action",
        action: "write_report",
        riskLevel: "low",
        requiresConfirmation: false,
        plan: ["生成报告"],
        reply: "报告已生成。",
        artifact: {
          kind: "report",
          title: "AI 代理报告",
          format: "markdown",
          content: "# AI 代理报告"
        }
      }
    });

    const { GET } = await import("../../app/api/chat/runs/[runId]/stream/route");
    const response = await GET(
      new Request(`http://localhost/api/chat/runs/${run.id}/stream`),
      {
        params: Promise.resolve({
          runId: run.id
        })
      }
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");

    const payload = await response.text();

    expect(payload).toContain("event: runtime.event");
    expect(payload).toContain("\"kind\":\"assistant_delta\"");
    expect(payload).toContain("\"type\":\"assistant_delta\"");
    expect(payload).toContain("\"kind\":\"assistant_message\"");
    expect(payload).toContain("\"type\":\"assistant_message\"");
    expect(payload).toContain("\"text\":\"报告已生成。\"");
    expect(payload).toContain("event: run.completed");
    expect(payload).toContain(run.id);
    expect(payload).toContain("报告已生成。");
  });
});
