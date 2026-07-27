import { afterEach, describe, expect, test, vi } from "vitest";

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.OPENAI_API_KEY;
});

describe("video voiceover preview API", () => {
  test("returns playable audio for a validated AI voice preview", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(Buffer.from("preview-audio"), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      }),
    );
    const route = await import("../../app/api/video/voiceover-preview/route");

    const response = await route.POST(new Request("http://localhost/api/video/voiceover-preview", {
      method: "POST",
      body: JSON.stringify({
        text: "这是一段解说字幕试听。",
        language: "zh-CN",
        voice: "coral",
        speed: 1.08,
      }),
    }));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/mpeg");
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe("preview-audio");
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/audio/speech"), expect.objectContaining({
      method: "POST",
    }));
  });

  test("rejects unsupported voice settings before calling the provider", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const route = await import("../../app/api/video/voiceover-preview/route");

    const response = await route.POST(new Request("http://localhost/api/video/voiceover-preview", {
      method: "POST",
      body: JSON.stringify({ text: "试听", language: "zh-CN", voice: "../../bad", speed: 5 }),
    }));

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
