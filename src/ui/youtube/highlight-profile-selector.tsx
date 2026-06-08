"use client";

import React from "react";
import type { HighlightProfile } from "../../youtube/highlights/profile-types";

export type HighlightProfileOption = {
  id: string;
  name: string;
  scope: string;
  genre?: string;
  source: "built-in" | "custom";
};

type Props = {
  profiles: HighlightProfileOption[];
  selectedProfileId: string | null;
  classificationResult?: {
    genre?: string;
    confidence: number;
    reasons: string[];
    recommendedProfileId?: string;
  } | null;
  onSelectProfile: (profileId: string) => void;
};

export function HighlightProfileSelector({
  profiles,
  selectedProfileId,
  classificationResult,
  onSelectProfile
}: Props) {
  return (
    <div>
      {classificationResult && (
        <div>
          <span>
            Detected: {classificationResult.genre ?? "unknown"} (
            {Math.round(classificationResult.confidence * 100)}% confidence)
          </span>
          {classificationResult.reasons.length > 0 && (
            <span> — {classificationResult.reasons.slice(0, 2).join(", ")}</span>
          )}
        </div>
      )}
      <label htmlFor="highlight-profile-select">Profile:</label>
      <select
        id="highlight-profile-select"
        value={selectedProfileId ?? ""}
        onChange={(e) => onSelectProfile(e.target.value)}
      >
        <option value="">Auto-detect</option>
        {profiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} ({p.scope}{p.genre ? ` / ${p.genre}` : ""})
          </option>
        ))}
      </select>
    </div>
  );
}
