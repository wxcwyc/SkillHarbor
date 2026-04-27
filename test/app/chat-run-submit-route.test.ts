import { beforeEach, describe, expect, test, vi } from "vitest";

import { clearSharedDatabaseForTests } from "../../src/db/shared";

const runChatTurnMock = vi.fn();

vi.mock("../../src/chat/orchestrator", () => ({
  runChatTurn: (...args: unknown[]) => runChatTurnMock(...args)
}));

describe("chat run submit route", () => {
  beforeEach(() => {
    clearSharedDatabaseForTests();
    runChatTurnMock.mockReset();
  });

  test("returns a runId immediately and completes the run in the background", async () => {
    let resolveTurn!: (value: unknown) => void;
    runChatTurnMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveTurn = resolve;
        })
    );

    const { POST } = await import("../../app/api/chat/runs/route");
    const response = await POST(
      new Request("http://localhost/api/chat/runs", {
        method: "POST",
        body: JSON.stringify({
          message: "写一篇关于 AI 代理的分析报告"
        })
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(202);
    expect(payload.runId).toBeTruthy();
    expect(payload.status).toBe("queued");

    const { GET } = await import("../../app/api/chat/runs/[runId]/route");
    let runStatus = await GET(new Request(`http://localhost/api/chat/runs/${payload.runId}`), {
      params: Promise.resolve({
        runId: payload.runId
      })
    });
    let runPayload = await runStatus.json();

    expect(runPayload.status === "queued" || runPayload.status === "running").toBe(true);

    resolveTurn({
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
    });

    await new Promise((resolve) => setTimeout(resolve, 0));

    runStatus = await GET(new Request(`http://localhost/api/chat/runs/${payload.runId}`), {
      params: Promise.resolve({
        runId: payload.runId
      })
    });
    runPayload = await runStatus.json();

    expect(runPayload.status).toBe("completed");
    expect(runPayload.result.reply).toBe("报告已生成。");
    expect(runPayload.result.artifact.title).toBe("AI 代理报告");
  });

  test("returns 400 when the message is missing", async () => {
    const { POST } = await import("../../app/api/chat/runs/route");
    const response = await POST(
      new Request("http://localhost/api/chat/runs", {
        method: "POST",
        body: JSON.stringify({
          message: "   "
        })
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toContain("Message is required");
  });
});
