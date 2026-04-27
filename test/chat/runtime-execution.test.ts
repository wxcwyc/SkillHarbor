import { describe, expect, test, vi } from "vitest";

import { createMemoryDatabase } from "../../src/db/client";
import { createChatRuntimeRunStore } from "../../src/chat/runtime/run-store";
import { executeRuntimeAction } from "../../src/chat/runtime/execution-runtime";

describe("chat execution runtime", () => {
  test("emits structured tool and assistant events for file open execution", async () => {
    const runtimeRuns = createChatRuntimeRunStore(createMemoryDatabase());
    const run = runtimeRuns.createRun({
      sessionId: "session-1",
      turn: {
        mode: "action",
        action: "open_file",
        requiresConfirmation: false
      }
    });

    if (!run) {
      throw new Error("Expected runtime run");
    }

    runtimeRuns.startRun(run.id);

    const result = await executeRuntimeAction({
      runId: run.id,
      runtimeRuns,
      action: {
        kind: "open_file",
        selectedName: "quarterly-review.pdf",
        path: "/tmp/quarterly-review.pdf"
      },
      adapters: {
        file: {
          findFiles: vi.fn(async () => []),
          openFile: vi.fn(async (path: string) => ({ path }))
        }
      }
    });

    expect(result.action).toBe("open_file");
    const events = runtimeRuns.listEventsForRun(run.id);

    expect(events.map((event) => event.kind)).toEqual([
      "start",
      "tool_start",
      "tool_end",
      "assistant_delta",
      "assistant_delta",
      "assistant_message",
      "end"
    ]);
    expect(events[1]?.payload).toEqual({
      type: "tool_call_started",
      tool: "file:quarterly-review.pdf"
    });
    const deltaText = events
      .filter((event) => event.payload?.type === "assistant_delta")
      .map((event) =>
        event.payload?.type === "assistant_delta" ? event.payload.text : ""
      )
      .join("");
    expect(deltaText).toBe("已打开文件：quarterly-review.pdf");
    expect(events[5]?.payload).toEqual({
      type: "assistant_message",
      text: "已打开文件：quarterly-review.pdf"
    });
  });

  test("uses the same runtime contract for mail send execution", async () => {
    const runtimeRuns = createChatRuntimeRunStore(createMemoryDatabase());
    const run = runtimeRuns.createRun({
      sessionId: "session-2",
      turn: {
        mode: "action",
        action: "send_mail",
        requiresConfirmation: false
      }
    });

    if (!run) {
      throw new Error("Expected runtime run");
    }

    runtimeRuns.startRun(run.id);

    const result = await executeRuntimeAction({
      runId: run.id,
      runtimeRuns,
      action: {
        kind: "send_mail",
        draft: {
          subject: "hello",
          body: "world"
        }
      },
      adapters: {
        mail: {
          draftReply: vi.fn(async () => ({
            subject: "unused",
            body: "unused"
          })),
          sendDraft: vi.fn(async () => ({
            messageId: "msg-1"
          }))
        }
      }
    });

    expect(result.reply).toContain("msg-1");
    const events = runtimeRuns.listEventsForRun(run.id);

    expect(events[0]?.kind).toBe("start");
    expect(events[1]?.kind).toBe("tool_start");
    expect(events[2]?.kind).toBe("tool_end");
    expect(events.at(-2)?.kind).toBe("assistant_message");
    expect(events.at(-1)?.kind).toBe("end");
    expect(events[1]?.payload).toEqual({
      type: "tool_call_started",
      tool: "mail:hello"
    });
    const deltaText = events
      .filter((event) => event.payload?.type === "assistant_delta")
      .map((event) =>
        event.payload?.type === "assistant_delta" ? event.payload.text : ""
      )
      .join("");
    expect(deltaText).toBe("邮件已发送，消息 ID：msg-1");
    expect(events.at(-2)?.payload).toEqual({
      type: "assistant_message",
      text: "邮件已发送，消息 ID：msg-1"
    });
  });

  test("routes recommendation execution through the shared runtime", async () => {
    const runtimeRuns = createChatRuntimeRunStore(createMemoryDatabase());
    const run = runtimeRuns.createRun({
      sessionId: "session-3",
      turn: {
        mode: "action",
        action: "recommendation_search",
        requiresConfirmation: false
      }
    });

    if (!run) {
      throw new Error("Expected runtime run");
    }

    runtimeRuns.startRun(run.id);

    const result = await executeRuntimeAction({
      runId: run.id,
      runtimeRuns,
      action: {
        kind: "recommendation_search",
        domain: "food",
        optionLabel: "川菜优先",
        optionRationale: "离你近",
        userMessage: "按这个继续",
        preferenceSignals: ["上海", "川菜"]
      },
      adapters: {
        recommendation: {
          execute: vi.fn(async () => ({
            title: "餐饮候选结果",
            items: [
              {
                title: "店铺 A",
                source: "dianping.com",
                href: "https://example.com/a",
                summary: "summary"
              }
            ]
          }))
        }
      }
    });

    expect(result.action).toBe("recommendation_search");
    expect(result.artifact?.kind).toBe("list");
    const events = runtimeRuns.listEventsForRun(run.id);

    expect(events.map((event) => event.kind)).toEqual([
      "start",
      "tool_start",
      "tool_end",
      "assistant_delta",
      "assistant_message",
      "end"
    ]);
    expect(events[1]?.payload).toEqual({
      type: "tool_call_started",
      tool: "recommendation:food"
    });
    expect(events[3]?.payload).toEqual({
      type: "assistant_delta",
      text: "已按“川菜优先”继续整理候选结果。"
    });
    expect(events[4]?.payload).toEqual({
      type: "assistant_message",
      text: "已按“川菜优先”继续整理候选结果。"
    });
  });

  test("routes public lookup execution through the shared runtime", async () => {
    const runtimeRuns = createChatRuntimeRunStore(createMemoryDatabase());
    const run = runtimeRuns.createRun({
      sessionId: "session-3b",
      turn: {
        mode: "action",
        action: "public_lookup",
        requiresConfirmation: false
      }
    });

    if (!run) {
      throw new Error("Expected runtime run");
    }

    runtimeRuns.startRun(run.id);

    const result = await executeRuntimeAction({
      runId: run.id,
      runtimeRuns,
      action: {
        kind: "public_lookup",
        query: "Steam 商店热销榜",
        preferredSourceUrl: "https://store.steampowered.com/charts/topsellers/"
      },
      adapters: {
        publicLookup: {
          execute: vi.fn(async () => ({
            title: "公开信息候选结果",
            items: [
              {
                title: "Steam Charts",
                source: "store.steampowered.com",
                href: "https://store.steampowered.com/charts/topsellers/",
                summary: "Steam 当前热销榜。"
              }
            ]
          }))
        }
      }
    });

    expect(result.action).toBe("public_lookup");
    expect(result.artifact?.kind).toBe("list");
    const events = runtimeRuns.listEventsForRun(run.id);

    expect(events[0]?.kind).toBe("start");
    expect(events[1]?.kind).toBe("tool_start");
    expect(events[2]?.kind).toBe("tool_end");
    expect(events.at(-2)?.kind).toBe("assistant_message");
    expect(events.at(-1)?.kind).toBe("end");
    expect(events[1]?.payload).toEqual({
      type: "tool_call_started",
      tool: "public_lookup:Steam 商店热销榜"
    });
    const deltaText = events
      .filter((event) => event.payload?.type === "assistant_delta")
      .map((event) =>
        event.payload?.type === "assistant_delta" ? event.payload.text : ""
      )
      .join("");
    expect(deltaText).toContain("Steam 商店热销榜");
  });

  test("records an error event and returns a bounded reply when execution fails", async () => {
    const runtimeRuns = createChatRuntimeRunStore(createMemoryDatabase());
    const run = runtimeRuns.createRun({
      sessionId: "session-4",
      turn: {
        mode: "action",
        action: "open_file",
        requiresConfirmation: false
      }
    });

    if (!run) {
      throw new Error("Expected runtime run");
    }

    runtimeRuns.startRun(run.id);

    const result = await executeRuntimeAction({
      runId: run.id,
      runtimeRuns,
      action: {
        kind: "open_file",
        selectedName: "broken.pdf",
        path: "/tmp/broken.pdf"
      },
      adapters: {
        file: {
          findFiles: vi.fn(async () => []),
          openFile: vi.fn(async () => {
            throw new Error("permission denied");
          })
        }
      }
    });

    expect(result.mode).toBe("chat");
    expect(result.reply).toContain("暂时没能完成");
    expect(runtimeRuns.getRun(run.id)?.status).toBe("failed");
    expect(runtimeRuns.listEventsForRun(run.id).map((event) => event.kind)).toEqual([
      "start",
      "tool_start",
      "error"
    ]);
  });
});
