import { describe, expect, it } from "vitest";
import type {
  YoutubeCompositionPlan,
  YoutubeCompositionClip,
  YoutubeCompositionAudioTrack,
  YoutubeCompositionVoiceover,
  YoutubeCompositionTransition,
  YoutubeCompositionCaptionStyle,
  YoutubeCompositionRenderTarget
} from "../../../src/youtube/highlights/composer-types";

describe("composer types contract", () => {
  it("can construct a valid composition plan with clips, voiceover, BGM, transitions, and captions", () => {
    const renderTarget: YoutubeCompositionRenderTarget = {
      format: "mp4",
      width: 1920,
      height: 1080,
      fps: 30
    };

    const transition: YoutubeCompositionTransition = {
      kind: "fade",
      durationMs: 500
    };

    const captions: YoutubeCompositionCaptionStyle = {
      enabled: true,
      lang: "en",
      fontFamily: "Arial",
      fontSize: 24,
      color: "#ffffff",
      position: "bottom"
    };

    const voiceover: YoutubeCompositionVoiceover = {
      text: "And he gets the headshot!",
      provider: "elevenlabs",
      voiceId: "voice-123",
      speedFactor: 1.1
    };

    const clip: YoutubeCompositionClip = {
      sourceVideoId: "dQw4w9WgXcQ",
      startMs: 5000,
      endMs: 10000,
      title: "Epic Headshot",
      voiceover,
      transition,
      captions
    };

    const bgm: YoutubeCompositionAudioTrack = {
      kind: "bgm",
      url: "https://cdn.example.com/bgm.mp3",
      volumeDb: -12,
      fadeInMs: 1000,
      fadeOutMs: 2000
    };

    const plan: YoutubeCompositionPlan = {
      id: "plan-001",
      videoId: "dQw4w9WgXcQ",
      profileId: "genre.fps.default",
      timelineId: "timeline-001",
      clips: [clip],
      audioTracks: [bgm],
      renderTarget,
      aspectRatio: "16:9",
      exportTarget: "youtube",
      createdAt: new Date().toISOString()
    };

    expect(plan.clips).toHaveLength(1);
    expect(plan.audioTracks).toHaveLength(1);
    expect(plan.renderTarget.format).toBe("mp4");
    expect(plan.aspectRatio).toBe("16:9");
    expect(plan.exportTarget).toBe("youtube");
  });

  it("TTS plan supports free/local and premium provider selection", () => {
    const local: YoutubeCompositionVoiceover = {
      text: "Check this out!",
      provider: "local"
    };
    const premium: YoutubeCompositionVoiceover = {
      text: "Check this out!",
      provider: "openai-tts",
      voiceId: "alloy"
    };

    expect(local.provider).toBe("local");
    expect(premium.provider).toBe("openai-tts");
  });

  it("supports 9:16 aspect ratio for vertical export", () => {
    const plan: YoutubeCompositionPlan = {
      id: "plan-vertical",
      videoId: "abc123",
      profileId: "genre.fps.default",
      timelineId: "tl-001",
      clips: [],
      audioTracks: [],
      renderTarget: { format: "mp4", width: 1080, height: 1920, fps: 60 },
      aspectRatio: "9:16",
      exportTarget: "tiktok",
      createdAt: new Date().toISOString()
    };

    expect(plan.aspectRatio).toBe("9:16");
    expect(plan.exportTarget).toBe("tiktok");
  });

  it("supports cut transition with no duration", () => {
    const cut: YoutubeCompositionTransition = { kind: "cut" };
    expect(cut.kind).toBe("cut");
    expect(cut.durationMs).toBeUndefined();
  });

  it("supports GIF render target without height", () => {
    const gif: YoutubeCompositionRenderTarget = { format: "gif", width: 480, fps: 15 };
    expect(gif.format).toBe("gif");
  });

  it("audio tracks support original, bgm, and voiceover kinds", () => {
    const kinds: YoutubeCompositionAudioTrack["kind"][] = ["original", "bgm", "voiceover"];
    for (const kind of kinds) {
      const track: YoutubeCompositionAudioTrack = { kind };
      expect(track.kind).toBe(kind);
    }
  });
});
