# Configurable Game Highlight System Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build both a low-cost automatic clipping MVP and an LLM-enhanced configurable game-first highlight platform with JSON profiles, automatic classification, multimodal signal extraction, explainable candidates, editable timelines, and future composition contracts.

**Architecture:** Add a new `src/youtube/highlights/` module tree for profiles, classification, signals, rule-first engine, optional LLM refinement, and timeline persistence. Keep the existing `src/youtube/highlight-service.ts` as a compatibility adapter while migrating generation to the new engine. Store profile/classification/signal/candidate/timeline data separately so future video composition can consume edited timelines without coupling to detection internals.

**Tech Stack:** Next.js App Router, React, TypeScript, Vitest, Mongo-backed store with in-memory fake store tests. Optional phase-one media tooling may use FFmpeg, Whisper, PySceneDetect, and OCR adapters, but extractors must fail gracefully when unavailable.

---

### Task 1: Profile Schema and Built-In Game Profiles

**Files:**
- Create: `src/youtube/highlights/profile-types.ts`
- Create: `src/youtube/highlights/profile-schema.ts`
- Create: `src/youtube/highlights/default-profiles.ts`
- Create: `src/youtube/highlights/profile-resolver.ts`
- Test: `test/youtube/highlights/profile-schema.test.ts`
- Test: `test/youtube/highlights/profile-resolver.test.ts`

**Step 1: Write failing schema tests**

Cover:
- Valid FPS genre profile passes.
- Invalid rule operator fails.
- Missing `output` fails.
- Unknown signal key fails.
- Invalid `aiRefine.topPercent` fails.
- `minClipMs > maxClipMs` fails.

Run:

```bash
corepack pnpm exec vitest run test/youtube/highlights/profile-schema.test.ts
```

Expected: FAIL because the module does not exist.

**Step 2: Implement profile types and validation**

Define strict TypeScript types and a runtime validator. Do not add a large dependency unless the repo already uses one. A small hand-written validator is acceptable for phase one.

**Step 3: Add built-in profiles**

Add:
- `genre.fps.default`
- `genre.moba.default`
- `genre.racing.default`
- `genre.rpg.default`
- `genre.horror.default`
- `genre.sandbox.default`
- `genre.game.default`
- `video.generic.default`

Each profile must include classification hints, signal weights, rules, and output settings.

Profiles must support these signal weights:
- `transcript`
- `metadata`
- `audioPeak`
- `silenceBreak`
- `subtitleDensity`
- `emotion`
- `sceneChange`
- `frameOcr`
- `hud`
- `commentsHeat`
- `manualMarkers`

Profiles must support optional `aiRefine` settings:
- `enabled`
- `topPercent`
- `maxCandidates`
- `tasks`: `rerank`, `reason`, `title`, `voiceover`

**Step 4: Implement profile resolution**

Resolution order:
1. Video override.
2. Project/channel default.
3. Specific game profile.
4. Genre profile.
5. Classifier recommendation.
6. Generic game fallback.
7. Generic video fallback.

**Step 5: Run tests**

Run:

```bash
corepack pnpm exec vitest run test/youtube/highlights/profile-schema.test.ts test/youtube/highlights/profile-resolver.test.ts
```

Expected: PASS.

### Task 2: Profile Persistence and Store API

**Files:**
- Modify: `src/youtube/store.ts`
- Modify: `src/youtube/types.ts`
- Test: `test/youtube/store.test.ts`
- Test: `test/youtube/types.test.ts`

**Step 1: Write failing store tests**

Cover:
- Upsert and read a profile by id.
- List active profiles.
- Preserve profile version metadata.
- Reject invalid profile before persistence at service layer.

**Step 2: Add profile record types**

Add `YoutubeHighlightProfileRecord` with:
- `id`
- `profile`
- `version`
- `active`
- `createdAt`
- `updatedAt`

**Step 3: Implement store methods**

Add:
- `upsertYoutubeHighlightProfileRecord`
- `getYoutubeHighlightProfileRecord`
- `listYoutubeHighlightProfileRecords`

**Step 4: Run tests**

Run:

```bash
corepack pnpm exec vitest run test/youtube/store.test.ts test/youtube/types.test.ts
```

Expected: PASS.

### Task 3: Game Classifier

**Files:**
- Create: `src/youtube/highlights/classifier.ts`
- Test: `test/youtube/highlights/classifier.test.ts`

**Step 1: Write failing classifier tests**

Cover:
- FPS title/OCR/transcript hints produce `fps` with reasons.
- MOBA hints produce `moba`.
- Ambiguous hints produce `game` fallback with low confidence.
- Explicit user profile bypasses classifier recommendation.

**Step 2: Implement explainable scoring**

Use profile classification hints:
- title keywords
- description keywords
- transcript keywords
- OCR keywords

Return:

```ts
{
  genre,
  gameTitle,
  confidence,
  recommendedProfileId,
  reasons
}
```

**Step 3: Run tests**

Run:

```bash
corepack pnpm exec vitest run test/youtube/highlights/classifier.test.ts
```

Expected: PASS.

### Task 4: Signal Model and Text/Metadata Extractors

**Files:**
- Create: `src/youtube/highlights/signals/types.ts`
- Create: `src/youtube/highlights/signals/transcript.ts`
- Create: `src/youtube/highlights/signals/metadata.ts`
- Create: `src/youtube/highlights/signals/subtitle-density.ts`
- Test: `test/youtube/highlights/signals.test.ts`

**Step 1: Write failing signal tests**

Cover:
- Transcript extractor emits timestamped keyword windows.
- Metadata extractor emits video-level signals.
- Subtitle density extractor emits high words-per-second windows.
- Scores are normalized to `0..1`.

**Step 2: Implement signal types and extractors**

Use common shape:

```ts
type HighlightSignal = {
  kind:
    | "transcript"
    | "metadata"
    | "subtitleDensity"
    | "audioPeak"
    | "silenceBreak"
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

**Step 3: Run tests**

Run:

```bash
corepack pnpm exec vitest run test/youtube/highlights/signals.test.ts
```

Expected: PASS.

### Task 5: Basic Audio Rhythm Extractors

**Files:**
- Create: `src/youtube/highlights/signals/audio.ts`
- Test: `test/youtube/highlights/audio-signal.test.ts`

**Step 1: Write failing tests with injectable analyzer**

Do not require real media files in unit tests. Inject an analyzer returning amplitude and silence windows and verify conversion to `audioPeak` and `silenceBreak` signals.

**Step 2: Implement extractor boundary**

The extractor should support:
- injected analyzer for tests
- graceful unavailable state when no server media analyzer is configured
- normalized peak windows
- post-silence impact windows

**Step 3: Run tests**

Run:

```bash
corepack pnpm exec vitest run test/youtube/highlights/audio-signal.test.ts
```

Expected: PASS.

### Task 6: Basic Emotion Signal Extractor

**Files:**
- Create: `src/youtube/highlights/signals/emotion.ts`
- Test: `test/youtube/highlights/emotion-signal.test.ts`

**Step 1: Write failing tests**

Cover:
- Surprise/excitement keywords emit emotion signals.
- Punctuation bursts emit emotion signals.
- Audio intensity can raise emotion score when provided as evidence.
- Profile can weight emotion to zero without breaking extraction.

**Step 2: Implement low-cost emotion extraction**

Use deterministic signals first:
- transcript keywords
- punctuation patterns
- reaction phrases
- optional audio intensity evidence

Keep the extractor replaceable by a small model later.

**Step 3: Run tests**

Run:

```bash
corepack pnpm exec vitest run test/youtube/highlights/emotion-signal.test.ts
```

Expected: PASS.

### Task 7: Basic Scene Change Extractor Boundary

**Files:**
- Create: `src/youtube/highlights/signals/scene-change.ts`
- Test: `test/youtube/highlights/scene-change-signal.test.ts`

**Step 1: Write failing tests with injectable detector**

Use injected scene boundaries and verify conversion to `sceneChange` signals.

**Step 2: Implement extractor boundary**

Support:
- injected detector for tests
- optional PySceneDetect adapter boundary
- unavailable result when scene tooling is missing

**Step 3: Run tests**

Run:

```bash
corepack pnpm exec vitest run test/youtube/highlights/scene-change-signal.test.ts
```

Expected: PASS.

### Task 8: Basic Frame OCR Extractor

**Files:**
- Create: `src/youtube/highlights/signals/frame-ocr.ts`
- Test: `test/youtube/highlights/frame-ocr-signal.test.ts`

**Step 1: Write failing tests with injectable sampler/OCR**

Use injected frame sample data:
- timestamp
- OCR text
- confidence

Verify OCR keywords become `frameOcr` signals.

**Step 2: Implement extractor boundary**

The extractor should support:
- injected frame/OCR analyzer for tests
- unavailable result when OCR tooling is missing
- keyword labels and evidence payload

**Step 3: Run tests**

Run:

```bash
corepack pnpm exec vitest run test/youtube/highlights/frame-ocr-signal.test.ts
```

Expected: PASS.

### Task 9: Whisper Fallback Transcript Boundary

**Files:**
- Create: `src/youtube/highlights/signals/whisper-transcript.ts`
- Test: `test/youtube/highlights/whisper-transcript.test.ts`

**Step 1: Write failing tests with injectable transcriber**

Cover:
- Uses YouTube transcript when present.
- Can call injected Whisper transcriber when transcript is missing or explicitly requested.
- Returns unavailable state when no transcriber is configured.

**Step 2: Implement boundary only**

Do not bind directly to a specific paid API in phase one. Define the interface and injectable adapter.

**Step 3: Run tests**

Run:

```bash
corepack pnpm exec vitest run test/youtube/highlights/whisper-transcript.test.ts
```

Expected: PASS.

### Task 10: Profile-Driven Rule-First Highlight Engine

**Files:**
- Create: `src/youtube/highlights/engine.ts`
- Test: `test/youtube/highlights/engine.test.ts`

**Step 1: Write failing engine tests**

Cover:
- FPS profile gives high score to OCR `headshot` plus audio peak.
- MOBA profile gives high score to OCR/transcript `dragon` or `team fight`.
- Horror/reaction profile can weight emotion and silence breaks.
- Generic game fallback still returns explainable candidates.
- Adjacent windows merge using `mergeGapMs`.
- Candidates respect `minClipMs`, `maxClipMs`, and padding.

**Step 2: Implement engine**

Generate `HighlightCandidate` with:
- id
- title
- start/end
- score
- confidence
- profile id
- reasons
- matched signals

**Step 3: Run tests**

Run:

```bash
corepack pnpm exec vitest run test/youtube/highlights/engine.test.ts
```

Expected: PASS.

### Task 11: Optional LLM Candidate Refiner

**Files:**
- Create: `src/youtube/highlights/refiner.ts`
- Test: `test/youtube/highlights/refiner.test.ts`

**Step 1: Write failing refiner tests**

Cover:
- Refiner receives only top candidates, not full transcript/video data.
- Profile `aiRefine.enabled = false` bypasses model work.
- Refiner can rerank, add reasons, add title, and generate voiceover text.
- Model failure returns original candidates with a warning.

**Step 2: Implement refiner boundary**

Use existing provider runtime where possible. The refiner should accept candidate evidence and produce optional enriched fields.

**Step 3: Run tests**

Run:

```bash
corepack pnpm exec vitest run test/youtube/highlights/refiner.test.ts
```

Expected: PASS.

### Task 12: Candidate and Timeline Persistence

**Files:**
- Modify: `src/youtube/store.ts`
- Modify: `src/youtube/types.ts`
- Create: `src/youtube/highlights/timeline.ts`
- Test: `test/youtube/highlights/timeline.test.ts`
- Test: `test/youtube/store.test.ts`

**Step 1: Write failing tests**

Cover:
- Save generated candidates.
- Save edited timeline with changed start/end/title/order/enabled state.
- Preserve source candidate id.
- Read latest timeline for a video/profile/version.

**Step 2: Implement record types**

Add:
- `YoutubeHighlightClassificationRecord`
- `YoutubeHighlightSignalRecord`
- `YoutubeHighlightCandidateRecord`
- `YoutubeHighlightTimelineRecord`

**Step 3: Implement timeline service**

Expose:
- `saveGeneratedCandidates`
- `saveEditedTimeline`
- `getLatestTimeline`

**Step 4: Run tests**

Run:

```bash
corepack pnpm exec vitest run test/youtube/highlights/timeline.test.ts test/youtube/store.test.ts
```

Expected: PASS.

### Task 13: Compatibility Adapter for Current Generate Highlights Button

**Files:**
- Modify: `src/youtube/highlight-service.ts`
- Modify: `src/youtube/api.ts`
- Test: `test/youtube/highlight-service.test.ts`
- Test: `test/app/youtube-highlights.test.ts`

**Step 1: Write failing adapter tests**

Cover:
- Existing `/api/youtube/highlights` returns records compatible with old UI.
- New engine is used when profile resolution succeeds.
- Old local fallback remains available when new engine cannot run.

**Step 2: Implement adapter**

Map new candidates to existing `YoutubeHighlightRecord.items`:
- title
- quote/reason summary
- startMs
- endMs
- confidence

Set `generationSource`:
- `llm` for old AI path when still used
- `profile-engine` if type union is expanded, or preserve compatibility with existing values if not expanding yet

**Step 3: Run tests**

Run:

```bash
corepack pnpm exec vitest run test/youtube/highlight-service.test.ts test/app/youtube-highlights.test.ts
```

Expected: PASS.

### Task 14: Admin Profile API and UI

**Files:**
- Create: `app/api/youtube/highlight-profiles/route.ts`
- Create: `src/ui/youtube/highlight-profile-admin.tsx`
- Modify: `app/admin/model/page.tsx` or create a dedicated admin route if preferred.
- Test: `test/app/youtube-highlight-profiles-route.test.ts`
- Test: `test/app/admin-model-page.test.tsx`

**Step 1: Write failing API tests**

Cover:
- List built-in and stored profiles.
- Create/update custom profile.
- Reject invalid profile JSON.

**Step 2: Implement route**

Support:
- `GET` list profiles.
- `POST` validate and upsert profile.

**Step 3: Implement admin UI**

Show:
- profile list
- active status
- scope/genre/game title
- JSON editor textarea
- validation errors

Keep the UI minimal in phase one.

**Step 4: Run tests**

Run:

```bash
corepack pnpm exec vitest run test/app/youtube-highlight-profiles-route.test.ts test/app/admin-model-page.test.tsx
```

Expected: PASS.

### Task 15: Video Page Profile Selection and Timeline Editing

**Files:**
- Modify: `src/youtube/view-model.ts`
- Modify: `src/youtube/client.ts`
- Modify: `src/ui/youtube/video-workspace.tsx`
- Create: `src/ui/youtube/highlight-profile-selector.tsx`
- Create: `src/ui/youtube/highlight-timeline-editor.tsx`
- Test: `test/app/youtube-video-page.test.tsx`
- Test: `test/ui/youtube-highlight-timeline-editor.test.tsx`

**Step 1: Write failing UI tests**

Cover:
- Page shows detected classification confidence and reasons.
- User can select a profile.
- Generated candidates show reasons/signals.
- User can edit start/end/title and save timeline.

**Step 2: Add client APIs**

Add:
- list profiles
- classify video
- generate profile-based candidates
- save timeline

**Step 3: Implement UI**

Keep UI workflow:
1. Classification/profile row.
2. Generate candidates.
3. Candidate list with reasons.
4. Timeline editor.
5. Save.

**Step 4: Run tests**

Run:

```bash
corepack pnpm exec vitest run test/app/youtube-video-page.test.tsx test/ui/youtube-highlight-timeline-editor.test.tsx
```

Expected: PASS.

### Task 16: Future Composer, TTS, and Asset Contract

**Files:**
- Create: `src/youtube/highlights/composer-types.ts`
- Test: `test/youtube/highlights/composer-types.test.ts`

**Step 1: Write failing contract tests**

Cover:
- Timeline can map into a composition plan.
- Composition plan supports clips, voiceover, BGM, transitions, captions, aspect ratio, export target, and optional generated assets.
- TTS plan supports free/local and premium provider selection.
- FFmpeg/MoviePy execution can be represented without implementing rendering.

**Step 2: Implement types only**

Do not implement rendering yet. Define stable types:
- `YoutubeCompositionPlan`
- `YoutubeCompositionClip`
- `YoutubeCompositionAudioTrack`
- `YoutubeCompositionTransition`
- `YoutubeCompositionCaptionStyle`
- `YoutubeCompositionVoiceover`
- `YoutubeCompositionRenderTarget`

**Step 3: Run tests**

Run:

```bash
corepack pnpm exec vitest run test/youtube/highlights/composer-types.test.ts
```

Expected: PASS.

---

## Execution Order

1. Tasks 1-3 establish profile and classification correctness.
2. Tasks 4-9 create low-cost signal boundaries without coupling to the engine.
3. Task 10 builds the explainable rule-first game highlight engine.
4. Task 11 adds optional LLM refinement only over top candidates.
5. Task 12 persists candidates and editable timelines.
6. Task 13 keeps the current generate button compatible.
7. Tasks 14-15 expose backend and video-page controls.
8. Task 16 locks future composition/TTS/render contracts without implementing rendering.

## Verification Notes

After each task, run its targeted tests and `corepack pnpm exec tsc --noEmit`.

Before claiming the full phase is complete, run:

```bash
corepack pnpm exec vitest run test/youtube/highlights test/youtube/highlight-service.test.ts test/app/youtube-highlights.test.ts test/app/youtube-video-page.test.tsx
corepack pnpm exec tsc --noEmit
```

Do not claim the full repository suite is clean unless known pre-existing failures are also resolved.

## Commit Notes

Do not commit automatically in this workspace. The current repo has existing unrelated dirty changes; commit only if the user explicitly asks.
