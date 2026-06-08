import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

vi.mock("../../src/ui/clip/video-editor", () => ({
  VideoEditor: ({ videoId }: { videoId: string }) => <div>videoId:{videoId}</div>
}));

describe("clip editor page", () => {
  test("decodes encoded local video ids before rendering the editor", async () => {
    const Page = (await import("../../app/clip/[videoId]/page")).default;

    render(
      await Page({
        params: Promise.resolve({ videoId: "local%3Aabc123" }),
        searchParams: Promise.resolve({})
      })
    );

    expect(screen.getByText("videoId:local:abc123")).toBeInTheDocument();
  });
});
