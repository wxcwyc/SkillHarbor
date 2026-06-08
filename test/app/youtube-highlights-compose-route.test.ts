import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockGetLatestTimeline = vi.fn();
const mockUpsertCompositionPlan = vi.fn();
const mockGetLatestCompositionPlan = vi.fn();

vi.mock("../../src/youtube/store", () => ({
  getAnyLatestYoutubeHighlightTimeline: mockGetLatestTimeline
}));

vi.mock("../../src/youtube/highlights/compose-store", () => ({
  upsertCompositionPlan: mockUpsertCompositionPlan,
  getLatestCompositionPlan: mockGetLatestCompositionPlan
}));

const { GET: timelineGET } = await import("../../app/api/youtube/highlights/timeline/route");
const { POST: composePOST } = await import("../../app/api/youtube/highlights/compose/route");

function makeTimeline() {
  return {
    id: "tl-001",
    videoId: "vid1",
    profileId: "genre.fps.default",
    transcriptVersion: "sha1-abc",
    items: [
      { candidateId: "c1", title: "Epic Moment", startMs: 5000, endMs: 10000, enabled: true, order: 0 }
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function makePlan() {
  return {
    id: "plan-001",
    videoId: "vid1",
    profileId: "genre.fps.default",
    timelineId: "tl-001",
    clips: [{ sourceVideoId: "vid1", startMs: 5000, endMs: 10000, title: "Epic Moment" }],
    audioTracks: [{ kind: "bgm" as const, url: "https://cdn.example.com/bgm.mp3", volumeDb: -12 }],
    renderTarget: { format: "mp4" as const, width: 1920, height: 1080, fps: 30 },
    aspectRatio: "16:9" as const,
    exportTarget: "youtube" as const,
    createdAt: new Date().toISOString()
  };
}

beforeEach(() => {
  mockGetLatestTimeline.mockReset();
  mockUpsertCompositionPlan.mockReset();
  mockGetLatestCompositionPlan.mockReset();
});

afterEach(() => vi.restoreAllMocks());

describe("GET /api/youtube/highlights/timeline", () => {
  it("returns timeline for a video", async () => {
    mockGetLatestTimeline.mockResolvedValue(makeTimeline());
    const url = new URL("http://localhost/api/youtube/highlights/timeline?videoId=vid1");
    const res = await timelineGET(new Request(url));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.videoId).toBe("vid1");
    expect(body.items).toHaveLength(1);
  });

  it("returns 404 when no timeline exists", async () => {
    mockGetLatestTimeline.mockResolvedValue(null);
    const url = new URL("http://localhost/api/youtube/highlights/timeline?videoId=unknown");
    const res = await timelineGET(new Request(url));
    expect(res.status).toBe(404);
  });

  it("returns 400 when videoId is missing", async () => {
    const url = new URL("http://localhost/api/youtube/highlights/timeline");
    const res = await timelineGET(new Request(url));
    expect(res.status).toBe(400);
  });
});

describe("POST /api/youtube/highlights/compose", () => {
  it("accepts a valid composition plan and returns id and version", async () => {
    mockUpsertCompositionPlan.mockResolvedValue({ id: "plan-001", version: 1 });
    const res = await composePOST(new Request("http://localhost/api/youtube/highlights/compose", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(makePlan())
    }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe("plan-001");
    expect(body.version).toBe(1);
  });

  it("builds a composition plan from the latest timeline when only videoId is provided", async () => {
    mockGetLatestTimeline.mockResolvedValue(makeTimeline());
    mockUpsertCompositionPlan.mockResolvedValue({ id: "composition:vid1:tl-001", version: 1 });

    const res = await composePOST(new Request("http://localhost/api/youtube/highlights/compose", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ videoId: "vid1" })
    }));

    expect(res.status).toBe(200);
    expect(mockGetLatestTimeline).toHaveBeenCalledWith("vid1");
    expect(mockUpsertCompositionPlan).toHaveBeenCalledWith(
      "vid1",
      expect.objectContaining({
        videoId: "vid1",
        timelineId: "tl-001",
        clips: [expect.objectContaining({ title: "Epic Moment" })]
      })
    );
  });

  it("returns 404 when building from videoId and no timeline exists", async () => {
    mockGetLatestTimeline.mockResolvedValue(null);

    const res = await composePOST(new Request("http://localhost/api/youtube/highlights/compose", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ videoId: "vid1" })
    }));

    expect(res.status).toBe(404);
  });

  it("returns 400 when videoId is missing", async () => {
    const plan = makePlan();
    const { videoId: _, ...withoutVideoId } = plan;
    const res = await composePOST(new Request("http://localhost/api/youtube/highlights/compose", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(withoutVideoId)
    }));
    expect(res.status).toBe(400);
  });

  it("returns 400 when clips are missing", async () => {
    const plan = { ...makePlan(), clips: undefined };
    const res = await composePOST(new Request("http://localhost/api/youtube/highlights/compose", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(plan)
    }));
    expect(res.status).toBe(400);
  });

  it("returns 400 on malformed JSON body", async () => {
    const res = await composePOST(new Request("http://localhost/api/youtube/highlights/compose", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "not json"
    }));
    expect(res.status).toBe(400);
  });
});
