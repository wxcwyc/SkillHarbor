import { describe, expect, test, vi } from "vitest";

vi.mock("../../src/chat/orchestrator", () => ({
  runChatTurn: vi.fn(async () => ({
    mode: "chat",
    riskLevel: "low",
    requiresConfirmation: false,
    plan: ["理解问题", "生成回复"],
    reply: "这是 chat route 的回复。",
    debug: {
      intentDiagnostics: {
        source: "fallback",
        chosenBy: "fallback:default:chat",
        reasoningSummary: "No stronger route matched.",
        rejectedCandidates: []
      }
    }
  }))
}));

describe("chat route", () => {
  test("returns orchestrated chat results", async () => {
    const { POST } = await import("../../app/api/chat/route");
    const response = await POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        body: JSON.stringify({
          message: "解释一下 chat 模式"
        })
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.reply).toContain("chat route");
    expect(payload.plan).toHaveLength(2);
    expect(payload.debug.intentDiagnostics.chosenBy).toBe("fallback:default:chat");
  });
});
