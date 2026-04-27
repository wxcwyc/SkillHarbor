import { describe, expect, test, vi } from "vitest";

import { createInMemoryPreferenceStore } from "../../src/chat/memory-store";
import { runChatTurn } from "../../src/chat/orchestrator";

describe("memory writeback", () => {
  test("learns stable food preferences from repeated usage", () => {
    const store = createInMemoryPreferenceStore();

    store.observeFromMessage("在上海推荐个川菜馆，预算100以内");
    store.observeFromMessage("还是在上海，想吃川菜，预算100以内");

    const snapshot = store.recall();

    expect(snapshot.city).toBe("上海");
    expect(snapshot.cuisine).toBe("川菜");
    expect(snapshot.budget).toBe("100以内");
  });

  test("learns stable travel and shopping preferences from repeated usage", () => {
    const store = createInMemoryPreferenceStore();

    store.observeFromMessage("从上海去杭州我一般坐高铁，预算300以内");
    store.observeFromMessage("周末短途出行还是想坐高铁，预算300以内");
    store.observeFromMessage("想买个通勤双肩包，预算500以内");
    store.observeFromMessage("还是看看轻便双肩包吧，预算500以内");

    const snapshot = store.recall();

    expect(snapshot.transport).toBe("高铁");
    expect(snapshot.shopping).toBe("双肩包");
    expect(snapshot.budget).toBe("500以内");
  });

  test("uses recalled lifestyle preferences in later recommendation replies without asking for a profile form", async () => {
    const store = createInMemoryPreferenceStore();
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");

    await runChatTurn(
      {
        message: "在上海推荐个川菜馆，预算100以内"
      },
      {
        memoryStore: store,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    const result = await runChatTurn(
      {
        message: "今晚吃什么"
      },
      {
        memoryStore: store,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("chat");
    expect(result.reply).toContain("上海");
    expect(result.reply).toContain("川菜");
    expect(result.reply).toContain("100以内");
    expect(reply).not.toHaveBeenCalled();
  });

  test("does not silently auto-approve execution permissions from learned preferences", async () => {
    const store = createInMemoryPreferenceStore();
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");
    const fileAdapter = {
      findFiles: vi.fn(async () => [
        {
          path: "/workspace/docs/季度复盘.pdf",
          name: "季度复盘.pdf"
        }
      ]),
      openFile: vi.fn(async (path: string) => ({
        path
      }))
    };

    store.observeFromMessage("在上海推荐个川菜馆，预算100以内");
    store.observeFromMessage("还是在上海，想吃川菜，预算100以内");

    const result = await runChatTurn(
      {
        message: "帮我打开电脑里的季度复盘.pdf"
      },
      {
        memoryStore: store,
        fileAdapter,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("chat");
    expect(result.requiresConfirmation).toBe(true);
    expect(fileAdapter.openFile).not.toHaveBeenCalled();
    expect(result.nextContext?.pendingAction?.kind).toBe("file_open");
    expect(reply).not.toHaveBeenCalled();
  });

  test("uses recalled travel preferences in later recommendation replies", async () => {
    const store = createInMemoryPreferenceStore();
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");

    store.observeFromMessage("从上海去杭州我一般坐高铁，预算300以内");
    store.observeFromMessage("周末短途出行还是想坐高铁，预算300以内");

    const result = await runChatTurn(
      {
        message: "周末怎么出行比较合适"
      },
      {
        memoryStore: store,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("chat");
    expect(result.reply).toContain("高铁");
    expect(result.reply).toContain("300以内");
    expect(reply).not.toHaveBeenCalled();
  });
});
