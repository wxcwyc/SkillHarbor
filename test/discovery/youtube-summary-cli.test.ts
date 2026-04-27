import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { DiscoveryCard } from "../../src/discovery/types";

const { spawnMock } = vi.hoisted(() => ({
  spawnMock: vi.fn()
}));

vi.mock("node:child_process", () => ({
  spawn: spawnMock,
  default: {
    spawn: spawnMock
  }
}));

function createSpawnedChild(args: string[]) {
  const stdout = new EventEmitter() as EventEmitter & {
    setEncoding: (encoding: string) => void;
  };
  const stderr = new EventEmitter() as EventEmitter & {
    setEncoding: (encoding: string) => void;
  };
  stdout.setEncoding = vi.fn();
  stderr.setEncoding = vi.fn();

  const child = new EventEmitter() as EventEmitter & {
    stdout: typeof stdout;
    stderr: typeof stderr;
    kill: (signal?: NodeJS.Signals | number) => boolean;
  };
  child.stdout = stdout;
  child.stderr = stderr;
  child.kill = vi.fn(() => true);

  queueMicrotask(() => {
    if (args.includes("--help")) {
      child.emit("close", 0);
      return;
    }

    stdout.emit(
      "data",
      "结论：先看这条，快速判断是否值得深入。\n关键信息：发布时间 2026-04-01，频道 SkillHarbor。\n来源：https://www.youtube.com/watch?v=abc123\n"
    );
    child.emit("close", 0);
  });

  return child;
}

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  delete process.env.SKILLHARBOR_YOUTUBE_SUMMARIZE;
  delete process.env.SKILLHARBOR_YOUTUBE_SUMMARIZE_MAX_SEARCH;
  delete process.env.SKILLHARBOR_YOUTUBE_SUMMARIZE_MAX_HOT;
  delete process.env.SKILLHARBOR_YOUTUBE_SUMMARIZE_MAX_RELATED;
  delete process.env.SKILLHARBOR_YOUTUBE_SUMMARIZE_TIMEOUT_MS;
  delete process.env.SKILLHARBOR_YOUTUBE_SUMMARIZE_MAX_OUTPUT_TOKENS;
  delete process.env.SKILLHARBOR_YOUTUBE_SUMMARY_MAX_CHARS;
  delete process.env.SKILLHARBOR_YOUTUBE_SUMMARIZE_LENGTH;
  delete process.env.SKILLHARBOR_YOUTUBE_SUMMARIZE_MODEL;
  delete process.env.SKILLHARBOR_SUMMARIZE_BIN;
  delete process.env.SKILLHARBOR_TEST_ENABLE_YOUTUBE_SUMMARIZE;
  spawnMock.mockReset();
  vi.restoreAllMocks();
});

beforeEach(() => {
  process.env.SKILLHARBOR_YOUTUBE_SUMMARIZE = "auto";
  process.env.SKILLHARBOR_SUMMARIZE_BIN = "summarize";
  process.env.SKILLHARBOR_TEST_ENABLE_YOUTUBE_SUMMARIZE = "1";
  global.fetch = vi.fn() as typeof fetch;
  spawnMock.mockImplementation((command: string, args: string[]) => {
    expect(command).toBe("summarize");
    return createSpawnedChild(args);
  });
});

describe("youtube summary cli", () => {
  test("uses summarize-cli output and caches the short summary for repeated calls", async () => {
    const card: DiscoveryCard = {
      id: "youtube:abc123",
      kind: "video",
      source: "youtube",
      title: "How to use Codex with GitHub",
      url: "https://www.youtube.com/watch?v=abc123",
      summary: "popular youtube video",
      recommendationReason: "testing",
      meta: ["SkillHarbor"],
      metrics: {
        publishedAt: "2026-04-01T00:00:00.000Z"
      }
    };

    const { enrichYoutubeCardSummaries, __resetYoutubeSummaryCliStateForTests } = await import(
      "../../src/discovery/youtube-summary-cli"
    );

    __resetYoutubeSummaryCliStateForTests();

    const first = await enrichYoutubeCardSummaries([card], { context: "search" });
    const second = await enrichYoutubeCardSummaries([card], { context: "search" });

    expect(first[0]?.summary).toContain("结论：先看这条");
    expect(first[0]?.summary).toContain("来源：https://www.youtube.com/watch?v=abc123");
    expect(second[0]?.summary).toBe(first[0]?.summary);
    expect(spawnMock).toHaveBeenCalledTimes(2);
    expect(spawnMock.mock.calls[0]?.[0]).toBe("summarize");
    expect(spawnMock.mock.calls[0]?.[1]).toEqual(["--help"]);
    expect(spawnMock.mock.calls[1]?.[1]).toEqual(
      expect.arrayContaining([
        "https://www.youtube.com/watch?v=abc123",
        "--youtube",
        "auto",
        "--length",
        "short"
      ])
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("enriches summaries through the real youtube search discovery path without transcript work", async () => {
    const searchResponse = {
      items: [
        {
          id: {
            videoId: "abc123"
          },
          snippet: {
            title: "How to use Codex with GitHub",
            description: "Practical workflow video",
            channelTitle: "SkillHarbor",
            publishedAt: "2026-04-01T00:00:00Z"
          }
        }
      ]
    };

    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const parsed = new URL(url);
      expect(parsed.origin + parsed.pathname).toBe("https://www.googleapis.com/youtube/v3/search");
      expect(parsed.searchParams.get("part")).toBe("snippet");
      expect(parsed.searchParams.get("type")).toBe("video");
      expect(parsed.searchParams.get("q")).toBe("codex github");
      return {
        ok: true,
        json: async () => searchResponse
      } as Response;
    }) as typeof fetch;

    const { searchYoutubeVideos } = await import("../../src/discovery/youtube");
    const { __resetYoutubeSummaryCliStateForTests } = await import(
      "../../src/discovery/youtube-summary-cli"
    );

    __resetYoutubeSummaryCliStateForTests();

    const first = await searchYoutubeVideos("codex github");
    const second = await searchYoutubeVideos("codex github");

    expect(first[0]?.summary).toContain("结论：先看这条");
    expect(first[0]?.summary).toContain("来源：https://www.youtube.com/watch?v=abc123");
    expect(second[0]?.summary).toBe(first[0]?.summary);
    expect(spawnMock).toHaveBeenCalled();
    expect(global.fetch).toHaveBeenCalled();
    expect(
      (global.fetch as unknown as { mock: { calls: Array<[RequestInfo | URL]> } }).mock.calls
        .every(([input]) => new URL(String(input)).pathname === "/youtube/v3/search")
    ).toBe(true);
  });

  test("keeps cards unchanged when summarize child errors after a successful probe", async () => {
    let callCount = 0;
    spawnMock.mockImplementation((command: string, args: string[]) => {
      callCount += 1;

      if (callCount === 1) {
        expect(command).toBe("summarize");
        expect(args).toEqual(["--help"]);
        const child = new EventEmitter() as EventEmitter & {
          stdout: EventEmitter & { setEncoding: (encoding: string) => void };
          stderr: EventEmitter & { setEncoding: (encoding: string) => void };
          kill: (signal?: NodeJS.Signals | number) => boolean;
        };
        child.stdout = new EventEmitter() as EventEmitter & {
          setEncoding: (encoding: string) => void;
        };
        child.stderr = new EventEmitter() as EventEmitter & {
          setEncoding: (encoding: string) => void;
        };
        child.stdout.setEncoding = vi.fn();
        child.stderr.setEncoding = vi.fn();
        child.kill = vi.fn(() => true);
        queueMicrotask(() => {
          child.emit("close", 0);
        });
        return child;
      }

      if (callCount === 2) {
        const child = new EventEmitter() as EventEmitter & {
          stdout: EventEmitter & { setEncoding: (encoding: string) => void };
          stderr: EventEmitter & { setEncoding: (encoding: string) => void };
          kill: (signal?: NodeJS.Signals | number) => boolean;
        };
        child.stdout = new EventEmitter() as EventEmitter & {
          setEncoding: (encoding: string) => void;
        };
        child.stderr = new EventEmitter() as EventEmitter & {
          setEncoding: (encoding: string) => void;
        };
        child.stdout.setEncoding = vi.fn();
        child.stderr.setEncoding = vi.fn();
        child.kill = vi.fn(() => true);
        queueMicrotask(() => {
          child.emit("error", new Error("spawn failed"));
        });
        return child;
      }

      throw new Error(`unexpected summarize spawn call #${callCount}`);
    });

    const { enrichYoutubeCardSummaries, __resetYoutubeSummaryCliStateForTests } = await import(
      "../../src/discovery/youtube-summary-cli"
    );

    __resetYoutubeSummaryCliStateForTests();

    const card = {
      id: "youtube:abc123",
      kind: "video" as const,
      source: "youtube" as const,
      title: "How to use Codex with GitHub",
      url: "https://www.youtube.com/watch?v=abc123",
      summary: "Practical workflow video",
      recommendationReason: "testing",
      meta: ["SkillHarbor"],
      metrics: {
        publishedAt: "2026-04-01T00:00:00.000Z"
      }
    };

    const first = await enrichYoutubeCardSummaries([card], { context: "search" });
    const second = await enrichYoutubeCardSummaries([card], { context: "search" });

    expect(first[0]?.summary).toBe("Practical workflow video");
    expect(second[0]?.summary).toBe("Practical workflow video");
    expect(spawnMock).toHaveBeenCalled();
  });

  test("falls back to generated summary when summarize binary is unavailable", async () => {
    spawnMock.mockImplementationOnce((command: string, args: string[]) => {
      expect(command).toBe("summarize");
      expect(args).toEqual(["--help"]);
      const child = new EventEmitter() as EventEmitter & {
        stdout: EventEmitter & { setEncoding: (encoding: string) => void };
        stderr: EventEmitter & { setEncoding: (encoding: string) => void };
        kill: (signal?: NodeJS.Signals | number) => boolean;
      };
      child.stdout = new EventEmitter() as EventEmitter & { setEncoding: (encoding: string) => void };
      child.stderr = new EventEmitter() as EventEmitter & { setEncoding: (encoding: string) => void };
      child.stdout.setEncoding = vi.fn();
      child.stderr.setEncoding = vi.fn();
      child.kill = vi.fn(() => true);
      queueMicrotask(() => {
        child.emit("close", 1);
      });
      return child;
    });

    const { enrichYoutubeCardSummaries, __resetYoutubeSummaryCliStateForTests } = await import(
      "../../src/discovery/youtube-summary-cli"
    );

    __resetYoutubeSummaryCliStateForTests();

    const cards = await enrichYoutubeCardSummaries(
      [
        {
          id: "youtube:abc123",
          kind: "video",
          source: "youtube",
          title: "How to use Codex with GitHub",
          url: "https://www.youtube.com/watch?v=abc123",
          summary: "Practical workflow video",
          recommendationReason: "testing",
          meta: ["SkillHarbor"],
          metrics: {
            publishedAt: "2026-04-01T00:00:00.000Z"
          }
        }
      ],
      { context: "search" }
    );

    expect(cards[0]?.summary).toContain("How to use Codex with GitHub");
    expect(cards[0]?.summary).toContain("来源：https://www.youtube.com/watch?v=abc123");
    expect(spawnMock).toHaveBeenCalled();
  });

  test("keeps cards unchanged and skips immediate rerun when summarize exits non-zero after a successful probe", async () => {
    let callCount = 0;
    spawnMock.mockImplementation((command: string, args: string[]) => {
      callCount += 1;

      if (callCount === 1) {
        expect(command).toBe("summarize");
        expect(args).toEqual(["--help"]);
        const child = new EventEmitter() as EventEmitter & {
          stdout: EventEmitter & { setEncoding: (encoding: string) => void };
          stderr: EventEmitter & { setEncoding: (encoding: string) => void };
          kill: (signal?: NodeJS.Signals | number) => boolean;
        };
        child.stdout = new EventEmitter() as EventEmitter & {
          setEncoding: (encoding: string) => void;
        };
        child.stderr = new EventEmitter() as EventEmitter & {
          setEncoding: (encoding: string) => void;
        };
        child.stdout.setEncoding = vi.fn();
        child.stderr.setEncoding = vi.fn();
        child.kill = vi.fn(() => true);
        queueMicrotask(() => {
          child.emit("close", 0);
        });
        return child;
      }

      if (callCount === 2) {
        expect(command).toBe("summarize");
        expect(args).toEqual(
          expect.arrayContaining([
            "https://www.youtube.com/watch?v=abc123",
            "--youtube",
            "auto"
          ])
        );

        const child = new EventEmitter() as EventEmitter & {
          stdout: EventEmitter & { setEncoding: (encoding: string) => void };
          stderr: EventEmitter & { setEncoding: (encoding: string) => void };
          kill: (signal?: NodeJS.Signals | number) => boolean;
        };
        child.stdout = new EventEmitter() as EventEmitter & {
          setEncoding: (encoding: string) => void;
        };
        child.stderr = new EventEmitter() as EventEmitter & {
          setEncoding: (encoding: string) => void;
        };
        child.stdout.setEncoding = vi.fn();
        child.stderr.setEncoding = vi.fn();
        child.kill = vi.fn(() => true);
        queueMicrotask(() => {
          child.emit("close", 1);
        });
        return child;
      }

      throw new Error(`unexpected summarize spawn call #${callCount}`);
    });

    const { enrichYoutubeCardSummaries, __resetYoutubeSummaryCliStateForTests } = await import(
      "../../src/discovery/youtube-summary-cli"
    );

    __resetYoutubeSummaryCliStateForTests();

    const card = {
      id: "youtube:abc123",
      kind: "video" as const,
      source: "youtube" as const,
      title: "How to use Codex with GitHub",
      url: "https://www.youtube.com/watch?v=abc123",
      summary: "Practical workflow video",
      recommendationReason: "testing",
      meta: ["SkillHarbor"],
      metrics: {
        publishedAt: "2026-04-01T00:00:00.000Z"
      }
    };

    const first = await enrichYoutubeCardSummaries([card], { context: "search" });
    const second = await enrichYoutubeCardSummaries([card], { context: "search" });

    expect(first[0]?.summary).toBe("Practical workflow video");
    expect(second[0]?.summary).toBe("Practical workflow video");
    expect(spawnMock).toHaveBeenCalled();
  });

  test("returns cards unchanged when summarize times out after a successful probe", async () => {
    let callCount = 0;
    spawnMock.mockImplementation((command: string, args: string[]) => {
      callCount += 1;

      const child = new EventEmitter() as EventEmitter & {
        stdout: EventEmitter & { setEncoding: (encoding: string) => void };
        stderr: EventEmitter & { setEncoding: (encoding: string) => void };
        kill: (signal?: NodeJS.Signals | number) => boolean;
      };
      child.stdout = new EventEmitter() as EventEmitter & {
        setEncoding: (encoding: string) => void;
      };
      child.stderr = new EventEmitter() as EventEmitter & {
        setEncoding: (encoding: string) => void;
      };
      child.stdout.setEncoding = vi.fn();
      child.stderr.setEncoding = vi.fn();
      child.kill = vi.fn(() => true);

      if (callCount === 1) {
        expect(command).toBe("summarize");
        expect(args).toEqual(["--help"]);
        queueMicrotask(() => {
          child.emit("close", 0);
        });
        return child;
      }

      queueMicrotask(() => {
        child.kill("SIGKILL");
        child.emit("close", null);
      });
      return child;
    });

    const { enrichYoutubeCardSummaries, __resetYoutubeSummaryCliStateForTests } = await import(
      "../../src/discovery/youtube-summary-cli"
    );

    __resetYoutubeSummaryCliStateForTests();

    const card = {
      id: "youtube:abc123",
      kind: "video" as const,
      source: "youtube" as const,
      title: "How to use Codex with GitHub",
      url: "https://www.youtube.com/watch?v=abc123",
      summary: "Practical workflow video",
      recommendationReason: "testing",
      meta: ["SkillHarbor"],
      metrics: {
        publishedAt: "2026-04-01T00:00:00.000Z"
      }
    };

    const [result] = await enrichYoutubeCardSummaries([card], { context: "search" });

    expect(result?.summary).toBe("Practical workflow video");
    expect(spawnMock).toHaveBeenCalled();
  });

  test("returns cards unchanged when summarize emits blank output", async () => {
    let callCount = 0;
    spawnMock.mockImplementation((command: string, args: string[]) => {
      callCount += 1;

      const child = new EventEmitter() as EventEmitter & {
        stdout: EventEmitter & { setEncoding: (encoding: string) => void };
        stderr: EventEmitter & { setEncoding: (encoding: string) => void };
        kill: (signal?: NodeJS.Signals | number) => boolean;
      };
      child.stdout = new EventEmitter() as EventEmitter & {
        setEncoding: (encoding: string) => void;
      };
      child.stderr = new EventEmitter() as EventEmitter & {
        setEncoding: (encoding: string) => void;
      };
      child.stdout.setEncoding = vi.fn();
      child.stderr.setEncoding = vi.fn();
      child.kill = vi.fn(() => true);

      if (callCount === 1) {
        expect(command).toBe("summarize");
        expect(args).toEqual(["--help"]);
        queueMicrotask(() => {
          child.emit("close", 0);
        });
        return child;
      }

      queueMicrotask(() => {
        child.stdout.emit("data", "   \n\t  ");
        child.emit("close", 0);
      });
      return child;
    });

    const { enrichYoutubeCardSummaries, __resetYoutubeSummaryCliStateForTests } = await import(
      "../../src/discovery/youtube-summary-cli"
    );

    __resetYoutubeSummaryCliStateForTests();

    const card = {
      id: "youtube:abc123",
      kind: "video" as const,
      source: "youtube" as const,
      title: "How to use Codex with GitHub",
      url: "https://www.youtube.com/watch?v=abc123",
      summary: "Practical workflow video",
      recommendationReason: "testing",
      meta: ["SkillHarbor"],
      metrics: {
        publishedAt: "2026-04-01T00:00:00.000Z"
      }
    };

    const [result] = await enrichYoutubeCardSummaries([card], { context: "search" });

    expect(result?.summary).toBe("Practical workflow video");
    expect(spawnMock).toHaveBeenCalled();
  });
});
