# VideoOps Output Preview And Timeline Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a clickable output thumbnail strip below the player and turn the current editor timeline into the single professional fine-editing surface.

**Architecture:** Keep CampaignPlan, OutputPlan, composition preview, autosave, and rendering unchanged. Move output selection from the left clip bin to a player-adjacent strip, then consolidate timeline presentation into four tracks backed by the existing output timeline state.

**Tech Stack:** Next.js 15, React 19, TypeScript, Vitest, Testing Library, CSS.

---

### Task 1: Output preview strip

**Files:**
- Create: `src/ui/clip/output-preview-strip.tsx`
- Modify: `src/ui/clip/video-editor.tsx`
- Modify: `app/globals.css`
- Test: `test/ui/output-preview-strip.test.tsx`
- Test: `test/ui/video-editor.test.tsx`

**Steps:**
1. Write a failing component test for thumbnail metadata, active state, and selection.
2. Run the focused tests and confirm failure.
3. Implement the strip using `/api/video/slice-thumbnail`.
4. Connect selection to output loading followed by composition preview from zero.
5. Remove the duplicated output switcher from the left clip bin.
6. Run the focused tests and confirm success.

### Task 2: Four-track professional timeline

**Files:**
- Modify: `src/ui/clip/editor-timeline.tsx`
- Modify: `src/ui/clip/video-editor.tsx`
- Modify: `app/globals.css`
- Test: `test/ui/editor-timeline.test.tsx`
- Test: `test/ui/video-editor.test.tsx`

**Steps:**
1. Write failing tests for four track labels and clip movement controls.
2. Run the focused tests and confirm failure.
3. Merge narration and caption presentation into `解说字幕`.
4. Add timeline toolbar callbacks for playback, split, delete, undo, redo, and moving clips.
5. Preserve clip and BGM trimming.
6. Run the focused tests and confirm success.

### Task 3: Verification

**Files:**
- Modify only files required by failed checks.

**Steps:**
1. Run focused editor tests.
2. Run `corepack pnpm exec tsc --noEmit`.
3. Run `corepack pnpm build`.
4. Run `git diff --check`.
5. Review the final diff and commit only task files, excluding `AGENTS.md` and `123.png`.
