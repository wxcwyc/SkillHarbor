# VideoOps Low-Cost Event Understanding Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a partitioned, low-cost video event pipeline that fuses technical signals into event candidates, sends only 3-5 frame event groups to a local multimodal LLM stage, and derives global video understanding from validated structured events.

**Architecture:** Extend the existing `AnalysisCoordinator` without changing `/api/video/analyze` or the downstream `VideoPortrait + CreativeBrief` contract. Full media is processed locally in bounded partitions; local event LLM calls receive only selected frame groups, and the global LLM receives only validated event summaries and auxiliary context. CLIP, vector search, LPIPS, and object detection are explicitly out of scope.

**Tech Stack:** TypeScript, Next.js 15, Vitest, FFmpeg/FFprobe, optional Tesseract CLI, existing OpenAI structured JSON provider, existing JSON persistence and VideoOps job progress.

**Design:** `docs/plans/2026-07-22-videoops-low-cost-event-understanding-design.md`

---

## Delivery Rules

- Follow TDD for every task: write a focused failing test, verify the failure, implement the minimum behavior, rerun the focused test, then run the related suite.
- Do not add CLIP, vector databases, OpenCV, LPIPS, or object-detection dependencies.
- Do not change the public request body of `POST /api/video/analyze`.
- Do not expose raw technical signal names as the final VideoPortrait content.
- Preserve existing cache and deterministic degradation behavior, except `requireLlm` must continue refusing a fabricated deterministic portrait.
- Commit each task separately and never include `AGENTS.md` or `123.png`.

## Task 1: Add Partition and Event Contracts

**Files:**
- Modify: `src/video/analysis-types.ts`
- Modify: `src/video/types.ts`
- Modify: `src/video/analysis-store.ts`
- Test: `test/video/types.test.ts`
- Test: `test/video/analysis-store.test.ts`

**Step 1: Write failing normalization and persistence tests**

Add tests proving a bundle can round-trip the following structures and rejects malformed time ranges or missing evidence IDs:

```ts
const partition: VideoAnalysisPartition = {
  id: "partition_1",
  startMs: 0,
  endMs: 300_000,
  overlapBeforeMs: 0,
  overlapAfterMs: 2_000,
  status: "completed",
};

const candidate: VideoEventCandidate = {
  id: "event_candidate_1",
  partitionId: partition.id,
  startMs: 8_500,
  peakMs: 10_000,
  endMs: 12_000,
  score: 0.82,
  signalScores: { motion: 0.9, audio: 0.74 },
  reasons: ["motion", "audio"],
  evidenceIds: ["signal_motion_1", "signal_audio_1"],
};
```

Extend `VideoAnalysisBundle` with optional, backward-compatible fields:

```ts
analysisPartitions?: VideoAnalysisPartition[];
eventCandidates?: VideoEventCandidate[];
localEventObservations?: VideoLocalEventObservation[];
globalUnderstanding?: VideoGlobalUnderstanding;
```

**Step 2: Run tests and verify RED**

Run:

```bash
corepack pnpm vitest run test/video/types.test.ts test/video/analysis-store.test.ts --maxWorkers=1
```

Expected: FAIL because the new types and store normalization do not exist.

**Step 3: Implement minimal types and normalization**

Define:

- `VideoAnalysisPartition`
- `VideoFrameCandidateReason`
- `VideoFrameCandidateScores`
- `VideoEventCandidate`
- `VideoEventFrameRole`
- `VideoEventFrameReference`
- `VideoLocalEventObservation`
- `VideoGlobalUnderstanding`

Keep binary image data out of persisted types. Validate finite times, `startMs < endMs`, `startMs <= peakMs <= endMs`, bounded scores, non-empty IDs, and non-empty evidence for semantic observations.

**Step 4: Verify GREEN**

Run the same focused tests, then:

```bash
corepack pnpm exec tsc --noEmit
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/video/analysis-types.ts src/video/types.ts src/video/analysis-store.ts test/video/types.test.ts test/video/analysis-store.test.ts
git commit -m "feat: add video event analysis contracts"
```

## Task 2: Partition Long Videos at Stable Boundaries

**Files:**
- Create: `src/video/analysis/partitions.ts`
- Test: `test/video/analysis-partitions.test.ts`
- Modify: `src/video/analysis/policy.ts`
- Test: `test/video/analysis-policy.test.ts`

**Step 1: Write failing partition tests**

Cover:

- A 4-minute video produces one partition.
- A 32-minute video produces bounded partitions near 5 minutes and never over 10 minutes.
- A scene boundary within the boundary tolerance is preferred.
- A long-silence end is preferred over an arbitrary time.
- Adjacent partitions include 2 seconds of analysis overlap without changing the canonical ownership range.
- A 3-hour video produces deterministic bounded partitions without creating frame arrays.

Example contract:

```ts
const partitions = buildAnalysisPartitions({
  durationMs: 1_920_000,
  targetDurationMs: 300_000,
  maxDurationMs: 600_000,
  overlapMs: 2_000,
  boundaries: [
    { timestampMs: 298_000, kind: "scene", score: 0.9 },
    { timestampMs: 601_000, kind: "silence", score: 0.8 },
  ],
});
```

**Step 2: Verify RED**

```bash
corepack pnpm vitest run test/video/analysis-partitions.test.ts test/video/analysis-policy.test.ts --maxWorkers=1
```

**Step 3: Implement deterministic partitioning and policy budgets**

Add policy values:

```ts
targetPartitionMs: 300_000;
maxPartitionMs: 600_000;
partitionOverlapMs: 2_000;
maxEventsPerPartition: 6 | 10;
uniformSampleIntervalMs: 5_000 | 2_000;
```

Prefer a high-score boundary within 30 seconds of the target. Enforce monotonic, non-empty ownership ranges and cap the analysis overlap at media boundaries. Replace the global `visualWindowBudget` interpretation with a per-partition event budget while retaining the field during migration.

**Step 4: Verify GREEN**

Run the focused tests and TypeScript check.

**Step 5: Commit**

```bash
git add src/video/analysis/partitions.ts src/video/analysis/policy.ts test/video/analysis-partitions.test.ts test/video/analysis-policy.test.ts
git commit -m "feat: partition long video analysis"
```

## Task 3: Extract Low-Cost Frame Metrics and Optional OCR Changes

**Files:**
- Create: `src/video/analysis/frame-metrics.ts`
- Create: `src/video/analysis/ocr-change.ts`
- Create: `src/video/analysis/tesseract-ocr.ts`
- Modify: `src/video/analysis/visual.ts`
- Test: `test/video/frame-metrics.test.ts`
- Test: `test/video/ocr-change.test.ts`
- Test: `test/video/visual-analysis.test.ts`

**Step 1: Write failing pure metric tests**

Use small deterministic grayscale buffers to verify:

- exact duplicates have zero perceptual change;
- brightness and black-frame ratio are bounded;
- a sharp checker pattern scores above a flat frame;
- temporal difference uses a robust percentile, not only a mean;
- malformed or differently sized buffers are rejected;
- normalized OCR text ignores whitespace/case noise but detects text and bounding-region changes.

Define pure output:

```ts
type FrameTechnicalMetrics = {
  perceptualHash: string;
  brightness: number;
  blackFrameRatio: number;
  sharpness: number;
  temporalDifference?: number;
  qualityScore: number;
};
```

**Step 2: Verify RED**

```bash
corepack pnpm vitest run test/video/frame-metrics.test.ts test/video/ocr-change.test.ts test/video/visual-analysis.test.ts --maxWorkers=1
```

**Step 3: Implement metrics without new image-model dependencies**

Modify the FFmpeg extractor to emit a low-resolution grayscale metric buffer alongside the JPEG. Compute average hash, brightness, black ratio, Laplacian-style sharpness, and adjacent-frame temporal difference in TypeScript. Keep the JPEG at the existing bounded visual-model resolution.

Implement an optional Tesseract CLI adapter:

- Resolve `SKILLHARBOR_TESSERACT_PATH` first, then `tesseract` from PATH.
- Request TSV output so text regions can be compared.
- Return `available:false` when the executable is missing.
- Never fail the entire analysis because OCR is unavailable.
- Do not add an npm OCR package.

Wire configured OCR into `createConfiguredVisualAnalysisService` only when the CLI availability probe succeeds.

**Step 4: Verify GREEN**

Run the focused tests and TypeScript check.

**Step 5: Commit**

```bash
git add src/video/analysis/frame-metrics.ts src/video/analysis/ocr-change.ts src/video/analysis/tesseract-ocr.ts src/video/analysis/visual.ts test/video/frame-metrics.test.ts test/video/ocr-change.test.ts test/video/visual-analysis.test.ts
git commit -m "feat: add low-cost video frame metrics"
```

## Task 4: Build Frame Candidates and Fuse Event Candidates

**Files:**
- Create: `src/video/analysis/event-candidates.ts`
- Modify: `src/video/content-profiles.ts`
- Test: `test/video/event-candidates.test.ts`
- Test: `test/video/content-profiles.test.ts`

**Step 1: Write failing candidate tests**

Cover:

- uniform samples provide coverage but do not outrank real event signals;
- scene, temporal motion, OCR change, audio peak, and ASR keyword signals merge within a configurable neighborhood;
- 15 high-score frames within 500 ms become one event candidate;
- black or badly blurred frames cannot become the representative peak;
- score components are normalized before weighting;
- game weights favor motion/OCR/audio while product weights favor quality/OCR;
- classification changes rerun scoring over the same technical candidates;
- candidates never cross partition ownership bounds.

**Step 2: Verify RED**

```bash
corepack pnpm vitest run test/video/event-candidates.test.ts test/video/content-profiles.test.ts --maxWorkers=1
```

**Step 3: Implement frame recall, temporal fusion, and scoring**

Build `FrameCandidate[]` from:

```text
uniform + sceneChange + temporalDifference + ocrChange + audioPeak + ASR keyword
```

Group signals using temporal distance and overlapping evidence ranges. Use default event padding of 1.5 seconds before and 2 seconds after, clipped to partition/media bounds. Rank with `ContentProfile.slicing.signalWeights`, quality bonus, multi-signal bonus, uniform-only penalty, and duplicate penalty. Keep diagnostic low-score candidates out of the persisted primary candidate list.

**Step 4: Verify GREEN**

Run the focused tests, existing profile tests, and TypeScript check.

**Step 5: Commit**

```bash
git add src/video/analysis/event-candidates.ts src/video/content-profiles.ts test/video/event-candidates.test.ts test/video/content-profiles.test.ts
git commit -m "feat: fuse technical signals into video events"
```

## Task 5: Generate Dynamic 3-5 Frame Event Groups

**Files:**
- Create: `src/video/analysis/event-frame-groups.ts`
- Modify: `src/video/analysis/visual.ts`
- Test: `test/video/event-frame-groups.test.ts`
- Test: `test/video/visual-analysis.test.ts`

**Step 1: Write failing frame-role tests**

Cover:

- a normal event produces `before/peak/after`;
- an event with a result/OCR/audio confirmation produces `before/start/peak/after/confirmation`;
- selected timestamps remain inside the event window;
- media-edge events use fewer distinct frames instead of duplicating timestamps;
- blurry peak frames are replaced by the best nearby high-information frame;
- frame groups preserve evidence IDs and exact timestamps;
- extracted images are attached only in memory and are absent from persisted JSON.

**Step 2: Verify RED**

```bash
corepack pnpm vitest run test/video/event-frame-groups.test.ts test/video/visual-analysis.test.ts --maxWorkers=1
```

**Step 3: Implement role-aware selection**

Replace evenly spaced anonymous `windowTimestamps` with a selector that chooses semantic roles from candidate timestamps and extracts missing exact timestamps through the existing FFmpeg extractor. Add five frames only for multi-signal, high-score, or explicit-result events. Keep three frames as the default.

**Step 4: Verify GREEN**

Run focused tests and TypeScript check.

**Step 5: Commit**

```bash
git add src/video/analysis/event-frame-groups.ts src/video/analysis/visual.ts test/video/event-frame-groups.test.ts test/video/visual-analysis.test.ts
git commit -m "feat: build contextual video event frame groups"
```

## Task 6: Add Local Multimodal Event Understanding

**Files:**
- Create: `src/video/analysis/local-event-understanding.ts`
- Modify: `src/video/analysis/semantic-understanding.ts`
- Test: `test/video/local-event-understanding.test.ts`
- Test: `test/video/semantic-understanding.test.ts`

**Step 1: Write failing local-event tests**

Verify:

- the provider receives only one event group or a bounded small batch, never the media path or full video;
- images remain ordered by frame role and exact timestamp;
- only transcript/ASR segments overlapping the event are included;
- OCR changes and signal scores are labeled as evidence, not facts;
- output must cite supplied evidence IDs and remain inside the candidate time range;
- optional malformed fields are sanitized while invalid time/evidence hard-fails the event;
- one event failure does not discard successful sibling events;
- cache key includes frame hashes, local text evidence, model, and prompt version.

**Step 2: Verify RED**

```bash
corepack pnpm vitest run test/video/local-event-understanding.test.ts test/video/semantic-understanding.test.ts --maxWorkers=1
```

**Step 3: Implement local structured event analysis**

Return `VideoLocalEventObservation` with subject, action, result, uncertainty, event type, value dimensions, recommended uses, confidence, exact range, and evidence IDs. Reuse the existing provider connection and structured JSON requester. Move frame-level visual interpretation into this local stage; keep `semantic-understanding.ts` as validation/shared fallback compatibility during migration.

**Step 4: Verify GREEN**

Run focused tests and TypeScript check.

**Step 5: Commit**

```bash
git add src/video/analysis/local-event-understanding.ts src/video/analysis/semantic-understanding.ts test/video/local-event-understanding.test.ts test/video/semantic-understanding.test.ts
git commit -m "feat: understand video events with local frame groups"
```

## Task 7: Merge Events and Generate Hierarchical Global Understanding

**Files:**
- Create: `src/video/analysis/event-merge.ts`
- Create: `src/video/analysis/global-understanding.ts`
- Test: `test/video/event-merge.test.ts`
- Test: `test/video/global-understanding.test.ts`

**Step 1: Write failing merge and hierarchy tests**

Cover:

- overlap duplicates from adjacent partitions collapse to one event;
- evidence IDs are unioned and remain traceable;
- unrelated neighboring events are not merged merely because their times overlap;
- global LLM input contains no image data, local file path, or full transcript dump;
- auxiliary user/official context is separately labeled and cannot become video evidence;
- large event lists are summarized partition-by-partition and then reduced;
- global failure preserves local events and returns `needs_review` rather than a fabricated portrait.

**Step 2: Verify RED**

```bash
corepack pnpm vitest run test/video/event-merge.test.ts test/video/global-understanding.test.ts --maxWorkers=1
```

**Step 3: Implement deterministic merge plus LLM hierarchy**

Use deterministic overlap, evidence, entity, action, and result checks before asking the global model. The global model consumes validated event records and bounded transcript excerpts. Return theme, content structure, entities, key events, climax, ending, value opportunities, missing context, and risks with event/evidence references.

For oversized inputs:

```text
partition events -> partition summary[] -> global reduction
```

Never resubmit original event images in the global stage.

**Step 4: Verify GREEN**

Run focused tests and TypeScript check.

**Step 5: Commit**

```bash
git add src/video/analysis/event-merge.ts src/video/analysis/global-understanding.ts test/video/event-merge.test.ts test/video/global-understanding.test.ts
git commit -m "feat: derive global understanding from video events"
```

## Task 8: Integrate the Partitioned Pipeline into AnalysisCoordinator

**Files:**
- Modify: `src/video/analysis/coordinator.ts`
- Modify: `src/video/analysis/policy.ts`
- Modify: `src/video/analysis-store.ts`
- Modify: `src/video/job-store.ts`
- Modify: `app/api/video/analyze/route.ts`
- Test: `test/video/analysis-coordinator.test.ts`
- Test: `test/app/video-analysis-routes.test.ts`

**Step 1: Write failing coordinator integration tests**

Verify the ordered stages:

```text
technical_probe
partitioning
transcript_acquisition/asr
technical_event_recall
event_frame_groups
local_event_understanding
event_merge
global_understanding
```

Add tests proving:

- a short video uses one partition;
- a multi-hour fixture duration invokes bounded partition work sequentially;
- per-partition event budgets are enforced;
- technical results are reused when classification or user context changes;
- local event partial failure records the failed partition and continues;
- `requireLlm` fails when neither local nor global LLM produced confirmable semantics;
- persisted bundle and job can resume after an interrupted partition;
- API request/response compatibility is preserved.

**Step 2: Verify RED**

```bash
corepack pnpm vitest run test/video/analysis-coordinator.test.ts test/app/video-analysis-routes.test.ts --maxWorkers=1
```

**Step 3: Integrate application services**

Process partitions with bounded concurrency of one initially. Persist completion after each partition so a restart resumes without repeating completed local LLM calls. Derive stage costs from actual partition/frame/event counts. Continue populating `semanticSegments` from merged validated events for downstream compatibility.

Do not pass `storagePath`, image blobs, or entire transcript text into global understanding.

**Step 4: Verify GREEN**

Run focused tests, all `test/video` tests, and TypeScript check.

**Step 5: Commit**

```bash
git add src/video/analysis/coordinator.ts src/video/analysis/policy.ts src/video/analysis-store.ts src/video/job-store.ts app/api/video/analyze/route.ts test/video/analysis-coordinator.test.ts test/app/video-analysis-routes.test.ts
git commit -m "feat: orchestrate partitioned video event analysis"
```

## Task 9: Present Event-Level Progress and Confirmable Video Information

**Files:**
- Modify: `src/ui/clip/video-analysis-progress.tsx`
- Modify: `src/ui/clip/analysis-panel.tsx`
- Modify: `src/ui/clip/video-portrait-panel.tsx`
- Test: `test/ui/video-analysis-progress.test.tsx`
- Test: `test/ui/video-analysis-panel.test.tsx`
- Test: `test/ui/video-portrait-panel.test.tsx`

**Step 1: Write failing UI tests**

Verify:

- progress shows partition counts and local/global understanding stages;
- logs report human-readable work such as “正在识别 3/8 个候选事件” rather than a raw `sceneChange` list;
- completed analysis displays concrete theme, events, outcomes, uncertainty, evidence source, and missing ranges;
- raw technical signals remain available only in a collapsed diagnostic view;
- partial partition failure is visible and offers analysis retry;
- the existing source preview and workflow navigation remain unchanged.

**Step 2: Verify RED**

```bash
corepack pnpm vitest run test/ui/video-analysis-progress.test.tsx test/ui/video-analysis-panel.test.tsx test/ui/video-portrait-panel.test.tsx --maxWorkers=1
```

**Step 3: Implement minimal UI integration**

Use the existing editor visual system. Do not add a second workspace or expose controls for CLIP/object detection. Show cost-relevant counts and quality degradation without presenting low-level scores as user-facing content.

**Step 4: Verify GREEN**

Run focused UI tests, TypeScript check, and production build.

**Step 5: Commit**

```bash
git add src/ui/clip/video-analysis-progress.tsx src/ui/clip/analysis-panel.tsx src/ui/clip/video-portrait-panel.tsx test/ui/video-analysis-progress.test.tsx test/ui/video-analysis-panel.test.tsx test/ui/video-portrait-panel.test.tsx
git commit -m "feat: show event-level video analysis progress"
```

## Task 10: End-to-End Verification and Documentation Update

**Files:**
- Modify: `docs/plans/2026-07-15-videoops-content-to-campaign-system-design.md`
- Modify: `docs/plans/2026-07-15-videoops-content-to-campaign-implementation-plan.md`
- Create: `test/video/event-analysis-e2e.test.ts`

**Step 1: Add an end-to-end fixture test**

Use injected deterministic technical and LLM adapters to prove:

```text
asset -> partitions -> candidates -> frame groups -> local events
      -> merged events -> global understanding -> VideoPortrait input
```

Assert that no adapter receives a complete video blob and no global request receives images.

**Step 2: Run complete verification**

```bash
corepack pnpm vitest run test/video test/app/video-analysis-routes.test.ts test/ui/video-analysis-progress.test.tsx test/ui/video-analysis-panel.test.tsx test/ui/video-portrait-panel.test.tsx --maxWorkers=1
corepack pnpm exec tsc --noEmit
corepack pnpm build
git diff --check
```

Expected: all scoped tests and checks pass. Record any unrelated repository baseline failures separately.

**Step 3: Perform real media smoke tests**

Run through the existing API with:

- a short local video;
- a 10-30 minute local video;
- a synthetic or fixture-backed multi-hour duration test;
- a video with speech;
- a mostly visual/gameplay video.

Verify partition counts, event budgets, frame counts, cache hits, persisted resume, local events, global understanding, and VideoPortrait input. Never log or print API key values.

**Step 4: Update the parent documents**

Mark the old global 12/20-window description as superseded by this design. Keep the 7 July domain flow unchanged and link this plan as the detailed implementation of multimodal event understanding.

**Step 5: Request code review**

Use `superpowers:requesting-code-review`. Review correctness, evidence trust boundaries, long-video memory behavior, partial retry behavior, and test coverage before final merge.

**Step 6: Commit**

```bash
git add docs/plans/2026-07-15-videoops-content-to-campaign-system-design.md docs/plans/2026-07-15-videoops-content-to-campaign-implementation-plan.md test/video/event-analysis-e2e.test.ts
git commit -m "test: verify low-cost video event pipeline"
```

