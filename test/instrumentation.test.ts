import { beforeEach, describe, expect, test, vi } from "vitest";

describe("instrumentation register", () => {
  const originalNextRuntime = process.env.NEXT_RUNTIME;

  beforeEach(() => {
    vi.resetModules();
    if (originalNextRuntime === undefined) {
      delete process.env.NEXT_RUNTIME;
    } else {
      process.env.NEXT_RUNTIME = originalNextRuntime;
    }
  });

  test("register is safe in edge runtime", async () => {
    process.env.NEXT_RUNTIME = "edge";

    const { register } = await import("../instrumentation");
    await register();
  });

  test("register is safe in node runtime", async () => {
    process.env.NEXT_RUNTIME = "nodejs";

    const { register } = await import("../instrumentation");
    await register();
  });
});
