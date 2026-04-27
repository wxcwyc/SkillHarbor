# YouTube Analysis Workspace Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace direct YouTube outbound links with a longcut-style in-app video analysis page that auto-ingests transcript data, shows real summaries without requiring summarize CLI, and supports player/transcript/highlight interactions with vLLM/Ollama/OpenAI-auth enhancement paths.

**Architecture:** Keep the existing `src/youtube/*` transcript, translation, highlight, and store layers as the data backbone, then add a new workspace UI on `/youtube/[videoId]`. Move summary/highlight/translation orchestration behind a single YouTube inference layer with priority `vLLM -> Ollama -> OpenAI auth -> local fallback`, and keep transcript ingest automatic while highlight generation remains explicit.

**Tech Stack:** Next.js App Router, React 19, TypeScript, existing `src/youtube/*` services, existing `src/llm/*` auth/provider layer, Vitest, Testing Library.

---

### Task 1: Route all YouTube cards to the in-app workspace

**Files:**
- Create: `src/youtube/routes.ts`
- Modify: `src/ui/home/home-view.tsx`
- Modify: `src/ui/search/search-view.tsx`
- Modify: `src/ui/item-detail/item-detail-view.tsx`
- Test: `test/app/home-page.test.tsx`
- Test: `test/app/pages.test.tsx`
- Test: `test/app/item-detail-page.test.tsx`

**Step 1: Write the failing tests**

Add/adjust tests that prove YouTube cards now link to `/youtube/[videoId]` instead of the external YouTube URL.

**Step 2: Run tests to verify they fail**

Run: `corepack pnpm exec vitest run test/app/home-page.test.tsx test/app/pages.test.tsx test/app/item-detail-page.test.tsx`
Expected: FAIL because YouTube cards still point to external URLs.

**Step 3: Write minimal implementation**

Add a tiny helper in `src/youtube/routes.ts` that extracts `videoId` from a YouTube URL and returns the internal workspace href. Update the three UI entry points to use it only for YouTube cards.

**Step 4: Run tests to verify they pass**

Run: `corepack pnpm exec vitest run test/app/home-page.test.tsx test/app/pages.test.tsx test/app/item-detail-page.test.tsx`
Expected: PASS.

**Step 5: Commit**

Skip commit if git is unavailable; otherwise commit only the route-link changes.

---

### Task 2: Auto-ingest transcript state when the workspace opens

**Files:**
- Modify: `src/youtube/api.ts`
- Modify: `src/youtube/client.ts`
- Modify: `src/youtube/view-model.ts`
- Modify: `app/youtube/[videoId]/page.tsx`
- Test: `test/app/youtube-video-page.test.tsx`

**Step 1: Write the failing test**

Add a test proving that when `/youtube/[videoId]` loads without a ready transcript record, the page triggers ingest, waits for transcript-ready state, and then renders transcript content/status.

**Step 2: Run test to verify it fails**

Run: `corepack pnpm exec vitest run test/app/youtube-video-page.test.tsx`
Expected: FAIL because the page currently only reads status and does not auto-ingest.

**Step 3: Write minimal implementation**

Wire `src/youtube/api.ts` to a real ingest path, then update the workspace view-model loader to call ingest on first entry when status is missing/not ready and re-read the status/transcript after ingest.

**Step 4: Run test to verify it passes**

Run: `corepack pnpm exec vitest run test/app/youtube-video-page.test.tsx`
Expected: PASS.

**Step 5: Commit**

Skip commit if git is unavailable.

---

### Task 3: Add a summarize-CLI-free local transcript summary path

**Files:**
- Create: `src/youtube/local-summary.ts`
- Modify: `src/youtube/summary-service.ts`
- Modify: `src/youtube/view-model.ts`
- Test: `test/youtube/local-summary.test.ts`
- Test: `test/youtube/summary-service.test.ts`

**Step 1: Write the failing tests**

Add tests that prove:
- transcript segments can generate a content-based local summary without any external model
- the summary service prefers transcript-based local summary when no model runtime is available
- metadata fallback is still used when transcript is unavailable

**Step 2: Run tests to verify they fail**

Run: `corepack pnpm exec vitest run test/youtube/local-summary.test.ts test/youtube/summary-service.test.ts`
Expected: FAIL because no transcript-based local summary module exists yet.

**Step 3: Write minimal implementation**

Implement a deterministic extractive summarizer over transcript segments: merge/clean sentences, score them, select representative lines, and shape compact Chinese output. Update summary-service to use transcript-aware local summary before metadata fallback.

**Step 4: Run tests to verify they pass**

Run: `corepack pnpm exec vitest run test/youtube/local-summary.test.ts test/youtube/summary-service.test.ts`
Expected: PASS.

**Step 5: Commit**

Skip commit if git is unavailable.

---

### Task 4: Add a unified YouTube inference runtime for vLLM, Ollama, and OpenAI auth

**Files:**
- Create: `src/youtube/inference.ts`
- Modify: `src/llm/provider.ts`
- Modify: `src/youtube/translation-service.ts`
- Modify: `src/youtube/highlight-service.ts`
- Modify: `src/youtube/summary-service.ts`
- Test: `test/youtube/inference.test.ts`
- Test: `test/youtube/translation-service.test.ts`
- Test: `test/youtube/highlight-service.test.ts`
- Test: `test/youtube/summary-service.test.ts`

**Step 1: Write the failing tests**

Add tests for provider selection and fallback order:
- prefer vLLM when configured and healthy
- else fall back to Ollama
- else fall back to OpenAI auth/provider
- else return local fallback behavior

**Step 2: Run tests to verify they fail**

Run: `corepack pnpm exec vitest run test/youtube/inference.test.ts test/youtube/translation-service.test.ts test/youtube/highlight-service.test.ts test/youtube/summary-service.test.ts`
Expected: FAIL because the unified inference runtime does not exist.

**Step 3: Write minimal implementation**

Create one orchestration module that exposes summary/highlight/translation calls and centralizes backend preference order. Reuse the existing provider layer for OpenAI-auth-backed requests; keep vLLM/Ollama adapters minimal and request-shape compatible.

**Step 4: Run tests to verify they pass**

Run: `corepack pnpm exec vitest run test/youtube/inference.test.ts test/youtube/translation-service.test.ts test/youtube/highlight-service.test.ts test/youtube/summary-service.test.ts`
Expected: PASS.

**Step 5: Commit**

Skip commit if git is unavailable.

---

### Task 5: Build the client workspace shell with embedded YouTube player

**Files:**
- Create: `src/ui/youtube/youtube-player.tsx`
- Create: `src/ui/youtube/video-workspace.tsx`
- Modify: `app/youtube/[videoId]/page.tsx`
- Modify: `app/globals.css`
- Test: `test/app/youtube-video-page.test.tsx`

**Step 1: Write the failing test**

Add a page test that proves the workspace renders an embedded player region plus the existing summary/transcript shell.

**Step 2: Run test to verify it fails**

Run: `corepack pnpm exec vitest run test/app/youtube-video-page.test.tsx`
Expected: FAIL because the page is still a static server-only shell without a player workspace.

**Step 3: Write minimal implementation**

Create a client workspace wrapper and a minimal iframe-based YouTube player component that supports controlled seeks and time updates. Keep styles within the existing visual system instead of introducing a second art direction.

**Step 4: Run test to verify it passes**

Run: `corepack pnpm exec vitest run test/app/youtube-video-page.test.tsx`
Expected: PASS.

**Step 5: Commit**

Skip commit if git is unavailable.

---

### Task 6: Add transcript viewer interactions and playback sync

**Files:**
- Create: `src/ui/youtube/transcript-viewer.tsx`
- Modify: `src/ui/youtube/video-workspace.tsx`
- Modify: `src/youtube/view-model.ts`
- Test: `test/ui/youtube-transcript-viewer.test.tsx`
- Test: `test/app/youtube-video-page.test.tsx`

**Step 1: Write the failing tests**

Add tests that prove:
- clicking a transcript segment emits a seek command
- the currently playing segment is visually marked active
- language options render correctly for source/native/translation modes

**Step 2: Run tests to verify they fail**

Run: `corepack pnpm exec vitest run test/ui/youtube-transcript-viewer.test.tsx test/app/youtube-video-page.test.tsx`
Expected: FAIL because the transcript list is not interactive yet.

**Step 3: Write minimal implementation**

Implement a transcript viewer with segment click handlers, active-segment highlighting, and a simple language switch UI wired into workspace state.

**Step 4: Run tests to verify they pass**

Run: `corepack pnpm exec vitest run test/ui/youtube-transcript-viewer.test.tsx test/app/youtube-video-page.test.tsx`
Expected: PASS.

**Step 5: Commit**

Skip commit if git is unavailable.

---

### Task 7: Add highlights panel interactions without auto-generation on first render

**Files:**
- Create: `src/ui/youtube/highlights-panel.tsx`
- Modify: `src/ui/youtube/video-workspace.tsx`
- Modify: `src/youtube/client.ts`
- Modify: `src/youtube/view-model.ts`
- Test: `test/ui/youtube-highlights-panel.test.tsx`
- Test: `test/app/youtube-video-page.test.tsx`
- Test: `test/app/youtube-highlights.test.ts`

**Step 1: Write the failing tests**

Add tests that prove:
- highlights are not fetched/generated automatically on first render
- clicking “生成高光” loads highlights
- clicking a highlight emits a seek command

**Step 2: Run tests to verify they fail**

Run: `corepack pnpm exec vitest run test/ui/youtube-highlights-panel.test.tsx test/app/youtube-video-page.test.tsx test/app/youtube-highlights.test.ts`
Expected: FAIL because the current page only renders a static button.

**Step 3: Write minimal implementation**

Create a client-side highlights panel that requests highlights only after user action and syncs selected highlight state with player seeks.

**Step 4: Run tests to verify they pass**

Run: `corepack pnpm exec vitest run test/ui/youtube-highlights-panel.test.tsx test/app/youtube-video-page.test.tsx test/app/youtube-highlights.test.ts`
Expected: PASS.

**Step 5: Commit**

Skip commit if git is unavailable.

---

### Task 8: Wire native/translated language switching

**Files:**
- Modify: `src/youtube/client.ts`
- Modify: `src/youtube/view-model.ts`
- Modify: `src/ui/youtube/video-workspace.tsx`
- Modify: `src/ui/youtube/transcript-viewer.tsx`
- Test: `test/youtube/translation-service.test.ts`
- Test: `test/app/youtube-video-page.test.tsx`

**Step 1: Write the failing tests**

Add tests covering:
- native Chinese transcript loads directly when available
- translated Chinese path requests translation only when selected and missing
- translation failure leaves source transcript available with a visible status/error state

**Step 2: Run tests to verify they fail**

Run: `corepack pnpm exec vitest run test/youtube/translation-service.test.ts test/app/youtube-video-page.test.tsx`
Expected: FAIL because the current page only renders button labels and does not switch transcript content.

**Step 3: Write minimal implementation**

Wire selected-language state through the workspace so it can swap transcript sources or trigger translated segment loading only when needed.

**Step 4: Run tests to verify they pass**

Run: `corepack pnpm exec vitest run test/youtube/translation-service.test.ts test/app/youtube-video-page.test.tsx`
Expected: PASS.

**Step 5: Commit**

Skip commit if git is unavailable.

---

### Task 9: Verification sweep and final wiring cleanup

**Files:**
- Inspect: `src/ui/youtube/*`
- Inspect: `src/youtube/*`
- Inspect: `app/youtube/[videoId]/page.tsx`
- Test: relevant targeted suites

**Step 1: Run targeted page/workspace verification**

Run: `corepack pnpm exec vitest run test/app/youtube-video-page.test.tsx test/app/youtube-highlights.test.ts test/ui/youtube-transcript-viewer.test.tsx test/ui/youtube-highlights-panel.test.tsx test/youtube/inference.test.ts test/youtube/local-summary.test.ts`
Expected: PASS.

**Step 2: Run broader YouTube slice**

Run: `corepack pnpm exec vitest run test/discovery/youtube.test.ts test/discovery/youtube-summary-cli.test.ts test/youtube/*.test.ts test/app/youtube-*.test.ts test/ui/youtube-*.test.tsx`
Expected: PASS except for unrelated pre-existing failures outside the targeted YouTube slice.

**Step 3: Run typecheck**

Run: `corepack pnpm exec tsc --noEmit`
Expected: PASS.

**Step 4: Manual QA checklist**

Verify in browser:
- YouTube cards route internally
- player renders
- first load auto-ingests transcript
- summary appears without API key
- transcript click seeks player
- highlights generate only on demand
- language switching behaves correctly

**Step 5: Commit**

Skip commit if git is unavailable.
