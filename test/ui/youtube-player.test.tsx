import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { YoutubePlayer } from "../../src/ui/youtube/youtube-player";

describe("YoutubePlayer", () => {
  test("adds autoplay only when explicitly requested", () => {
    const { rerender } = render(<YoutubePlayer videoId="abc" startAtSec={12} />);
    expect(screen.getByTitle("YouTube player")).not.toHaveAttribute("src", expect.stringContaining("autoplay=1"));
    rerender(<YoutubePlayer videoId="abc" startAtSec={12} autoplay />);
    expect(screen.getByTitle("YouTube player")).toHaveAttribute("src", expect.stringContaining("autoplay=1"));
  });
});
