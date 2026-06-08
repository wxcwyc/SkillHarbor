export type YoutubeCompositionRenderTarget =
  | { format: "mp4"; width: number; height: number; fps: number }
  | { format: "gif"; width: number; fps: number }
  | { format: "webm"; width: number; height: number; fps: number };

export type YoutubeCompositionCaptionStyle = {
  enabled: boolean;
  lang?: string;
  fontFamily?: string;
  fontSize?: number;
  color?: string;
  position?: "top" | "bottom" | "center";
};

export type YoutubeCompositionTransition = {
  kind: "cut" | "fade" | "dissolve" | "none";
  durationMs?: number;
};

export type YoutubeCompositionVoiceover = {
  text: string;
  provider: "local" | "elevenlabs" | "openai-tts" | "gtts";
  voiceId?: string;
  speedFactor?: number;
};

export type YoutubeCompositionClip = {
  sourceVideoId: string;
  startMs: number;
  endMs: number;
  title?: string;
  voiceover?: YoutubeCompositionVoiceover;
  transition?: YoutubeCompositionTransition;
  captions?: YoutubeCompositionCaptionStyle;
};

export type YoutubeCompositionAudioTrack = {
  kind: "bgm" | "voiceover" | "original";
  url?: string;
  volumeDb?: number;
  fadeInMs?: number;
  fadeOutMs?: number;
};

export type YoutubeCompositionPlan = {
  id: string;
  videoId: string;
  profileId: string;
  timelineId: string;
  clips: YoutubeCompositionClip[];
  audioTracks: YoutubeCompositionAudioTrack[];
  renderTarget: YoutubeCompositionRenderTarget;
  aspectRatio: "16:9" | "9:16" | "1:1" | "4:3";
  exportTarget?: "local" | "youtube" | "tiktok" | "instagram";
  createdAt: string;
};
