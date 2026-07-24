# VideoOps Source Slice Workbench Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace the ambiguous portrait-to-slices screen with a focused source-slice workbench that separates selected and backup candidates, exposes every candidate on a non-overlapping source timeline, and provides a clear transition to campaign strategy.

**Architecture:** Keep the existing `VideoSlice` model and `/api/video/slices` API unchanged. Refactor `VideoSlicePanel` into the selected/backup control surface, add a stage-specific `SourceSliceTimeline`, and let `VideoEditor` coordinate selection, seeking, range persistence, statistics, and stage navigation while preserving the existing output editor timeline.

**Tech Stack:** Next.js 15, React 19, TypeScript, Vitest, Testing Library, existing CSS and VideoOps API routes.

---

### Task 1: Define the selected and backup slice panel behavior

**Files:**
- Modify: `test/ui/video-slice-panel.test.tsx`
- Modify: `src/ui/clip/video-slice-panel.tsx`

**Step 1: Write failing tests**

Add tests that prove:

- enabled slices appear under “已选片段”;
- disabled slices are absent from the default expanded list and live inside a collapsed “备选片段” section;
- expanding backup candidates and clicking “加入” PATCHes `enabled: true`;
- selecting a card invokes both range selection and current-slice selection;
- “确认 N 个片段，进入运营策略” invokes `onContinue`;
- the primary action is disabled when no slice is enabled;
- numeric inputs accept persisted millisecond precision without browser step mismatch.

**Step 2: Run the focused test and confirm RED**

Run:

```bash
corepack pnpm exec vitest run test/ui/video-slice-panel.test.tsx
```

Expected: failures for missing selected/backup sections, current selection, and continue action.

**Step 3: Implement the minimal panel refactor**

- Add `selectedSliceId`, `onSelectSlice`, and `onContinue` props.
- Derive enabled and backup collections from the same local slice state.
- Render compact selected cards and a collapsed backup `<details>` section.
- Expand boundary controls only for the current selected slice.
- Reuse the existing PATCH helper for add/remove and range persistence.
- Format draft seconds to at most millisecond precision and use `step="0.001"`.
- Add explicit loading, empty, error, and zero-selection states.

**Step 4: Run the focused test and confirm GREEN**

Run the same test command and expect all panel tests to pass.

### Task 2: Build the source-slice timeline

**Files:**
- Create: `src/ui/clip/source-slice-timeline.tsx`
- Create: `test/ui/source-slice-timeline.test.tsx`

**Step 1: Write failing tests**

Cover:

- enabled and disabled candidates are both rendered;
- disabled candidates have an accessible “备选” state;
- overlapping ranges receive different `data-lane` values;
- non-overlapping ranges can reuse a lane;
- selecting a segment calls `onSelectClip`;
- trim controls update and commit the selected range;
- seeking through the ruler calls `onSeek`.

**Step 2: Run the focused test and confirm RED**

```bash
corepack pnpm exec vitest run test/ui/source-slice-timeline.test.tsx
```

Expected: failure because the component does not exist.

**Step 3: Implement the minimal timeline**

- Define a deterministic greedy lane allocator sorted by start and end time.
- Render a ruler, source overview, dynamic candidate lanes, and playhead.
- Use solid selected candidates and subdued outlined backup candidates.
- Keep every candidate clickable.
- Show trim handles only on the current candidate and reuse the existing update/commit callback contract.
- Preserve zoom and horizontal scrolling for long sources.

**Step 4: Run the focused test and confirm GREEN**

Run the same test command and expect all timeline tests to pass.

### Task 3: Integrate stage-specific behavior in VideoEditor

**Files:**
- Modify: `src/ui/clip/video-editor.tsx`
- Modify: `test/ui/video-editor.test.tsx`

**Step 1: Write failing integration tests**

Prove that when `workflowStage === "slices"`:

- the source-slice timeline is rendered;
- empty output tracks such as “解说” and “背景音乐” are absent;
- toolbar statistics use enabled source slices;
- the panel continue callback requests the `campaign` stage;
- selecting a slice synchronizes the current card, timeline segment, and preview seek.

Also preserve one assertion that the final editing stage still renders `EditorTimeline`.

**Step 2: Run the focused tests and confirm RED**

```bash
corepack pnpm exec vitest run test/ui/video-editor.test.tsx
```

**Step 3: Implement the integration**

- Import and render `SourceSliceTimeline` only for the slice stage.
- Continue rendering `EditorTimeline` for final editing.
- Calculate slice-stage enabled count and duration from `sourceSlices`.
- Connect panel and timeline selection to the existing preview seek state.
- Pass `onContinue={() => onWorkflowStageRequest?.("campaign")}`.
- Give the source timeline a stage-specific dynamic container height.

**Step 4: Run focused tests and confirm GREEN**

Run:

```bash
corepack pnpm exec vitest run test/ui/video-editor.test.tsx test/ui/video-slice-panel.test.tsx test/ui/source-slice-timeline.test.tsx test/ui/editor-timeline.test.tsx
```

### Task 4: Apply the production visual system and responsive layout

**Files:**
- Modify: `app/globals.css`

**Step 1: Add scoped workbench styles**

- Use the existing dark editor palette with a restrained warm selection accent and neutral backup state.
- Make selected cards compact and current-card controls visually subordinate to the video.
- Add sticky panel footer action.
- Style the timeline overview, ruler, lanes, segments, playhead, and trim handles.
- Keep card radius at 8px or less and stable control dimensions.

**Step 2: Add responsive behavior**

- At narrow widths, stack preview, slice panel, and timeline.
- Prevent labels and actions from overflowing.
- Preserve horizontal timeline scrolling without causing page-level horizontal overflow.
- Ensure focus-visible states and readable contrast.

### Task 5: Verify behavior and visual quality

**Files:**
- No production file changes unless verification finds a defect.

**Step 1: Run targeted tests**

```bash
corepack pnpm exec vitest run test/ui/video-slice-panel.test.tsx test/ui/source-slice-timeline.test.tsx test/ui/editor-timeline.test.tsx test/ui/video-editor.test.tsx
```

**Step 2: Run type checking**

```bash
corepack pnpm exec tsc --noEmit
```

**Step 3: Run the production build**

```bash
corepack pnpm build
```

Record known unrelated warnings separately.

**Step 4: Perform browser verification**

Using the existing development server:

- open a confirmed portrait job at the slice stage;
- verify all selected candidates are visible and backups are collapsed;
- expand backup candidates and test preview/add/remove;
- trim one candidate and verify persisted state after refresh;
- verify the primary action enters campaign strategy;
- capture desktop and mobile screenshots;
- confirm no overlapping controls, clipped text, blank media, or page-level overflow.

**Step 5: Review the scoped diff**

Run a focused correctness review for:

- stale closure risks during PATCH updates;
- selected slice state after enable/disable;
- lane allocation edge cases;
- regression to the final output timeline;
- missing loading/error tests.

**Step 6: Commit only scoped files**

Do not include `AGENTS.md`, `123.png`, or unrelated working-tree changes.
