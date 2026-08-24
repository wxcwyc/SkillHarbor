# Direct YouTube Publishing Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a publishing-operations workspace for uploading finished videos and submitting independent single or batch YouTube publication tasks.

**Architecture:** Reuse the existing video asset upload, publication records, job queue, YouTube worker, progress monitor, retry, analytics, and strategy insight pipeline. Direct tasks use an uploaded `VideoAsset` as their media source and create the same `Publication` plus `youtube_upload` job as editor-originated tasks; batch behavior remains bounded client-side submission of independent rows.

**Tech Stack:** Next.js App Router, React 19, TypeScript, CSS Modules, SQLite publishing store, Vitest, Testing Library.

---

### Task 1: Direct publication domain command

**Files:**
- Modify: `src/video/publishing/publication-service.ts`
- Modify: `src/video/publishing/publication-route-service.ts`
- Test: `test/video/publication-service.test.ts`

1. Write failing tests for active connection validation, uploaded MP4 asset validation, normalized metadata, scheduling rules, direct strategy snapshot, and idempotency.
2. Run `npm test -- test/video/publication-service.test.ts` and confirm the new tests fail because `createDirect` is absent.
3. Add the smallest direct command and asset dependency to the existing service.
4. Represent direct publications with the existing publication/job contract and an uploaded video asset media reference, without a new batch model.
5. Re-run the focused test and confirm it passes.

### Task 2: Direct publication API

**Files:**
- Create: `app/api/video/publications/direct/route.ts`
- Test: `test/app/video-direct-publications-route.test.ts`

1. Write failing route tests for valid command forwarding, malformed metadata, invalid schedule input, sanitized response, and service errors.
2. Run the focused test and confirm the route module is missing.
3. Add `POST /api/video/publications/direct` with strict JSON parsing and the existing sanitized response shape.
4. Re-run the focused route test.

### Task 3: Worker media-source resolution

**Files:**
- Modify: `scripts/videoops-worker.ts`
- Create or modify: `src/video/publishing/publication-media.ts`
- Test: `test/video/publication-media.test.ts`

1. Write failing tests that resolve both completed render artifacts and direct uploaded video assets while rejecting missing/non-ready/non-MP4 media.
2. Run the test and verify the direct source case fails.
3. Implement a small shared resolver and use it in the worker upload callback.
4. Re-run the focused test and existing publishing worker tests.

### Task 4: Publishing task matrix UI

**Files:**
- Create: `src/ui/clip/direct-publication-workspace.tsx`
- Create: `src/ui/clip/direct-publication-workspace.module.css`
- Create: `app/clip/publications/new/page.tsx`
- Modify: `src/ui/clip/publishing-workspace-tabs.tsx`
- Test: `test/ui/direct-publication-workspace.test.tsx`

1. Write failing interaction tests for loading active channels, applying channel defaults, uploading multiple files, editing rows, copying a row to another channel, batch settings, immediate/future validation, independent submissions, and row-level errors.
2. Run the focused UI test and confirm the component is missing.
3. Build the operations-style task matrix with responsive layout, accessible labels, upload state, row state, and bounded independent submission.
4. Add the `内容发布` workspace tab and page route.
5. Re-run the focused UI test.

### Task 5: Regression verification

**Files:**
- Modify only tests directly affected by the new optional direct source behavior.

1. Run focused publishing and UI tests.
2. Run `npx tsc --noEmit`.
3. Run `npm test` if focused checks pass.
4. Inspect the final diff for unrelated changes and ensure existing user edits remain intact.

