# VideoOps UI Restructure Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Restructure the VideoOps UI from a game/highlight interface into an import-classify-analyze-compose-export workflow.

**Architecture:** Keep current Next.js routes and backend APIs stable. Update the entry page and editor components surgically so they expose the generic `src/video/*` capabilities without overclaiming MP4 render support.

**Tech Stack:** Next.js App Router, React, TypeScript, Vitest, React Testing Library.

---

### Task 1: Entry Surface

**Files:**
- Modify: `src/ui/youtube/clip-input-panel.tsx`
- Test: `test/ui/clip-input-panel.test.tsx`

**Steps:**
1. Replace game cards with content type cards covering the generic profiles.
2. Add target platform chips beside the objective chips.
3. Keep YouTube direct routing and non-YouTube `/api/video/ingest` behavior.
4. Keep local upload behavior.
5. Update tests for the generalized entry surface.

### Task 2: Generic Editor Copy And Flow

**Files:**
- Modify: `src/ui/clip/video-editor.tsx`
- Test: `test/ui/video-editor.test.tsx`

**Steps:**
1. Rename "一键生成高光" actions to "生成剪辑方案" for generic assets.
2. Show a compact five-step status rail for generic assets.
3. Pass selected objective/target defaults through query params where available.
4. Keep `/api/video/analyze` and `/api/video/edit-plan` behavior for `video_asset_*`.

### Task 3: Composition Editor Polish

**Files:**
- Modify: `src/ui/youtube/highlight-composition-editor.tsx`
- Test: `test/ui/youtube-highlight-composition-editor.test.tsx`

**Steps:**
1. Replace English labels with Chinese labels.
2. Rename "Save Composition" to "保存合成方案".
3. Clarify empty state: generate candidate clips first.
4. Preserve saved `YoutubeCompositionPlan` shape.

### Task 4: Local Workspace Copy

**Files:**
- Modify: `src/ui/clip/local-video-workspace.tsx`
- Test: `test/ui/local-video-workspace.test.tsx`

**Steps:**
1. Rename "本地高光" to "候选片段".
2. Clarify that export currently saves a composition plan.
3. Preserve local highlight fallback behavior.

### Task 5: Verification And Commit

**Commands:**
- `corepack pnpm exec vitest run test/ui/clip-input-panel.test.tsx test/ui/video-editor.test.tsx test/ui/local-video-workspace.test.tsx test/ui/youtube-highlight-composition-editor.test.tsx test/app/clip-page.test.tsx test/app/youtube-video-page.test.tsx`
- `corepack pnpm exec tsc --noEmit`

**Commit:** Commit the UI restructure with docs after tests pass.
