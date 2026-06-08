import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { HighlightCompositionEditor } from "../../src/ui/youtube/highlight-composition-editor";
import type { YoutubeHighlightTimelineRecord } from "../../src/youtube/types";
import type { YoutubeCompositionPlan } from "../../src/youtube/highlights/composer-types";

afterEach(() => cleanup());

function makeTimeline(): YoutubeHighlightTimelineRecord {
  return {
    id: "tl-001",
    videoId: "vid1",
    profileId: "genre.fps.default",
    transcriptVersion: "sha1-abc",
    items: [
      { candidateId: "c1", title: "Headshot", startMs: 5000, endMs: 10000, enabled: true, order: 0 },
      { candidateId: "c2", title: "Team Fight", startMs: 30000, endMs: 38000, enabled: false, order: 1 }
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

describe("HighlightCompositionEditor", () => {
  test("renders clip titles from timeline", () => {
    render(<HighlightCompositionEditor videoId="vid1" timeline={makeTimeline()} onSave={vi.fn()} />);
    expect(screen.getByDisplayValue("Headshot")).toBeDefined();
    expect(screen.getByDisplayValue("Team Fight")).toBeDefined();
  });

  test("disabled clips are unchecked by default", () => {
    render(<HighlightCompositionEditor videoId="vid1" timeline={makeTimeline()} onSave={vi.fn()} />);
    const checkboxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(checkboxes[0]!.checked).toBe(true);
    expect(checkboxes[1]!.checked).toBe(false);
  });

  test("BGM URL input is rendered", () => {
    render(<HighlightCompositionEditor videoId="vid1" timeline={makeTimeline()} onSave={vi.fn()} />);
    expect(screen.getByLabelText(/bgm url/i)).toBeDefined();
  });

  test("aspect ratio toggle switches between 16:9 and 9:16", () => {
    render(<HighlightCompositionEditor videoId="vid1" timeline={makeTimeline()} onSave={vi.fn()} />);
    const toggle = screen.getByRole("combobox", { name: /aspect ratio/i }) as HTMLSelectElement;
    expect(toggle.value).toBe("16:9");
    fireEvent.change(toggle, { target: { value: "9:16" } });
    expect(toggle.value).toBe("9:16");
  });

  test("export target selector includes youtube and tiktok", () => {
    render(<HighlightCompositionEditor videoId="vid1" timeline={makeTimeline()} onSave={vi.fn()} />);
    const select = screen.getByRole("combobox", { name: /export target/i }) as HTMLSelectElement;
    const options = Array.from(select.options).map((o) => o.value);
    expect(options).toContain("youtube");
    expect(options).toContain("tiktok");
  });

  test("save builds composition plan with enabled clips and calls onSave", async () => {
    const onSave = vi.fn(async (_plan: YoutubeCompositionPlan) => {});
    render(<HighlightCompositionEditor videoId="vid1" timeline={makeTimeline()} onSave={onSave} />);

    fireEvent.click(screen.getByRole("button", { name: /save composition/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));

    const plan = onSave.mock.calls[0]![0] as YoutubeCompositionPlan;
    expect(plan.videoId).toBe("vid1");
    expect(plan.clips).toHaveLength(2);
    expect(plan.renderTarget.format).toBe("mp4");
    expect(plan.aspectRatio).toBe("16:9");
  });

  test("bgm URL is included in audioTracks when provided", async () => {
    const onSave = vi.fn(async (_plan: YoutubeCompositionPlan) => {});
    render(<HighlightCompositionEditor videoId="vid1" timeline={makeTimeline()} onSave={onSave} />);

    fireEvent.change(screen.getByLabelText(/bgm url/i), {
      target: { value: "https://cdn.example.com/bgm.mp3" }
    });
    fireEvent.click(screen.getByRole("button", { name: /save composition/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));

    const plan = onSave.mock.calls[0]![0] as YoutubeCompositionPlan;
    const bgm = plan.audioTracks.find((t) => t.kind === "bgm");
    expect(bgm?.url).toBe("https://cdn.example.com/bgm.mp3");
  });

  test("shows error when save throws", async () => {
    const onSave = vi.fn(async () => { throw new Error("Compose failed"); });
    render(<HighlightCompositionEditor videoId="vid1" timeline={makeTimeline()} onSave={onSave} />);

    fireEvent.click(screen.getByRole("button", { name: /save composition/i }));
    await waitFor(() => screen.getByText("Compose failed"));
  });

  test("renders correctly with null timeline", () => {
    render(<HighlightCompositionEditor videoId="vid1" timeline={null} onSave={vi.fn()} />);
    expect(screen.getByText(/no timeline/i)).toBeDefined();
  });
});
