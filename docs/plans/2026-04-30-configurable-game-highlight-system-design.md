# Configurable Game Highlight System Design

## Goal

Build a configurable highlight production system for YouTube videos, with the first implementation phase focused on game videos. The system must support professional profile-based highlight rules, automatic classification when no explicit profile is provided, a generic game fallback only when classification is unreliable, editable highlight timelines, and future video composition with clips, voiceover, transitions, BGM, captions, and export.

## Product Direction

This is not a generic transcript summarizer. It is a video highlight and remix production workflow:

1. Import or analyze a video.
2. Select or infer the video/game type.
3. Resolve a JSON highlight profile.
4. Extract multimodal signals.
5. Generate highlight candidates.
6. Let the user adjust clip ranges and ordering.
7. Persist the edited timeline.
8. Later compose a new video from selected clips and production assets.

The first phase should deliver the configurable game highlight core and a low-cost automatic clipping MVP path. Full production rendering is a later phase, but the data model must not block it.

There are two product layers, both required:

1. **Low-cost automatic clipping MVP**: FFmpeg/Whisper/PySceneDetect/rules produce usable clips cheaply and quickly.
2. **LLM-enhanced configurable highlight platform**: profile-driven rules, optional LLM reranking, explanations, voiceover copy, style variants, timeline editing, and future composition.

The MVP is not disposable. It is the deterministic base layer that the LLM platform refines.

## Design Principles

- JSON profile is the only runtime rule source. UI forms are editors for JSON, not separate business logic.
- Manual configuration wins over automatic classification.
- Automatic classification recommends a profile; it does not silently override explicit user intent.
- Specific game profiles beat genre profiles. Genre profiles beat generic game fallback. Generic game fallback beats generic video fallback.
- Low-confidence classification must be visible and correctable in the UI.
- Highlight detection, timeline editing, and video composition are separate modules.
- Signal extraction is pluggable. Text-only, OCR, audio peaks, HUD, comments, and manual markers should share a common signal interface.
- Rules are the first-pass highlighter. LLMs should refine, rerank, explain, title, and write voiceover for a small candidate set instead of scanning every raw frame/transcript segment by default.
- Emotion analysis is a signal, not the whole product. It should be configurable, replaceable, and weighted per profile.

## Profile Resolution Order

1. Video-level override selected by the user.
2. Project or channel default profile.
3. Specific game profile, for example `game.valorant.default`.
4. Game genre profile, for example `genre.fps.default`.
5. Auto-classifier recommendation when confidence is high enough.
6. Generic game fallback profile.
7. Generic video fallback profile.

If the classifier confidence is below the active profile threshold, the UI should show an explicit confirmation state instead of applying a specialized profile silently.

## Core JSON Profile

```json
{
  "id": "genre.fps.default",
  "name": "FPS 通用高光",
  "scope": "genre",
  "genre": "fps",
  "gameTitle": null,
  "priority": 100,
  "classificationHints": {
    "titleKeywords": ["fps", "valorant", "cs2", "apex", "warzone"],
    "descriptionKeywords": ["ranked", "clutch", "ace", "headshot"],
    "ocrKeywords": ["headshot", "eliminated", "clutch", "victory"],
    "transcriptKeywords": ["clutch", "one tap", "rotate", "push"],
    "minConfidence": 0.72
  },
  "signals": {
    "transcript": 0.2,
    "titleDescription": 0.15,
    "audioPeak": 0.25,
    "silenceBreak": 0.12,
    "sceneChange": 0.15,
    "subtitleDensity": 0.15,
    "emotion": 0.18,
    "ocr": 0.25,
    "hud": 0.35,
    "commentsHeat": 0.15,
    "manualMarkers": 1
  },
  "aiRefine": {
    "enabled": true,
    "topPercent": 20,
    "tasks": ["rerank", "reason", "title", "voiceover"],
    "maxCandidates": 24
  },
  "rules": [
    {
      "id": "multi-kill",
      "label": "连杀",
      "when": {
        "ocrAny": ["double kill", "triple kill", "quadra kill", "ace"],
        "audioPeak": true
      },
      "score": 0.9
    },
    {
      "id": "clutch",
      "label": "残局/反杀",
      "when": {
        "ocrAny": ["clutch", "1v2", "1v3"],
        "transcriptAny": ["clutch", "last player", "one versus"]
      },
      "score": 0.95
    }
  ],
  "output": {
    "targetCount": 8,
    "minClipMs": 8000,
    "maxClipMs": 45000,
    "paddingBeforeMs": 3500,
    "paddingAfterMs": 5000,
    "mergeGapMs": 6000
  }
}
```

The schema should be strict and versioned. Invalid profiles should fail validation before they can become active.

## Low-Cost MVP Pipeline

The low-cost path should be available even when no LLM or premium service is configured:

```text
video input
-> FFmpeg audio extraction and preprocessing
-> YouTube captions or Whisper transcript with timestamps
-> FFmpeg audio peaks and silence breaks
-> PySceneDetect scene cuts
-> periodic frame sampling and OCR
-> profile rule engine scores candidate windows
-> top candidates become an editable timeline
-> FFmpeg/MoviePy-compatible composition plan
```

This path should prioritize speed, repeatability, and cost control. It should generate useful clips without LLM calls.

## LLM Enhancement Pipeline

The LLM path should run after low-cost candidate generation:

```text
top candidate windows
-> LLM rerank
-> LLM reason/title generation
-> optional voiceover script generation
-> optional style variants
-> user timeline review
```

The LLM should receive only candidate snippets and evidence, not the full raw video by default. Profiles control whether LLM refinement is enabled and what tasks it may perform.

## Modules

### `src/youtube/highlights/profiles`

Owns profile schema, default profiles, validation, resolution, and override merging.

Responsibilities:
- Define `HighlightProfile`, `HighlightRule`, `HighlightProfileScope`, and `GameGenre`.
- Validate JSON profile shape.
- Resolve the active profile by precedence.
- Provide built-in fallback profiles for common game genres and generic game fallback.
- Expose pure functions so admin UI and video UI can validate before saving.

### `src/youtube/highlights/classifier`

Recommends game type and profile when no explicit profile is selected.

Inputs:
- Video title and description.
- Transcript snippets.
- OCR keywords from sampled frames.
- Optional channel/project defaults.

Outputs:
- `classification: { genre, gameTitle?, confidence, reasons, recommendedProfileId }`

The classifier should prefer explainable scoring in phase one. LLM classification can be added later, but it must still return reasons and confidence.

### `src/youtube/highlights/signals`

Extracts normalized signal events.

Initial signal extractors:
- `transcript`: timestamped transcript keywords and dense text moments.
- `metadata`: title and description hints.
- `audioPeak`: basic peak windows from the video audio track.
- `silenceBreak`: pauses and post-silence impact windows from FFmpeg `silencedetect`.
- `subtitleDensity`: high words-per-second or high semantic density transcript windows.
- `emotion`: low-cost emotion/affect signals from transcript wording, punctuation, audio intensity, and optional small classifier.
- `sceneChange`: PySceneDetect scene boundaries.
- `frameOcr`: periodic frame sampling plus OCR text.

Later signal extractors:
- `hud`
- `commentsHeat`
- `chatHeat`
- `manualMarkers`

All extractors should emit a common shape:

```ts
type HighlightSignal = {
  kind:
    | "transcript"
    | "metadata"
    | "audioPeak"
    | "silenceBreak"
    | "subtitleDensity"
    | "emotion"
    | "frameOcr"
    | "sceneChange"
    | "hud"
    | "commentsHeat"
    | "manualMarker";
  startMs: number;
  endMs: number;
  score: number;
  text?: string;
  labels?: string[];
  evidence?: Record<string, unknown>;
};
```

Emotion signal examples:
- Text emotion: surprise, frustration, excitement, fear, humor, anger.
- Audio affect: volume spike, sudden rise, sustained high intensity.
- Punctuation/phrase cues: exclamation, question bursts, slang, reaction words.

Emotion analysis must be profile-weighted. For example, horror and reaction videos may weight it heavily; FPS esports may weight it lower than HUD/OCR/audio peaks.

### `src/youtube/highlights/engine`

Combines profile rules and signals into highlight candidates.

Responsibilities:
- Score windows using profile signal weights.
- Apply rule bonuses.
- Use a deterministic first-pass score such as audio peaks, keywords, subtitle density, emotion, scene changes, silence breaks, OCR, HUD, and manual markers.
- Add profile padding.
- Merge nearby highlights according to `mergeGapMs`.
- Respect min/max clip duration.
- Dedupe overlapping candidates.
- Persist raw candidates and final selected timeline separately.
- Select a small candidate set for optional LLM refinement.

The engine must return explainable results:

```ts
type HighlightCandidate = {
  id: string;
  title: string;
  startMs: number;
  endMs: number;
  score: number;
  confidence: number;
  profileId: string;
  reasons: string[];
  signals: HighlightSignal[];
};
```

### `src/youtube/highlights/refiner`

Optionally refines a small candidate set using the configured LLM provider.

Responsibilities:
- Rerank top candidates.
- Generate human-readable reasons.
- Generate titles and social-platform copy.
- Generate voiceover scripts by style.
- Reject low-value candidates.

The refiner must be optional and budgeted by profile settings. It should never be required for the low-cost MVP path.

### `src/youtube/highlights/timeline`

Persists the editable user-facing highlight timeline.

Responsibilities:
- Save generated candidates.
- Save user-edited clip ranges, order, titles, and inclusion state.
- Track source candidate id and manual edits.
- Provide timeline data to the future composer.

### `src/youtube/highlights/composer`

Not implemented in phase one, but contracts should be designed now.

Future responsibilities:
- Select source clips.
- Apply aspect ratio and crop.
- Add captions, BGM, transitions, voiceover, and overlays.
- Render final video.
- Track render jobs and artifacts.

Recommended execution split:
- FFmpeg: source clipping, concat, audio extraction, transcoding, final render.
- MoviePy: timeline orchestration and simple overlays when useful.
- TTS: free/local TTS for normal clips, premium providers such as ElevenLabs only for configured premium/commercial output or selected high-impact moments.
- AI video generators such as Runway/Pika: optional asset generation for missing footage or stylized reenactments, not default clipping.

## Admin UI

The admin UI should manage reusable profiles:

- List profiles by scope, genre, game title, and active status.
- Create/edit JSON profile with schema validation.
- Provide a form-based editor for common fields.
- Preview classifier matching against sample title/description/OCR text.
- Version profiles so old timelines remain explainable.

## Video Detail UI

The video detail page should support per-video operation:

- Show detected classification with confidence and reasons.
- Let the user select a profile or use auto recommendation.
- Show effective profile JSON.
- Generate candidates.
- Show candidate reasons and signals.
- Let the user adjust start/end, title, order, enabled/disabled state.
- Save the timeline.

## Data Model

New persisted entities should be separate from existing `youtube_highlights` records:

- `youtube_highlight_profiles`
- `youtube_highlight_classifications`
- `youtube_highlight_signals`
- `youtube_highlight_candidates`
- `youtube_highlight_timelines`
- Future: `youtube_video_compositions`, `youtube_video_render_jobs`

Existing `youtube_highlights` can remain as a compatibility read model while the new module is introduced.

## Phase One Scope

Phase one should implement:

- JSON profile schema and built-in profiles.
- Admin profile storage and validation.
- Video-level profile selection/override.
- Rule-based classifier for game genre/profile recommendation.
- Transcript and metadata signal extraction.
- YouTube captions first, Whisper fallback contract for missing/poor captions.
- Basic audio peak extraction.
- Basic silence break extraction.
- Basic subtitle density extraction.
- Basic emotion signal extraction.
- Basic PySceneDetect scene-change extraction boundary.
- Basic periodic frame OCR extraction.
- Game-aware highlight engine.
- Optional LLM candidate refinement for top candidates only.
- Editable persisted timeline.
- UI entry points in admin and video detail pages.
- Compatibility adapter so current `生成高光` uses the new engine when possible.

Phase one should not implement:

- Full final video rendering.
- Advanced HUD-specific computer vision.
- Per-game deep integrations.
- Comment heatmaps unless YouTube comment timestamp data is already available.
- Premium TTS/video-generation billing flows.

## Risks

- Game classification can be wrong. Mitigation: confidence threshold and visible user override.
- OCR and audio extraction may require external binaries or server capabilities. Mitigation: optional extractor availability checks and clear fallback.
- Whisper, PySceneDetect, OCR, and media extraction can be operationally heavy. Mitigation: isolate extractor adapters, make availability visible, and keep deterministic text/audio fallback.
- LLM costs can grow if used on full videos. Mitigation: rule-first top-candidate filtering and profile-level budget controls.
- Profiles can become too expressive. Mitigation: strict JSON schema and limited rule operators in phase one.
- UI can become too complex. Mitigation: admin manages global rules; video page only exposes active profile, confidence, candidates, and timeline edits.

## Success Criteria

- A user can define or select a game highlight profile.
- The system can classify a game video or request confirmation when uncertain.
- The system can generate highlight candidates using profile rules and at least transcript, metadata, audio peak, silence break, subtitle density, emotion, scene-change, and frame OCR signals.
- The system can optionally run LLM refinement only over the top candidate set.
- The user can adjust and save the highlight timeline.
- Existing YouTube highlight behavior still works through a compatibility adapter.
