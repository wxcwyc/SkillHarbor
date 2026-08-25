# Voiceover Duration and Error Logging Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Prevent overlong Chinese narration from reaching TTS and expose actionable, redacted voiceover failures while reducing successful materialization log noise.

**Architecture:** Reuse the existing narration budget and voiceover timing functions. Tighten the Chinese hard budget at generation validation, emit one safe failure event from the voiceover service, and filter materialization events at the worker console boundary.

**Tech Stack:** TypeScript, Next.js, Vitest, ffprobe.

---

### Task 1: Align Chinese narration hard budget

**Files:**
- Modify: `src/video/campaign/narration.ts`
- Test: `test/video/campaign-narration.test.ts`

1. Add failing assertions for the maximum character budgets of 22.08-second and 19.8-second outputs.
2. Run the focused test and confirm it fails against the current 8 chars/second budget.
3. Change the hard maximum to the established 4.4 chars/second ceiling.
4. Run the focused test and confirm it passes.

### Task 2: Log safe voiceover failures

**Files:**
- Modify: `src/video/voiceover/service.ts`
- Test: `test/video/voiceover-service.test.ts`

1. Add a failing test expecting one structured error for `tts_duration_mismatch_long` with IDs and timing metrics but no narration text.
2. Run the focused test and confirm it fails because no log is emitted.
3. Add the minimal failure logger at the point where measured audio is rejected.
4. Run the focused test and confirm it passes.

### Task 3: Reduce default materialization logs

**Files:**
- Modify: `scripts/video-materialization-worker.ts`
- Modify: `src/video/materialization/logging.ts`
- Test: `test/video/materialization-logging.test.ts`

1. Add failing tests for default event filtering and DEBUG event visibility.
2. Run the focused test and confirm it fails.
3. Add a small event-level predicate and use it at the worker console boundary.
4. Run the focused test and confirm it passes.

### Task 4: Verify and commit

1. Run all campaign narration, voiceover, materialization, and affected route tests.
2. Run `pnpm exec tsc --noEmit`.
3. Review the scoped diff and ensure user-owned dirty files remain untouched.
4. Commit the approved design and implementation with Chinese Lore-format messages on `master`.
