import { beforeEach, describe, expect, test, vi } from "vitest";

const listYoutubeHighlightProfileRecordsMock = vi.hoisted(() => vi.fn());
const upsertYoutubeHighlightProfileRecordMock = vi.hoisted(() => vi.fn());

vi.mock("../../src/youtube/store", () => ({
  listYoutubeHighlightProfileRecords: listYoutubeHighlightProfileRecordsMock,
  upsertYoutubeHighlightProfileRecord: upsertYoutubeHighlightProfileRecordMock
}));

beforeEach(() => {
  vi.clearAllMocks();
  listYoutubeHighlightProfileRecordsMock.mockResolvedValue([]);
  upsertYoutubeHighlightProfileRecordMock.mockImplementation(async (r: unknown) => r);
});

function makeValidProfile(id = "test.fps.custom") {
  return {
    id,
    name: "Test FPS Custom",
    scope: "genre",
    genre: "fps",
    priority: 100,
    classificationHints: { titleKeywords: ["fps"] },
    signals: { frameOcr: 0.9, audioPeak: 0.8 },
    rules: [
      { id: "headshot", label: "Headshot", when: { ocrAny: ["headshot"] }, score: 0.9 }
    ],
    output: {
      targetCount: 5,
      minClipMs: 5000,
      maxClipMs: 45000,
      paddingBeforeMs: 2000,
      paddingAfterMs: 2000,
      mergeGapMs: 4000
    }
  };
}

describe("highlight profiles API route", () => {
  test("GET lists built-in and stored profiles", async () => {
    const { GET } = await import("../../app/api/youtube/highlight-profiles/route");
    const response = await GET();
    expect(response.status).toBe(200);
    const data = await response.json() as { profiles: unknown[] };
    expect(Array.isArray(data.profiles)).toBe(true);
    expect(data.profiles.length).toBeGreaterThan(0);
  });

  test("GET merges stored profiles and does not duplicate built-in IDs", async () => {
    const { GET } = await import("../../app/api/youtube/highlight-profiles/route");
    const first = await GET();
    const data = await first.json() as { profiles: Array<{ id: string }> };
    const ids = data.profiles.map((p) => p.id);
    const uniqueIds = new Set(ids);
    expect(ids.length).toBe(uniqueIds.size);
  });

  test("POST validates and upserts a valid profile", async () => {
    const { POST } = await import("../../app/api/youtube/highlight-profiles/route");
    const profile = makeValidProfile();

    const response = await POST(
      new Request("http://localhost/api/youtube/highlight-profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile, active: true })
      })
    );

    expect(response.status).toBe(200);
    expect(upsertYoutubeHighlightProfileRecordMock).toHaveBeenCalledTimes(1);
    const saved = upsertYoutubeHighlightProfileRecordMock.mock.calls[0]?.[0] as { profile: unknown; version: number };
    expect(saved.version).toBe(1);
  });

  test("POST rejects invalid profile JSON with 422", async () => {
    const { POST } = await import("../../app/api/youtube/highlight-profiles/route");
    const badProfile = { id: "", name: "" };

    const response = await POST(
      new Request("http://localhost/api/youtube/highlight-profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: badProfile })
      })
    );

    expect(response.status).toBe(422);
    const data = await response.json() as { error: string; details: string[] };
    expect(data.error).toBe("Invalid profile");
    expect(Array.isArray(data.details)).toBe(true);
    expect(upsertYoutubeHighlightProfileRecordMock).not.toHaveBeenCalled();
  });

  test("POST increments version for existing profile", async () => {
    const existingId = "test.fps.custom";
    listYoutubeHighlightProfileRecordsMock.mockResolvedValue([
      {
        id: existingId,
        profile: makeValidProfile(existingId),
        version: 3,
        active: true,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z"
      }
    ]);

    const { POST } = await import("../../app/api/youtube/highlight-profiles/route");
    const response = await POST(
      new Request("http://localhost/api/youtube/highlight-profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: makeValidProfile(existingId) })
      })
    );

    expect(response.status).toBe(200);
    const saved = upsertYoutubeHighlightProfileRecordMock.mock.calls[0]?.[0] as { version: number; createdAt: string };
    expect(saved.version).toBe(4);
    expect(saved.createdAt).toBe("2026-01-01T00:00:00.000Z");
  });
});
