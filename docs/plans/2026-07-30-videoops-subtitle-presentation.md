# VideoOps Subtitle Presentation Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Complete subtitle appearance controls and carry them consistently from editor preview to final FFmpeg render.

**Architecture:** Add backward-compatible fields to `OutputTimelineV1.subtitleStyle`, normalize them in the store, edit them through `VideoEditorOutputPanel`, and map them to both a React preview overlay and ASS force-style output. Keep final rendering and review in the publish stage.

**Tech Stack:** React 19, TypeScript, Vitest, FFmpeg ASS subtitle filter.

---

### Task 1: Persist Subtitle Presentation

**Files:**
- Modify: `src/video/output-plan/types.ts`
- Modify: `src/video/output-plan/store.ts`
- Test: `test/video/output-plan-store.test.ts`

Add `fontSize`, `effect`, and `marginV` with compatible defaults and normalization.

### Task 2: Add Editing Controls

**Files:**
- Modify: `src/ui/clip/video-editor-output-panel.tsx`
- Test: `test/ui/video-editor-output-panel.test.tsx`

Add size, effect, and margin controls while retaining preset, colors, and position.

### Task 3: Preview Subtitle Appearance

**Files:**
- Modify: `src/ui/clip/video-editor.tsx`
- Modify: `app/globals.css`
- Test: `test/ui/video-editor.test.tsx`

Show the current compact subtitle over the composition preview and style it from the persisted configuration.

### Task 4: Render the Same Style

**Files:**
- Modify: `src/youtube/highlights/render-ffmpeg.ts`
- Test: `test/youtube/highlights/render-ffmpeg.test.ts`

Map font size, effect, colors, alignment, and margin to ASS force style.

### Task 5: Complete Publish Review Loop

**Files:**
- Modify: `src/ui/clip/video-editor.tsx`
- Test: `test/ui/video-editor.test.tsx`

Add an explicit return-to-edit action beside final render information.

### Task 6: Verify

Run focused Vitest suites, `tsc --noEmit`, and `git diff --check`.

