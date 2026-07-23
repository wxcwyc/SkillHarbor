# VideoOps Portrait Selection and Timeline Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Consolidate fragmented portrait events, let users persist selected candidates as slices, and display editable slices on the existing timeline.

**Architecture:** Keep portraits factual and store editing choices in the existing `PortraitSlice.enabled` field. Add deterministic portrait-unit consolidation, then connect `VideoPortraitPanel`, `VideoSlicePanel`, `VideoEditor`, and `EditorTimeline` through the current portrait and slice APIs.

**Tech Stack:** Next.js App Router, React, TypeScript, Vitest, existing VideoOps JSON stores and multitrack editor.

---

### Task 1: Consolidate portrait timeline units

**Files:**
- Modify: `src/video/portrait/service.ts`
- Test: `test/video/video-portrait-service.test.ts`

**Steps:**
1. Add failing tests for overlapping units, gaps up to 1.5 seconds, distant units, evidence/tag unions, and strongest use scores.
2. Run the focused test and confirm RED.
3. Add a small deterministic consolidation helper before portrait persistence.
4. Run the focused test and confirm GREEN.

### Task 2: Add selectable portrait candidates

**Files:**
- Modify: `src/ui/clip/video-portrait-panel.tsx`
- Test: `test/ui/video-portrait-panel.test.tsx`

**Steps:**
1. Add failing UI tests for default tiers, checkbox selection, source seeking, detail disclosure, and disabled save with no selection.
2. Run the focused test and confirm RED.
3. Replace expanded event cards with compact selectable rows and details.
4. Implement `保存选择并进入切片` using the existing portrait and slice APIs.
5. Run the focused test and confirm GREEN.

### Task 3: Connect slices to workflow stage and timeline

**Files:**
- Modify: `src/ui/clip/video-portrait-panel.tsx`
- Modify: `src/ui/clip/video-slice-panel.tsx`
- Modify: `src/ui/clip/video-editor.tsx`
- Modify: `src/ui/clip/editor-timeline.tsx` only if the existing callback contract is insufficient
- Test: `test/ui/video-editor.test.tsx`
- Test: `test/ui/video-slice-panel.test.tsx`
- Test: `test/ui/editor-timeline.test.tsx`

**Steps:**
1. Add failing tests proving save requests the `slices` stage and loaded enabled slices appear on the video track.
2. Add a slice-change callback carrying all persisted slice fields.
3. Map enabled slices to stable `TimelineClip` values without changing output-plan clips.
4. Persist source-slice trims through the existing slice PATCH route.
5. Run focused UI tests and confirm GREEN.

### Task 4: Verify compatibility

**Files:**
- Test only.

**Steps:**
1. Run portrait, slice, candidate, output-plan, and editor UI tests.
2. Run `node --no-turboshaft node_modules/typescript/bin/tsc --noEmit`.
3. Run `node --no-turboshaft node_modules/next/dist/bin/next build`.
4. Review the final diff for ownership, stale-state, selection, and timeline regressions.
5. Commit only task files; exclude `AGENTS.md` and `123.png`.

