# YouTube Analysis Completion Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Finish the YouTube analysis workspace so transcript, summary, translation, highlights, export, refresh, and diagnostics behave as one coherent product workflow.

**Architecture:** Keep the current Supadata-first transcript pipeline and LLM runtime chain as the foundation. Make `/api/youtube/analysis` the read model for UI status, add explicit refresh/recompute operations for write paths, and persist enough timing/error metadata for reliable debugging and reruns.

**Tech Stack:** Next.js App Router, React, TypeScript, Vitest, Mongo-backed store with in-memory fake store tests.

---

### Task 1: Analysis Snapshot UI Integration

**Files:**
- Modify: `src/youtube/view-model.ts`
- Modify: `src/ui/youtube/video-workspace.tsx`
- Test: `test/app/youtube-video-page.test.tsx`

**Step 1: Write the failing test**

Add expectations that the YouTube page renders analysis stage status and export links:

```ts
expect(screen.getByText("分析状态")).toBeInTheDocument();
expect(screen.getByText("字幕 ready")).toBeInTheDocument();
expect(screen.getByRole("link", { name: "导出 Markdown" })).toHaveAttribute(
  "href",
  "/api/youtube/analysis/export?videoId=demo123&format=markdown"
);
```

**Step 2: Run test to verify it fails**

Run: `corepack pnpm exec vitest run test/app/youtube-video-page.test.tsx`

Expected: FAIL because the page does not render analysis status/export controls yet.

**Step 3: Write minimal implementation**

Add `analysisSnapshot?: YoutubeAnalysisSnapshot | null` to `YoutubeVideoPageModel`, load it from `getYoutubeAnalysisSnapshot(videoId)` after ingest/status resolution, and render:

```tsx
<Panel title="分析状态">
  <div className="youtube-action-row" aria-label="分析阶段">
    <span className="meta-chip">字幕 {analysis.stages.transcript}</span>
    <span className="meta-chip">概要 {analysis.stages.summary}</span>
    <span className="meta-chip">翻译 {analysis.stages.translation}</span>
    <span className="meta-chip">高光 {analysis.stages.highlights}</span>
  </div>
  <div className="meta-row">
    <a className="meta-chip" href={`/api/youtube/analysis/export?videoId=${model.videoId}&format=markdown`}>
      导出 Markdown
    </a>
    <a className="meta-chip" href={`/api/youtube/analysis/export?videoId=${model.videoId}&format=json`}>
      导出 JSON
    </a>
  </div>
</Panel>
```

**Step 4: Run test to verify it passes**

Run: `corepack pnpm exec vitest run test/app/youtube-video-page.test.tsx`

Expected: PASS.

**Step 5: Commit**

Do not commit unless the user explicitly asks. This workspace has unrelated dirty files.

### Task 2: Refresh/Recompute API

**Files:**
- Create: `app/api/youtube/analysis/refresh/route.ts`
- Modify: `src/youtube/api.ts`
- Modify: `src/youtube/summary-service.ts`
- Modify: `src/youtube/translation-service.ts`
- Modify: `src/youtube/highlight-service.ts`
- Test: `test/app/youtube-analysis-refresh-route.test.ts`
- Test: `test/youtube/summary-service.test.ts`
- Test: `test/youtube/translation-service.test.ts`
- Test: `test/youtube/highlight-service.test.ts`

**Step 1: Write failing route tests**

Cover these cases:

```ts
await POST(new Request("http://localhost/api/youtube/analysis/refresh", {
  method: "POST",
  body: JSON.stringify({ videoId: "demo123", stage: "summary" })
}));
```

Expected behavior:
- `400` when `videoId` or `stage` is missing.
- `400` for unsupported stage.
- `200` with updated snapshot for `transcript`, `summary`, `translation`, `highlights`, and `all`.

**Step 2: Add force options to services**

Add narrowly scoped `force?: boolean` inputs:
- Summary bypasses `summaryCache` and overwrites `youtube_videos.summary`.
- Translation bypasses existing segment cache only for requested indexes and replaces those indexes in the persisted record.
- Highlights bypasses cached highlight record and writes a new record for the current transcript/model/prompt.

**Step 3: Implement refresh orchestration**

Add `refreshYoutubeAnalysis(input)` in `src/youtube/api.ts`:
- `transcript`: call `ingestYoutubeUrl(watchUrl)`.
- `summary`: call forced summary generation.
- `translation`: translate source transcript to `zh-CN` when no native Chinese track exists.
- `highlights`: forced highlight generation.
- `all`: transcript first, then summary/translation/highlights.
- Return `getYoutubeAnalysisSnapshot(videoId)`.

**Step 4: Run tests**

Run: `corepack pnpm exec vitest run test/app/youtube-analysis-refresh-route.test.ts test/youtube/summary-service.test.ts test/youtube/translation-service.test.ts test/youtube/highlight-service.test.ts`

Expected: PASS.

### Task 3: Stale Invalidation Rules

**Files:**
- Modify: `src/youtube/api.ts`
- Modify: `src/youtube/store.ts`
- Test: `test/youtube/analysis-snapshot.test.ts`

**Step 1: Write failing tests**

Create records where summary, translation, and highlights belong to an older `transcriptVersion`.

Expected behavior:
- Snapshot excludes old-version translations/highlights.
- Summary stage reports `stale` when `summary.transcriptVersion !== video.transcriptVersion`.

**Step 2: Implement stage status**

Extend stage status union only if required by existing types. Prefer using `stageDetails.*.message = "stale"` if widening the union causes unnecessary churn.

**Step 3: Run tests**

Run: `corepack pnpm exec vitest run test/youtube/analysis-snapshot.test.ts test/youtube/types.test.ts`

Expected: PASS.

### Task 4: Search Within Video Analysis

**Files:**
- Modify: `src/youtube/store.ts`
- Modify: `src/youtube/api.ts`
- Create: `app/api/youtube/analysis/search/route.ts`
- Test: `test/app/youtube-analysis-search-route.test.ts`
- Test: `test/youtube/store.test.ts`

**Step 1: Write failing tests**

Search `q=agent` should return matched transcript, translated segments, highlight titles/quotes, and summary snippets for a single `videoId`.

**Step 2: Implement simple in-process search**

Use persisted snapshot data first. Do not introduce external search infrastructure.

**Step 3: Run tests**

Run: `corepack pnpm exec vitest run test/app/youtube-analysis-search-route.test.ts test/youtube/store.test.ts`

Expected: PASS.

### Task 5: Quality and Diagnostics

**Files:**
- Modify: `src/youtube/types.ts`
- Modify: `src/youtube/api.ts`
- Modify: `src/youtube/metrics.ts`
- Test: `test/youtube/analysis-snapshot.test.ts`
- Test: `test/youtube/metrics.test.ts`

**Step 1: Write failing tests**

Snapshot should expose simple quality facts:
- transcript segment count
- translation coverage percent
- highlight count
- summary provider/model
- latest error message per stage when available

**Step 2: Implement derived diagnostics**

Compute diagnostics from persisted records. Do not add a new collection unless needed for refresh job history.

**Step 3: Run tests**

Run: `corepack pnpm exec vitest run test/youtube/analysis-snapshot.test.ts test/youtube/metrics.test.ts`

Expected: PASS, except known pre-existing `metrics.test.ts` timeout must be documented if still present.

### Task 6: Async Job Queue Boundary

**Files:**
- Create: `src/youtube/jobs.ts`
- Create: `app/api/youtube/analysis/jobs/route.ts`
- Test: `test/app/youtube-analysis-jobs-route.test.ts`
- Test: `test/youtube/jobs.test.ts`

**Step 1: Write failing tests**

Submitting a refresh job returns a job id immediately, and polling returns stage, status, timestamps, and error.

**Step 2: Implement local durable job records**

Start with persisted job records and synchronous execution behind the route. Do not introduce Redis/BullMQ until concurrent background execution is required.

**Step 3: Run tests**

Run: `corepack pnpm exec vitest run test/app/youtube-analysis-jobs-route.test.ts test/youtube/jobs.test.ts`

Expected: PASS.

---

## Execution Order

1. Task 1 first because it exposes the already-built snapshot/export capability.
2. Task 2 next because refresh is required for reliable user control.
3. Task 3 before search so stale records do not pollute results.
4. Task 4 adds product utility after correctness.
5. Task 5 improves observability.
6. Task 6 only after the synchronous workflow is correct.

## Verification Notes

Use targeted tests for each task plus `corepack pnpm exec tsc --noEmit` after each completed batch. Do not claim the full suite is clean unless the known pre-existing timeout/EPERM failures are also resolved.
