# VideoOps Workspace UI Recovery Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Restore the July 20 staged three-column VideoOps workspace while retaining the merged Analysis, Evidence, Portrait, Brief, Campaign, OutputPlan, and Render APIs.

**Architecture:** Keep `VideoOpsJobWorkspace` as the job and source aggregation shell and keep `VideoEditor` as the owner of the real processing workflow. Restore the process navigation and context surfaces around the editor, then expose minimal workflow state and stage-selection props so the shell can drive the existing panels without recreating obsolete context or analysis APIs.

**Tech Stack:** Next.js App Router, React, TypeScript, Vitest, Testing Library, existing VideoOps APIs and stores.

---

### Task 1: Lock the restored shell contract

**Files:**
- Modify: `test/ui/video-ops-job-workspace.test.tsx`
- Modify: `test/ui/video-editor.test.tsx`

1. Add failing tests requiring process navigation, task context, viewer/editor, and stage workspace landmarks to be mounted by the real job workspace.
2. Add a failing test proving stage navigation controls which workflow panel is visible without replacing the editor.
3. Run the focused tests and verify the failures describe the missing integration.

### Task 2: Connect the staged workspace to the current workflow

**Files:**
- Modify: `src/ui/clip/video-ops-job-workspace.tsx`
- Modify: `src/ui/clip/video-ops-process-panel.tsx`
- Modify: `src/ui/clip/video-ops-context-panel.tsx`
- Modify: `src/ui/clip/video-editor.tsx`

1. Restore the staged workspace shell around the active source editor.
2. Derive stage availability from current analysis, entity, portrait, brief, campaign, and render state.
3. Keep all mutations in the current API-backed panels; do not restore deleted `/analysis/:assetId` or `/jobs/:jobId/context` calls.
4. Preserve source switching, URL attachment, pending upload completion, preview, timeline editing, and rendering.

### Task 3: Restore the production layout

**Files:**
- Modify: `app/globals.css`

1. Re-enable the July 20 desktop workflow composition using the existing class names.
2. Keep the player and editing canvas dominant while making the current-stage controls readable.
3. Add responsive stacking and ensure controls do not overlap at tablet and mobile widths.

### Task 4: Verify the merged behavior

**Files:**
- Test: `test/ui/video-ops-job-workspace.test.tsx`
- Test: `test/ui/video-editor.test.tsx`
- Test: `test/ui/analysis-confirmation-panel.test.tsx`
- Test: `test/ui/evidence-panel.test.tsx`
- Test: `test/ui/video-portrait-panel.test.tsx`
- Test: `test/ui/brief-panel.test.tsx`

1. Run focused UI tests.
2. Run all VideoOps API/domain tests.
3. Run TypeScript checking.
4. Inspect the final diff against `bdec4ca` to confirm the visual shell is restored while obsolete APIs remain absent.
