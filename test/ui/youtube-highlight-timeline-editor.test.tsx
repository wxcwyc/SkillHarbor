import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { HighlightTimelineEditor } from "../../src/ui/youtube/highlight-timeline-editor";
import type { YoutubeHighlightTimelineItem } from "../../src/youtube/types";

afterEach(() => cleanup());

function makeItems(): YoutubeHighlightTimelineItem[] {
  return [
    { candidateId: "c1", title: "Headshot Moment", startMs: 5000, endMs: 10000, enabled: true, order: 0 },
    { candidateId: "c2", title: "Team Fight",      startMs: 30000, endMs: 38000, enabled: true, order: 1 },
    { candidateId: "c3", title: "Hidden Clip",     startMs: 60000, endMs: 65000, enabled: false, order: 2 }
  ];
}

describe("HighlightTimelineEditor", () => {
  test("renders all items in order", () => {
    render(<HighlightTimelineEditor items={makeItems()} onSave={vi.fn()} />);
    expect(screen.getByDisplayValue("Headshot Moment")).toBeDefined();
    expect(screen.getByDisplayValue("Team Fight")).toBeDefined();
    expect(screen.getByDisplayValue("Hidden Clip")).toBeDefined();
  });

  test("user can edit title and save", async () => {
    const onSave = vi.fn(async () => {});
    render(<HighlightTimelineEditor items={makeItems()} onSave={onSave} />);

    const titleInput = screen.getByDisplayValue("Headshot Moment");
    fireEvent.change(titleInput, { target: { value: "Epic Headshot" } });

    fireEvent.click(screen.getByRole("button", { name: /save timeline/i }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    const calls = onSave.mock.calls as unknown as [YoutubeHighlightTimelineItem[]][];
    const saved = calls[0]![0];
    expect(saved[0].title).toBe("Epic Headshot");
  });

  test("user can edit start and end ms", async () => {
    const onSave = vi.fn(async () => {});
    render(<HighlightTimelineEditor items={makeItems()} onSave={onSave} />);

    const startInput = screen.getByLabelText("Start ms for clip 1");
    fireEvent.change(startInput, { target: { value: "4000" } });

    const endInput = screen.getByLabelText("End ms for clip 1");
    fireEvent.change(endInput, { target: { value: "12000" } });

    fireEvent.click(screen.getByRole("button", { name: /save timeline/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));

    const calls = onSave.mock.calls as unknown as [YoutubeHighlightTimelineItem[]][];
    const saved = calls[0]![0];
    expect(saved[0].startMs).toBe(4000);
    expect(saved[0].endMs).toBe(12000);
  });

  test("user can toggle enabled state", async () => {
    const onSave = vi.fn(async () => {});
    render(<HighlightTimelineEditor items={makeItems()} onSave={onSave} />);

    const checkbox = screen.getByLabelText("Enable clip 3");
    fireEvent.click(checkbox);

    fireEvent.click(screen.getByRole("button", { name: /save timeline/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));

    const calls = onSave.mock.calls as unknown as [YoutubeHighlightTimelineItem[]][];
    const saved = calls[0]![0];
    expect(saved[2].enabled).toBe(true);
  });

  test("saves with updated order field matching array position", async () => {
    const onSave = vi.fn(async () => {});
    render(<HighlightTimelineEditor items={makeItems()} onSave={onSave} />);

    fireEvent.click(screen.getByRole("button", { name: /save timeline/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));

    const calls = onSave.mock.calls as unknown as [YoutubeHighlightTimelineItem[]][];
    const saved = calls[0]![0];
    expect(saved[0].order).toBe(0);
    expect(saved[1].order).toBe(1);
    expect(saved[2].order).toBe(2);
  });

  test("preserves source candidate id", async () => {
    const onSave = vi.fn(async () => {});
    render(<HighlightTimelineEditor items={makeItems()} onSave={onSave} />);

    fireEvent.click(screen.getByRole("button", { name: /save timeline/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));

    const calls = onSave.mock.calls as unknown as [YoutubeHighlightTimelineItem[]][];
    const saved = calls[0]![0];
    expect(saved[0].candidateId).toBe("c1");
    expect(saved[1].candidateId).toBe("c2");
  });

  test("shows error message when save fails", async () => {
    const onSave = vi.fn(async () => { throw new Error("Network failure"); });
    render(<HighlightTimelineEditor items={makeItems()} onSave={onSave} />);

    fireEvent.click(screen.getByRole("button", { name: /save timeline/i }));
    await waitFor(() => screen.getByText("Network failure"));
  });
});
