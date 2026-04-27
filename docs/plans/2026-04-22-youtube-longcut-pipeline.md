# YouTube LongCut Pipeline Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a YouTube-only pipeline that shows low-cost video summaries first, then lazily provides transcript, bilingual switching, fallback translation, and highlight generation with aggressive caching.

**Architecture:** Reuse the existing summarize CLI for list/detail summaries, then add a separate YouTube ingest and transcript pipeline that stores sentence-level transcript data in Mongo. Keep all higher-cost features behind explicit user actions, and always analyze a single source-language transcript while treating translation as a UI-layer enhancement.

**Tech Stack:** Next.js App Router, TypeScript, MongoDB, existing `src/discovery/*` and `src/chat/*` services, Vitest.

---

### Task 1: Audit and freeze the current summary path

**Files:**
- Inspect: `src/discovery/youtube-summary-cli.ts`
- Inspect: `src/discovery/youtube.ts`
- Inspect: `src/discovery/types.ts`
- Test: `test/discovery/youtube-summary-cli.test.ts` (create if missing)

**Step 1: Write the failing test**

Add a test that proves the current YouTube summary path returns cached short summaries and does not attempt transcript/highlight work.

**Step 2: Run test to verify it fails**

Run: `pnpm test -- youtube-summary-cli`
Expected: FAIL because the behavior is not yet pinned in tests.

**Step 3: Write minimal implementation/test harness**

Add only the smallest test scaffolding needed to lock down existing `summarize` CLI behavior and output shaping.

**Step 4: Run test to verify it passes**

Run: `pnpm test -- youtube-summary-cli`
Expected: PASS.

**Step 5: Commit**

Because this directory is not currently a git repo, skip commit and record the skip in progress notes.

---

### Task 2: Add YouTube domain types for transcript analysis

**Files:**
- Create: `src/youtube/types.ts`
- Modify: `src/discovery/types.ts`
- Test: `test/youtube/types.test.ts`

**Step 1: Write the failing test**

Define shape expectations for:
- caption tracks
- raw transcript segments
- sentence-level transcript segments
- transcript status payloads
- highlight records

**Step 2: Run test to verify it fails**

Run: `pnpm test -- youtube/types`
Expected: FAIL because the types and normalizers do not exist.

**Step 3: Write minimal implementation**

Create exact interfaces/types only. Do not add business logic here.

**Step 4: Run test to verify it passes**

Run: `pnpm test -- youtube/types`
Expected: PASS.

**Step 5: Commit**

Skip commit because git is unavailable.

---

### Task 3: Create YouTube persistence helpers

**Files:**
- Create: `src/youtube/store.ts`
- Inspect: existing Mongo connection utilities under `src/**` if present
- Test: `test/youtube/store.test.ts`

**Step 1: Write the failing test**

Write tests for repository methods:
- `getVideoRecord(videoId)`
- `upsertVideoRecord(record)`
- `getTranscript(videoId, lang, version)`
- `upsertTranscript(...)`
- `getHighlightSet(...)`
- `upsertHighlightSet(...)`

Use an in-memory mock around collection methods; do not require a live database in unit tests.

**Step 2: Run test to verify it fails**

Run: `pnpm test -- youtube/store`
Expected: FAIL because the store helpers do not exist.

**Step 3: Write minimal implementation**

Add a small repository wrapper that isolates Mongo collection names and document shaping.

**Step 4: Run test to verify it passes**

Run: `pnpm test -- youtube/store`
Expected: PASS.

**Step 5: Commit**

Skip commit because git is unavailable.

---

### Task 4: Build transcript normalization and sentence merge logic

**Files:**
- Create: `src/youtube/transcript-normalizer.ts`
- Create: `src/youtube/transcript-align.ts`
- Test: `test/youtube/transcript-normalizer.test.ts`
- Test: `test/youtube/transcript-align.test.ts`

**Step 1: Write the failing test**

Cover these cases:
- milliseconds vs seconds normalization
- punctuation-based sentence boundaries
- max sentence length guardrails
- bilingual alignment by time overlap
- missing bilingual match leaves `targetIndex: null`

**Step 2: Run test to verify it fails**

Run: `pnpm test -- youtube/transcript-normalizer`
Expected: FAIL.

**Step 3: Write minimal implementation**

Implement:
- raw segment normalization
- sentence merge rules
- simple time-overlap alignment

Do not add provider-specific fetching here.

**Step 4: Run test to verify it passes**

Run: `pnpm test -- youtube/transcript-normalizer`
Expected: PASS.

**Step 5: Commit**

Skip commit because git is unavailable.

---

### Task 5: Create YouTube ingest service

**Files:**
- Create: `src/youtube/ingest.ts`
- Create: `src/youtube/captions.ts`
- Test: `test/youtube/ingest.test.ts`

**Step 1: Write the failing test**

Mock YouTube metadata and caption-track responses. Verify that ingest:
- extracts `videoId`
- chooses source language according to policy
- detects native Chinese track when available
- persists normalized transcript
- returns transcript status payload

**Step 2: Run test to verify it fails**

Run: `pnpm test -- youtube/ingest`
Expected: FAIL.

**Step 3: Write minimal implementation**

Add only:
- URL → `videoId`
- metadata fetch abstraction
- caption track discovery abstraction
- transcript normalization orchestration
- persistence calls

Do not add ASR fallback in V1 implementation.

**Step 4: Run test to verify it passes**

Run: `pnpm test -- youtube/ingest`
Expected: PASS.

**Step 5: Commit**

Skip commit because git is unavailable.

---

### Task 6: Add transcript APIs

**Files:**
- Create: `app/api/youtube/ingest/route.ts`
- Create: `app/api/youtube/transcript/route.ts`
- Create: `app/api/youtube/transcript/status/route.ts`
- Test: `test/app/api/youtube-ingest.test.ts`
- Test: `test/app/api/youtube-transcript.test.ts`

**Step 1: Write the failing test**

Cover:
- successful ingest
- missing URL / invalid URL
- transcript fetch by `videoId` and `lang`
- status endpoint showing ready / processing / failed

**Step 2: Run test to verify it fails**

Run: `pnpm test -- youtube-ingest youtube-transcript`
Expected: FAIL.

**Step 3: Write minimal implementation**

Wire the API routes to the new ingest/store services. Keep responses small and stable.

**Step 4: Run test to verify it passes**

Run: `pnpm test -- youtube-ingest youtube-transcript`
Expected: PASS.

**Step 5: Commit**

Skip commit because git is unavailable.

---

### Task 7: Expose summary reuse for detail pages

**Files:**
- Create: `src/youtube/summary-service.ts`
- Modify: `src/discovery/youtube-summary-cli.ts`
- Create: `app/api/youtube/summary/route.ts`
- Test: `test/youtube/summary-service.test.ts`

**Step 1: Write the failing test**

Verify that detail-page summary requests:
- reuse existing summary cache when present
- call summarize CLI only when missing
- never trigger transcript/highlight work

**Step 2: Run test to verify it fails**

Run: `pnpm test -- youtube/summary-service`
Expected: FAIL.

**Step 3: Write minimal implementation**

Extract a reusable summary service from current discovery-only summary logic, preserving current env controls and timeouts.

**Step 4: Run test to verify it passes**

Run: `pnpm test -- youtube/summary-service`
Expected: PASS.

**Step 5: Commit**

Skip commit because git is unavailable.

---

### Task 8: Build incremental translation service

**Files:**
- Create: `src/youtube/translation-service.ts`
- Create: `app/api/youtube/translate/route.ts`
- Inspect: `src/llm/provider.ts`, `src/llm/token-usage.ts`, `src/llm/token-budget.ts`
- Test: `test/youtube/translation-service.test.ts`

**Step 1: Write the failing test**

Cover:
- translating specific segment indexes only
- skipping already cached translations
- writing back only newly translated segments
- respecting source/target/transcriptVersion cache keys

**Step 2: Run test to verify it fails**

Run: `pnpm test -- youtube/translation-service`
Expected: FAIL.

**Step 3: Write minimal implementation**

Add a translation service that accepts an array of segment indexes and returns translated segments only. Keep batching simple and deterministic.

**Step 4: Run test to verify it passes**

Run: `pnpm test -- youtube/translation-service`
Expected: PASS.

**Step 5: Commit**

Skip commit because git is unavailable.

---

### Task 9: Build lazy highlight generation

**Files:**
- Create: `src/youtube/highlight-service.ts`
- Create: `app/api/youtube/highlights/route.ts`
- Inspect: `src/llm/summarize.ts`
- Test: `test/youtube/highlight-service.test.ts`

**Step 1: Write the failing test**

Cover:
- chunking transcript into overlapping windows
- limiting candidate count per chunk
- rejecting duplicate highlight ranges
- cache hit returns existing highlights without new model work

**Step 2: Run test to verify it fails**

Run: `pnpm test -- youtube/highlight-service`
Expected: FAIL.

**Step 3: Write minimal implementation**

Implement a transcript-only highlight generator with:
- source-language input only
- stable prompt version constant
- candidate + reduce pipeline
- cache-first behavior

**Step 4: Run test to verify it passes**

Run: `pnpm test -- youtube/highlight-service`
Expected: PASS.

**Step 5: Commit**

Skip commit because git is unavailable.

---

### Task 10: Add a minimal detail-page UI shell

**Files:**
- Create: `app/youtube/[videoId]/page.tsx`
- Create: `src/youtube/client.ts`
- Create: `src/youtube/view-model.ts`
- Test: `test/app/youtube-video-page.test.tsx`

**Step 1: Write the failing test**

Cover first-render behavior:
- shows summary section
- fetches transcript status
- renders source transcript
- shows language switch only when native alt language exists or translation is possible
- does not auto-generate highlights on first paint

**Step 2: Run test to verify it fails**

Run: `pnpm test -- youtube-video-page`
Expected: FAIL.

**Step 3: Write minimal implementation**

Build a simple page with:
- summary block
- transcript list
- language toggle
- “Generate Highlights” button

Do not build advanced clip export UI in V1.

**Step 4: Run test to verify it passes**

Run: `pnpm test -- youtube-video-page`
Expected: PASS.

**Step 5: Commit**

Skip commit because git is unavailable.

---

### Task 11: Add lightweight observability and cost controls

**Files:**
- Create: `src/youtube/metrics.ts`
- Modify: `src/llm/token-usage.ts`
- Test: `test/youtube/metrics.test.ts`

**Step 1: Write the failing test**

Verify counters/log records exist for:
- summary generation
- transcript ingest
- translation misses/hits
- highlight misses/hits

**Step 2: Run test to verify it fails**

Run: `pnpm test -- youtube/metrics`
Expected: FAIL.

**Step 3: Write minimal implementation**

Log enough data to confirm cache effectiveness and token-saving behavior. Do not build a full analytics system.

**Step 4: Run test to verify it passes**

Run: `pnpm test -- youtube/metrics`
Expected: PASS.

**Step 5: Commit**

Skip commit because git is unavailable.

---

### Task 12: End-to-end verification sweep

**Files:**
- Verify all touched files above
- Optional notes: `findings.md`, `progress.md`

**Step 1: Run targeted tests**

Run:
```bash
pnpm test -- youtube-summary-cli youtube/types youtube/store youtube/transcript-normalizer youtube/ingest youtube-summary-service youtube/translation-service youtube/highlight-service youtube-video-page youtube/metrics
```
Expected: PASS.

**Step 2: Run full test suite**

Run:
```bash
pnpm test
```
Expected: PASS.

**Step 3: Run production build**

Run:
```bash
pnpm build
```
Expected: PASS.

**Step 4: Record manual verification checklist**

Verify manually:
- search results still show summaries
- entering a YouTube detail page does not auto-run highlights
- bilingual native tracks switch instantly
- missing Chinese track triggers incremental translation only when requested
- generated highlights are cached and reused on refresh

**Step 5: Commit**

Skip commit because git is unavailable.
