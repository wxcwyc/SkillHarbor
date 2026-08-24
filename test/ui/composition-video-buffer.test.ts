import { describe, expect, it, vi } from "vitest";

import {
  activatePreparedVideo,
  prepareStandbyVideo,
} from "../../src/ui/clip/composition-video-buffer";

function video(overrides: Partial<HTMLVideoElement> = {}) {
  return {
    currentTime: 0,
    muted: false,
    paused: true,
    readyState: HTMLMediaElement.HAVE_FUTURE_DATA,
    seeking: false,
    volume: 1,
    pause: vi.fn(),
    play: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as HTMLVideoElement;
}

describe("composition video buffering", () => {
  it("prepares the hidden player at the next source position without audible playback", () => {
    const standby = video();

    prepareStandbyVideo(standby, 12_500, 0.35);

    expect(standby.currentTime).toBe(12.5);
    expect(standby.muted).toBe(true);
    expect(standby.volume).toBe(0.35);
    expect(standby.pause).toHaveBeenCalledOnce();
  });

  it("switches to a prepared player without seeking the active player", () => {
    const active = video({ currentTime: 8 });
    const standby = video({ currentTime: 12.5, muted: true });

    expect(activatePreparedVideo(active, standby, 12_500, 0.35)).toBe(true);

    expect(active.pause).toHaveBeenCalledOnce();
    expect(active.muted).toBe(true);
    expect(active.currentTime).toBe(8);
    expect(standby.muted).toBe(false);
    expect(standby.volume).toBe(0.35);
    expect(standby.play).toHaveBeenCalledOnce();
  });

  it("keeps the current player active while the standby player is still seeking", () => {
    const active = video();
    const standby = video({ currentTime: 12.5, seeking: true });

    expect(activatePreparedVideo(active, standby, 12_500, 0.35)).toBe(false);
    expect(active.pause).not.toHaveBeenCalled();
    expect(standby.play).not.toHaveBeenCalled();
  });
});
