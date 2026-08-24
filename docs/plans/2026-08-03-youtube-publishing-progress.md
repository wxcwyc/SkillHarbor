# YouTube Publishing Progress UI Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Improve both the publication submission panel and publication monitor with accurate, professional lifecycle progress for immediate and scheduled YouTube publishing.

**Architecture:** Reuse the existing `PublicPublication` and `PublicPublishingJob` contracts. Derive all labels and percentages from persisted publication/job state, extend the existing submission polling, and add bounded monitor polling for active records without changing backend state semantics.

**Tech Stack:** React 19, TypeScript, CSS Modules, Vitest, Testing Library, Next.js 15.

---

### Task 1: Submission progress semantics

**Files:**
- Modify: `test/ui/youtube-publish-control.test.tsx`
- Modify: `src/ui/clip/youtube-publish-control.tsx`
- Modify: `src/ui/clip/youtube-publish-control.module.css`

**Steps:**
1. Add failing tests for immediate-mode button copy, queued-service explanation, lifecycle steps, real upload percentage, processing state, and completion link.
2. Run `npm test -- test/ui/youtube-publish-control.test.tsx` and confirm the new assertions fail for missing UI.
3. Add a compact lifecycle stepper and mode-specific primary action while preserving existing polling and retry behavior.
4. Style the control as a restrained operations surface with stable responsive dimensions and native progress semantics.
5. Re-run the focused test and confirm it passes.

### Task 2: Publication monitor progress

**Files:**
- Modify: `test/ui/publication-monitor.test.tsx`
- Modify: `src/ui/clip/publication-monitor.tsx`
- Modify: `src/ui/clip/publishing-workspace.module.css`

**Steps:**
1. Add failing tests for record-list upload progress, lifecycle timeline, current job details, and automatic refresh of active records.
2. Run `npm test -- test/ui/publication-monitor.test.tsx` and confirm the new assertions fail for missing UI.
3. Derive a safe latest-job summary and render real progress in list and detail views.
4. Add bounded polling while any publication is queued, uploading, or processing; stop after terminal state or unmount.
5. Add responsive styles for the progress timeline and task detail strip.
6. Re-run the focused test and confirm it passes.

### Task 3: Integrated layout polish

**Files:**
- Modify: `src/ui/clip/video-publication-panel.tsx`
- Modify: `src/ui/clip/youtube-channel-selector.module.css`
- Test: `test/ui/youtube-channel-selector.test.tsx`
- Test: `test/ui/youtube-publish-control.test.tsx`

**Steps:**
1. Add or update assertions for stable section hierarchy and accessible labels.
2. Run the two focused component suites and confirm expected RED assertions.
3. Reorder only the existing presentation hierarchy needed for channel, controls, metadata, and artifacts; do not alter publication data flow.
4. Refine channel selection spacing and selected/error states to match the publishing control.
5. Re-run both suites and confirm they pass.

### Task 4: Verification and review

**Files:**
- Review all files changed in Tasks 1-3.

**Steps:**
1. Run `npm test -- test/ui/youtube-publish-control.test.tsx test/ui/youtube-channel-selector.test.tsx test/ui/publication-monitor.test.tsx`.
2. Run the publication route and worker regression suites.
3. Run `npm exec tsc -- --noEmit`.
4. Run `npm run build` if it does not conflict with an active development server.
5. Run `git diff --check` and perform a correctness, accessibility, responsive, and state-semantics review.
6. Commit only the files in this implementation.
