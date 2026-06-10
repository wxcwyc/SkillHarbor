import { describe, expect, test } from "vitest";

describe("video render api route", () => {
  test("returns 422 when a source video cannot be resolved to a local file", async () => {
    const { POST } = await import("../../app/api/video/render/route");

    const response = await POST(
      new Request("http://localhost/api/video/render", {
        method: "POST",
        body: JSON.stringify({
          plan: {
            id: "composition:youtube-demo",
            videoId: "mGnYYWM3Mb0",
            profileId: "youtube.highlights.generated",
            timelineId: "timeline-1",
            clips: [
              {
                sourceVideoId: "mGnYYWM3Mb0",
                startMs: 0,
                endMs: 10_000,
                title: "Demo",
              },
            ],
            audioTracks: [],
            renderTarget: { format: "mp4", width: 1920, height: 1080, fps: 30 },
            aspectRatio: "16:9",
            exportTarget: "local",
            createdAt: "2026-06-09T00:00:00.000Z",
          },
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(422);
    expect(payload.error).toContain("Missing source path");
  });
});
