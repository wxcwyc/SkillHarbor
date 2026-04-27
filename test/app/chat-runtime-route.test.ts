import { beforeEach, describe, expect, test } from "vitest";

import { createChatRuntimeRunStore } from "../../src/chat/runtime/run-store";
import { clearSharedDatabaseForTests, getSharedDatabase } from "../../src/db/shared";

describe("chat runtime status route", () => {
  beforeEach(() => {
    clearSharedDatabaseForTests();
  });

  test("returns lifecycle status for a completed run", async () => {
    const store = createChatRuntimeRunStore(getSharedDatabase());
    const run = store.createRun({
      sessionId: "session-route-1",
      turn: {
        mode: "action",
        action: "open_file",
        requiresConfirmation: false
      }
    });

    if (!run) {
      throw new Error("Expected runtime run");
    }

    store.startRun(run.id);
    store.completeRun(run.id, {
      reply: "done"
    });

    const { GET } = await import("../../app/api/chat/runs/[runId]/route");
    const response = await GET(
      new Request(`http://localhost/api/chat/runs/${run.id}`),
      {
        params: Promise.resolve({
          runId: run.id
        })
      }
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.runId).toBe(run.id);
    expect(payload.status).toBe("completed");
    expect(payload.action).toBe("open_file");
    expect(payload.events.map((event: { kind: string }) => event.kind)).toEqual([
      "start",
      "assistant_delta",
      "assistant_message",
      "end"
    ]);
  });

  test("returns the persisted final result payload for completed runs", async () => {
    const store = createChatRuntimeRunStore(getSharedDatabase());
    const run = store.createRun({
      sessionId: "session-route-1b",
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
      reply: "已生成报告。",
      result: {
        mode: "action",
        action: "write_report",
        riskLevel: "low",
        requiresConfirmation: false,
        plan: ["生成报告"],
        reply: "已生成报告。",
        artifact: {
          kind: "report",
          title: "AI 报告",
          format: "markdown",
          content: "# AI 报告"
        }
      }
    });

    const { GET } = await import("../../app/api/chat/runs/[runId]/route");
    const response = await GET(
      new Request(`http://localhost/api/chat/runs/${run.id}`),
      {
        params: Promise.resolve({
          runId: run.id
        })
      }
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.result.reply).toBe("已生成报告。");
    expect(payload.result.action).toBe("write_report");
    expect(payload.result.artifact.title).toBe("AI 报告");
  });

  test("returns a safe failed status payload without leaking raw error text", async () => {
    const store = createChatRuntimeRunStore(getSharedDatabase());
    const run = store.createRun({
      sessionId: "session-route-2",
      turn: {
        mode: "action",
        action: "send_mail",
        requiresConfirmation: false
      }
    });

    if (!run) {
      throw new Error("Expected runtime run");
    }

    store.startRun(run.id);
    store.failRun(run.id, "permission denied while sending");

    const { GET } = await import("../../app/api/chat/runs/[runId]/route");
    const response = await GET(
      new Request(`http://localhost/api/chat/runs/${run.id}`),
      {
        params: Promise.resolve({
          runId: run.id
        })
      }
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.status).toBe("failed");
    expect(payload.error.message).toContain("执行失败");
    expect(payload.error.message).not.toContain("permission denied");
    expect(payload.events.map((event: { kind: string }) => event.kind)).toEqual(["start", "error"]);
  });

  test("returns 404 when the run does not exist", async () => {
    const { GET } = await import("../../app/api/chat/runs/[runId]/route");
    const response = await GET(
      new Request("http://localhost/api/chat/runs/missing"),
      {
        params: Promise.resolve({
          runId: "missing"
        })
      }
    );
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.error).toContain("Run not found");
  });
});
