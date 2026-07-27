# VideoOps Operational Narration Editor Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Generate evidence-grounded operational narration, automatically persist OpenAI TTS audio, and present the edit stage as a coherent professional video editor.

**Architecture:** Campaign planning remains the single source of narration text and is strengthened with output-level operational script constraints. A derived voiceover generation service persists audio and status against an unchanged OutputPlan revision, while edit-stage UI polls and previews those artifacts. Existing analysis, portrait, slicing, campaign, output-plan, and render boundaries remain intact.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Vitest, existing OpenAI provider/TTS adapters, FFmpeg render pipeline, file-backed VideoOps stores.

---

### Task 1: Generate Operational Narration Instead of Scene Descriptions

**Files:**
- Modify: `src/video/campaign/planner.ts`
- Modify: `test/video/campaign-planner.test.ts`

**Step 1: Write the failing tests**

Add tests proving that the strategist receives the objective, audience, platform, tone, CTA and ordered candidate evidence, and that the deterministic fallback creates a hook, progression and CTA-oriented Chinese script rather than concatenating candidate titles and reasons.

**Step 2: Run the tests to verify RED**

Run:

```bash
corepack pnpm vitest run test/video/campaign-planner.test.ts
```

Expected: FAIL because the current prompt and deterministic narration are candidate-description templates.

**Step 3: Implement the minimal planner change**

- Strengthen the system prompt with whole-output script responsibilities.
- Require narration order to match selected candidate order.
- Require hook/value/proof/transition/CTA functions while retaining candidate IDs.
- Replace `deterministicNarration(candidates)` with a brief-aware fallback.
- Keep evidence and duration validation unchanged.

**Step 4: Run the tests to verify GREEN**

Run the same focused test and expect PASS.

### Task 2: Persist Derived Voiceover State and Audio

**Files:**
- Modify: `src/video/output-plan/types.ts`
- Modify: `src/video/output-plan/store.ts`
- Modify: `src/video/voiceover/service.ts`
- Modify: `test/video/output-plan-store.test.ts`
- Modify: `test/video/voiceover-service.test.ts`

**Step 1: Write failing store and service tests**

Cover:

- `queued` and `generating` status normalization.
- generation writes back only when revision, text and voice settings still match.
- derived status updates do not increment the user-edit revision.
- ready audio is reused when valid and regenerated when narration or voice changes.

**Step 2: Run tests to verify RED**

```bash
corepack pnpm vitest run test/video/output-plan-store.test.ts test/video/voiceover-service.test.ts
```

**Step 3: Implement the minimal derived-artifact API**

- Extend voiceover status with `queued` and `generating`.
- Add internal store methods for guarded derived voiceover updates.
- Keep client PATCH unable to forge artifact paths.
- Persist generated files under the existing VideoOps media directory.
- Reuse ready audio only after validating its path and fingerprint.

**Step 4: Run tests to verify GREEN**

Run the same focused tests and expect PASS.

### Task 3: Add Automatic Voiceover Generation API

**Files:**
- Create: `app/api/video/output-plans/[outputPlanId]/voiceover/route.ts`
- Create: `app/api/video/output-plans/[outputPlanId]/voiceover/[narrationId]/route.ts`
- Modify: `app/api/video/campaigns/route.ts`
- Create: `test/app/video-output-plan-voiceover-route.test.ts`

**Step 1: Write failing route tests**

Cover:

- campaign creation queues voiceover for every created output plan.
- POST supports full generation and failed-item retry.
- GET streams only the persisted audio belonging to that plan and narration.
- missing TTS configuration returns a useful degraded state rather than corrupting the plan.

**Step 2: Run tests to verify RED**

```bash
corepack pnpm vitest run test/app/video-output-plan-voiceover-route.test.ts
```

**Step 3: Implement routes and scheduling**

- Queue work asynchronously using the same process-local scheduling pattern as render jobs.
- Mark items queued/generating before network calls.
- Guard result writes against stale revisions and fingerprints.
- Return current plan and progress summary.
- Stream audio with `audio/mpeg` and `no-store`.

**Step 4: Run tests to verify GREEN**

Run the focused route tests and expect PASS.

### Task 4: Reuse Pre-generated Voiceover During Render

**Files:**
- Modify: `src/video/render/service.ts`
- Modify: `test/video/render-service.test.ts`

**Step 1: Write the failing test**

Create an OutputPlan with valid ready narration audio and assert that render does not call the TTS adapter again.

**Step 2: Run the test to verify RED**

```bash
corepack pnpm vitest run test/video/render-service.test.ts
```

**Step 3: Implement reuse**

Split active narration into reusable and missing items. Pass ready files directly to FFmpeg and synthesize only missing items. Preserve existing degraded and retry behavior.

**Step 4: Run the test to verify GREEN**

Run the focused render test and expect PASS.

### Task 5: Present Voiceover Progress and Editing Controls

**Files:**
- Modify: `src/ui/clip/video-editor-output-panel.tsx`
- Modify: `src/ui/clip/editor-timeline.tsx`
- Modify: `src/ui/clip/video-editor.tsx`
- Modify: `test/ui/video-editor-output-panel.test.tsx`
- Modify: `test/ui/editor-timeline.test.tsx`
- Modify: `test/ui/video-editor.test.tsx`

**Step 1: Write failing UI tests**

Cover:

- automatic generation starts for pending narration.
- plan polling restores `queued/generating/ready/failed`.
- the panel shows progress, per-item play/retry, voice settings and no vague “待生成” label.
- editing one narration triggers only its regeneration.

**Step 2: Run tests to verify RED**

```bash
corepack pnpm vitest run test/ui/video-editor-output-panel.test.tsx test/ui/editor-timeline.test.tsx test/ui/video-editor.test.tsx
```

**Step 3: Implement the controls**

- Poll the active plan while generation is active.
- Use persisted voiceover URLs for audio preview.
- Trigger full regeneration after voice-setting changes and item regeneration after text changes.
- Show compact progress in the timeline and inspector.

**Step 4: Run tests to verify GREEN**

Run the focused UI tests and expect PASS.

### Task 6: Restrict and Redesign the Professional Edit Workspace

**Files:**
- Modify: `src/ui/clip/video-editor.tsx`
- Modify: `src/ui/clip/video-editor-toolbar.tsx`
- Modify: `src/ui/clip/video-editor-inspector.tsx`
- Modify: `app/globals.css`
- Modify: `test/ui/video-editor.test.tsx`

**Step 1: Write failing layout tests**

Assert that the professional workspace appears only in `edit`, scheme selection exists only below the player, source clips occupy the left rail, the contextual inspector occupies the right rail, and the four-track timeline occupies the bottom.

**Step 2: Run tests to verify RED**

```bash
corepack pnpm vitest run test/ui/video-editor.test.tsx test/ui/video-editor-inspector.test.tsx
```

**Step 3: Implement the layout**

- Keep workflow-stage panels unchanged outside edit.
- Use a stable desktop grid with restrained dark neutral surfaces and one warm action color.
- Remove repeated controls and text-heavy helper copy.
- Preserve keyboard focus, labels, responsive preview, and lightweight mobile editing.

**Step 4: Run tests to verify GREEN**

Run the focused UI tests and expect PASS.

### Task 7: Verify the Complete Flow

**Files:**
- Modify only files needed for defects found during verification.

**Step 1: Run targeted suites**

```bash
corepack pnpm vitest run test/video/campaign-planner.test.ts test/video/output-plan-store.test.ts test/video/voiceover-service.test.ts test/video/render-service.test.ts test/app/video-output-plan-voiceover-route.test.ts test/ui/video-editor-output-panel.test.tsx test/ui/editor-timeline.test.tsx test/ui/video-editor.test.tsx
```

**Step 2: Run static checks**

```bash
NODE_OPTIONS=--jitless corepack pnpm exec tsc --noEmit
git diff --check
```

**Step 3: Run production build**

```bash
corepack pnpm build
```

Record the known Node/V8 or page-data environment blocker separately if it recurs after application compilation.

**Step 4: Review and commit**

Review only task-related diffs. Do not stage `AGENTS.md` or `123.png`.
