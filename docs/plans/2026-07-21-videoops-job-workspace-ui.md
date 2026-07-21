# VideoOps Job Workspace UI Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace the duplicate job ingest/source areas with a compact source-video selector and a cohesive editing-console layout.

**Architecture:** Keep the persisted job, workflow state, `VideoEditor`, and backend APIs unchanged. Simplify `VideoOpsJobWorkspace` to selection and workflow orchestration, pass selected-source metadata into `VideoOpsPlayerPanel`, and scope the visual redesign to existing VideoOps CSS classes.

**Tech Stack:** Next.js 15, React 19, TypeScript, CSS, Vitest, Testing Library.

---

### Task 1: Lock The Simplified Workspace Contract

**Files:**
- Modify: `test/ui/video-ops-job-workspace.test.tsx`
- Modify: `test/ui/video-ops-player-panel.test.tsx`

1. Add a failing test proving URL/upload controls and the standalone source list are absent.
2. Add a failing test proving source metadata and the multi-source selector appear in the source-video header.
3. Add a failing test proving selecting another source remounts the editor and resets the visible stage.
4. Run the focused tests and confirm the new assertions fail for the expected reason.

### Task 2: Move Source Selection Into The Player Header

**Files:**
- Modify: `src/ui/clip/video-ops-job-workspace.tsx`
- Modify: `src/ui/clip/video-ops-player-panel.tsx`
- Test: `test/ui/video-ops-job-workspace.test.tsx`
- Test: `test/ui/video-ops-player-panel.test.tsx`

1. Remove job-level ingest/upload state, handlers, refs, and markup.
2. Remove the standalone source card strip.
3. Pass selected source and source options into `VideoOpsPlayerPanel`.
4. Render static source identity for one source and a labeled selector for multiple sources.
5. Route selection changes through the existing selected-asset and stage-reset behavior.
6. Run focused tests until green.

### Task 3: Apply The Editing Console Visual System

**Files:**
- Modify: `app/globals.css`

1. Replace light job-page surfaces with scoped editor background and panel variables.
2. Compact the job header, stage navigation, task context, and player header.
3. Make the source-video workspace the first dominant surface.
4. Add responsive rules for 1000px, 680px, and 390px layouts.
5. Preserve focus visibility, disabled states, and reduced-motion behavior.

### Task 4: Verify And Deliver

**Files:**
- Test: `test/ui/video-ops-job-workspace.test.tsx`
- Test: `test/ui/video-ops-player-panel.test.tsx`

1. Run focused UI tests.
2. Run `tsc --noEmit`.
3. Run the production build.
4. Start the dev server and inspect desktop and 390x844 screenshots.
5. Verify no page overflow or browser console errors.
6. Commit only the workspace UI files and tests; preserve unrelated `AGENTS.md` and `123.png` changes.
