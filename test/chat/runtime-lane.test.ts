import { describe, expect, test, vi } from "vitest";

import { createMemoryDatabase } from "../../src/db/client";
import { runChatTurn } from "../../src/chat/orchestrator";
import { createChatRuntimeRunStore } from "../../src/chat/runtime/run-store";
import { createChatSessionLane } from "../../src/chat/runtime/session-lane";

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("chat runtime session lane", () => {
  test("serializes execution for the same session", async () => {
    const lane = createChatSessionLane();
    const order: string[] = [];

    const first = lane.run("session-1", async () => {
      order.push("first:start");
      await wait(20);
      order.push("first:end");
    });

    const second = lane.run("session-1", async () => {
      order.push("second:start");
      order.push("second:end");
    });

    await Promise.all([first, second]);

    expect(order).toEqual([
      "first:start",
      "first:end",
      "second:start",
      "second:end"
    ]);
  });

  test("allows different sessions to execute independently", async () => {
    const lane = createChatSessionLane();
    const order: string[] = [];

    const first = lane.run("session-1", async () => {
      order.push("first:start");
      await wait(20);
      order.push("first:end");
    });

    const second = lane.run("session-2", async () => {
      order.push("second:start");
      order.push("second:end");
    });

    await Promise.all([first, second]);

    expect(order.indexOf("second:start")).toBeLessThan(order.indexOf("first:end"));
  });

  test("reuses the same session lane for follow-up confirmations", async () => {
    const sessionLane = createChatSessionLane();
    const runtimeRuns = createChatRuntimeRunStore(createMemoryDatabase());
    let releaseFirstOpen!: () => void;
    const firstOpenReleased = new Promise<void>((resolve) => {
      releaseFirstOpen = resolve;
    });
    const order: string[] = [];
    let openCount = 0;

    const fileAdapter = {
      findFiles: vi.fn(async () => [
        {
          path: "/tmp/quarterly-review.pdf",
          name: "quarterly-review.pdf"
        }
      ]),
      openFile: vi.fn(async (path: string) => {
        openCount += 1;
        order.push(`start:${openCount}`);
        if (openCount === 1) {
          await firstOpenReleased;
        }
        order.push(`end:${openCount}`);
        return {
          path
        };
      })
    };

    const skillRegistry = {
      match: vi.fn(async () => undefined),
      list: vi.fn(async () => []),
      getById: vi.fn(async () => undefined)
    };

    const proposed = await runChatTurn(
      {
        message: "打开电脑里的 quarterly-review.pdf"
      },
      {
        fileAdapter,
        skillRegistry,
        listSkills: vi.fn(async () => []),
        sessionLane,
        runtimeRuns
      }
    );

    expect(proposed.nextContext?.pendingAction?.kind).toBe("file_open");
    expect(proposed.nextContext?.sessionId).toBeTruthy();
    if (!proposed.nextContext) {
      throw new Error("Expected proposal context");
    }
    const proposalContext = proposed.nextContext;

    const first = runChatTurn(
      {
        message: "确认",
        confirm: true,
        context: proposalContext
      },
      {
        fileAdapter,
        skillRegistry,
        listSkills: vi.fn(async () => []),
        sessionLane,
        runtimeRuns
      }
    );

    await wait(5);

    const second = runChatTurn(
      {
        message: "确认",
        confirm: true,
        context: proposalContext
      },
      {
        fileAdapter,
        skillRegistry,
        listSkills: vi.fn(async () => []),
        sessionLane,
        runtimeRuns
      }
    );

    await wait(5);
    expect(order).toEqual(["start:1"]);

    releaseFirstOpen();
    const [firstResult, secondResult] = await Promise.all([first, second]);

    expect(order).toEqual(["start:1", "end:1", "start:2", "end:2"]);
    expect(firstResult.runId).toBeTruthy();
    expect(secondResult.runId).toBeTruthy();
    expect(runtimeRuns.listRuns().every((run) => run.sessionId === proposalContext.sessionId)).toBe(true);
  });
});
