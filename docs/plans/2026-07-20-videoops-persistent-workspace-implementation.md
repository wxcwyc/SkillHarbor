# VideoOps Persistent Workspace Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a production-oriented three-column VideoOps workspace with an always-visible player, user confirmation evidence, and semantically valid VideoPortrait units.

**Architecture:** Keep the existing asset, analysis, portrait, job, and editor APIs. Split the current monolithic job workspace into a shell plus focused panels; add a small job-context persistence model for user-provided background and trusted sources; tighten portrait generation so technical signals only locate windows and never become semantic units by themselves.

**Tech Stack:** Next.js App Router, React, TypeScript, Vitest, Testing Library, existing JSON VideoOps persistence.

---

### Task 1: Semantic portrait gate

**Files:**
- Modify: `src/video/portrait/service.ts`
- Modify: `src/video/portrait/types.ts`
- Test: `test/video/video-portrait-service.test.ts`

1. Add failing tests proving `silenceBreak`, `sceneChange`, and `audioPeak` alone do not create portrait timeline units.
2. Add a failing test proving transcript/OCR/visual text creates a traceable semantic unit.
3. Run the focused tests and verify the intended failures.
4. Implement the smallest semantic evidence gate and `needs_review` degradation reason.
5. Run focused tests and typecheck.

### Task 2: Confirmation context persistence

**Files:**
- Create: `src/video/context/types.ts`
- Create: `src/video/context/store.ts`
- Create: `app/api/video/jobs/[jobId]/context/route.ts`
- Test: `test/video/video-job-context-store.test.ts`
- Test: `test/app/video-job-context-route.test.ts`

1. Write failing Store tests for background text, entity label, trusted text and trusted URLs.
2. Write failing GET/PATCH route tests.
3. Implement versioned JSON persistence scoped to one job.
4. Validate URL strings without fetching them.
5. Run focused tests and typecheck.

### Task 3: Persistent workspace shell

**Files:**
- Create: `src/ui/clip/video-ops-player-panel.tsx`
- Create: `src/ui/clip/video-ops-process-panel.tsx`
- Create: `src/ui/clip/video-ops-context-panel.tsx`
- Modify: `src/ui/clip/video-ops-job-workspace.tsx`
- Modify: `app/globals.css`
- Test: `test/ui/video-ops-job-workspace.test.tsx`

1. Write failing tests that the player is visible in the initial source stage and remains mounted after stage changes.
2. Write failing tests for desktop landmark structure: process navigation, context panel, viewer and stage workspace.
3. Extract asset preview resolution and player rendering into the player panel.
4. Implement the three-column shell and responsive stacking.
5. Run UI tests and typecheck.

### Task 4: Confirmation and trusted material UI

**Files:**
- Create: `src/ui/clip/video-confirmation-panel.tsx`
- Modify: `src/ui/clip/video-ops-job-workspace.tsx`
- Modify: `app/globals.css`
- Test: `test/ui/video-ops-job-workspace.test.tsx`

1. Write failing tests for entity, background, trusted text and URL fields.
2. Write a failing test that confirmation persists context before portrait generation.
3. Implement the confirmation form with explicit source and quality labels.
4. Show technical signals only in a collapsed evidence section.
5. Run UI and API tests.

### Task 5: Portrait panel integration and regression verification

**Files:**
- Create: `src/ui/clip/video-portrait-panel.tsx`
- Modify: `src/ui/clip/video-ops-job-workspace.tsx`
- Modify: `app/globals.css`
- Test: `test/ui/video-ops-job-workspace.test.tsx`

1. Move portrait rendering into a dedicated panel.
2. Show semantic units, missing context, quality and degraded reasons; never label raw technical signals as portrait content.
3. Keep player seek behavior for semantic units.
4. Run all VideoOps route, Store, UI and edit-plan tests.
5. Run `tsc --noEmit` and visually verify desktop/mobile when a dev server is available.
