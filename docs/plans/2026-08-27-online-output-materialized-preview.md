# Online Output Materialized Preview Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make online output-plan thumbnails, edit previews, and publication cards use already-materialized local segments while preserving local-upload behavior.

**Architecture:** Carry each clip's existing `materializedSegmentId` into preview view models. Resolve source-range metadata through a narrow read-only API, then map source timeline positions to segment-local playback positions. Keep the current source-player path unchanged for clips without a materialized segment.

**Tech Stack:** Next.js App Router, React, TypeScript, Vitest, Testing Library

---

### Task 1: Materialized segment metadata contract

**Files:**
- Create: `app/api/video/materialized-segments/[segmentId]/metadata/route.ts`
- Create: `test/app/video-materialized-segment-metadata-route.test.ts`

**Step 1: Write the failing tests**

Cover a ready segment response containing `id`, `sourceAssetId`, `sourceStartMs`, `sourceEndMs`, `durationMs`, `playbackUrl`, and `thumbnailUrl`; reject missing or non-ready segments.

**Step 2: Verify RED**

Run: `npx vitest run test/app/video-materialized-segment-metadata-route.test.ts`

Expected: FAIL because the route does not exist.

**Step 3: Implement the minimal route**

Read the segment with `getMaterializedSegment`, return only browser-safe metadata, and never expose `storagePath`.

**Step 4: Verify GREEN**

Run: `npx vitest run test/app/video-materialized-segment-metadata-route.test.ts`

Expected: PASS.

### Task 2: Output-card thumbnails

**Files:**
- Modify: `src/ui/clip/output-preview-strip.tsx`
- Modify: `src/ui/clip/video-editor.tsx`
- Test: `test/ui/output-preview-strip.test.tsx`

**Step 1: Write the failing tests**

Assert that a supplied `thumbnailUrl` is rendered for online plans and rendered-output cards, while items without it keep the `assetId + timestampMs` fallback.

**Step 2: Verify RED**

Run: `npx vitest run test/ui/output-preview-strip.test.tsx`

Expected: FAIL because `OutputPreviewItem` has no thumbnail override.

**Step 3: Implement the minimal view-model change**

Add optional `thumbnailUrl`, populate it from the first clip's `materializedSegmentId`, and prefer it in the image element.

**Step 4: Verify GREEN**

Run: `npx vitest run test/ui/output-preview-strip.test.tsx`

Expected: PASS.

### Task 3: Materialized composition mapping

**Files:**
- Modify: `src/video/output-plan/composition.ts`
- Test: `test/video/output-composition.test.ts`

**Step 1: Write the failing tests**

Assert that composition segments retain `materializedSegmentId`, and that a helper maps source time to segment-local time using `sourceStartMs` metadata.

**Step 2: Verify RED**

Run: `npx vitest run test/video/output-composition.test.ts`

Expected: FAIL because composition currently drops materialized identity.

**Step 3: Implement the minimal mapping**

Preserve the optional segment ID and add a pure bounded local-time conversion helper.

**Step 4: Verify GREEN**

Run: `npx vitest run test/video/output-composition.test.ts`

Expected: PASS.

### Task 4: Online edit preview playback

**Files:**
- Modify: `src/ui/clip/video-editor.tsx`
- Modify: `src/ui/clip/video-preview.tsx` only if separate active source binding is required
- Test: `test/ui/video-editor.test.tsx`

**Step 1: Write the failing tests**

Load an online OutputPlan with two materialized clips. Assert that selecting or starting the plan requests segment metadata, renders the materialized media URL, starts at the correct local offset, and advances to the next segment URL. Keep a local-upload assertion on the existing asset preview.

**Step 2: Verify RED**

Run: `npx vitest run test/ui/video-editor.test.tsx -t "materialized output preview"`

Expected: FAIL because the editor seeks the original source player.

**Step 3: Implement the minimal online branch**

Resolve metadata for active clip IDs, use segment-local time for online playback, and retain the existing composition player for clips without a materialized ID.

**Step 4: Verify GREEN**

Run: `npx vitest run test/ui/video-editor.test.tsx -t "materialized output preview"`

Expected: PASS.

### Task 5: Regression verification and commit

**Files:**
- Verify all files above

**Step 1: Run focused regression**

Run: `npx vitest run test/app/video-materialized-segment-metadata-route.test.ts test/ui/output-preview-strip.test.tsx test/video/output-composition.test.ts test/ui/video-editor.test.tsx test/ui/video-slice-panel.test.tsx test/ui/brief-panel.test.tsx`

Expected: PASS.

**Step 2: Run type checking**

Run: `npx tsc --noEmit`

Expected: exit 0.

**Step 3: Check change boundaries**

Run: `git diff --check && git status --short`

Expected: only planned implementation files plus the user's pre-existing staged files.

**Step 4: Commit**

Commit implementation files only with a Chinese message; do not include `AGENTS.md`, `docs/plans/online-video-segment-materialization.md`, or `docs/在线视频的方案建议.md`.

