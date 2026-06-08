import type { GameGenre, HighlightProfile } from "./profile-types";

export type HighlightProfileResolutionReason =
  | "video-override"
  | "channel-default"
  | "game-profile"
  | "genre-profile"
  | "classifier-recommendation"
  | "generic-game-fallback"
  | "generic-video-fallback";

export type HighlightProfileResolverInput = {
  profiles: HighlightProfile[];
  videoOverrideProfileId?: string;
  channelDefaultProfileId?: string;
  gameTitle?: string;
  genre?: GameGenre;
  classifierRecommendation?: {
    recommendedProfileId?: string;
    confidence: number;
  };
  classifierMinConfidence?: number;
  genericGameFallbackProfileId?: string;
  genericVideoFallbackProfileId?: string;
};

export type HighlightProfileResolution = {
  profile: HighlightProfile;
  reason: HighlightProfileResolutionReason;
};

function findProfileById(profiles: HighlightProfile[], id?: string) {
  return id ? profiles.find((profile) => profile.id === id) : undefined;
}

function findHighestPriority(profiles: HighlightProfile[], predicate: (profile: HighlightProfile) => boolean) {
  return profiles.filter(predicate).sort((left, right) => right.priority - left.priority)[0];
}

export function resolveHighlightProfile(input: HighlightProfileResolverInput): HighlightProfileResolution {
  const videoOverride = findProfileById(input.profiles, input.videoOverrideProfileId);
  if (videoOverride) {
    return {
      profile: videoOverride,
      reason: "video-override"
    };
  }

  const channelDefault = findProfileById(input.profiles, input.channelDefaultProfileId);
  if (channelDefault) {
    return {
      profile: channelDefault,
      reason: "channel-default"
    };
  }

  if (input.gameTitle?.trim()) {
    const normalizedGameTitle = input.gameTitle.trim().toLowerCase();
    const gameProfile = findHighestPriority(
      input.profiles,
      (profile) => profile.scope === "game" && profile.gameTitle?.trim().toLowerCase() === normalizedGameTitle
    );
    if (gameProfile) {
      return {
        profile: gameProfile,
        reason: "game-profile"
      };
    }
  }

  if (input.genre) {
    const genreProfile = findHighestPriority(
      input.profiles,
      (profile) => profile.scope === "genre" && profile.genre === input.genre
    );
    if (genreProfile) {
      return {
        profile: genreProfile,
        reason: "genre-profile"
      };
    }
  }

  const classifierProfile = findProfileById(
    input.profiles,
    input.classifierRecommendation?.recommendedProfileId
  );
  const classifierThreshold =
    classifierProfile?.classificationHints.minConfidence ?? input.classifierMinConfidence ?? 0.72;
  if (classifierProfile && (input.classifierRecommendation?.confidence ?? 0) >= classifierThreshold) {
    return {
      profile: classifierProfile,
      reason: "classifier-recommendation"
    };
  }

  const genericGameFallback = findProfileById(
    input.profiles,
    input.genericGameFallbackProfileId ?? "genre.game.default"
  );
  if (genericGameFallback) {
    return {
      profile: genericGameFallback,
      reason: "generic-game-fallback"
    };
  }

  const genericVideoFallback = findProfileById(
    input.profiles,
    input.genericVideoFallbackProfileId ?? "video.generic.default"
  );
  if (genericVideoFallback) {
    return {
      profile: genericVideoFallback,
      reason: "generic-video-fallback"
    };
  }

  throw new Error("No highlight profile could be resolved");
}
