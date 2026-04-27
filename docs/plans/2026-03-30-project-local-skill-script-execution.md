# Project-Local Skill Script Execution Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a project-local skill execution path so selected `skills/**` entries can run directory-local handlers instead of relying on hard-coded orchestrator branches.

**Architecture:** Extend the existing skill loader to parse an optional `entry` field from `SKILL.md`, resolve it to a safe path inside the skill directory, and classify skills as prompt-only or handler-backed. Add a dedicated `skill-executor` that dynamically imports handler modules, validates their `run()` export, applies timeout/error wrapping, and lets `orchestrator` delegate migrated skills such as `write-report` and `hot-videos` through this unified path.

**Tech Stack:** Next.js App Router, TypeScript, Node ESM dynamic `import()`, Vitest

---

### Task 1: Extend Skill Types And Loader Metadata

**Files:**
- Modify: `src/chat/types.ts`
- Modify: `src/chat/skill-loader.ts`
- Test: `test/chat/skill-loader.test.ts`

**Step 1: Write the failing test**

Add loader assertions for a fixture skill that declares:

```md
---
name: Executable Skill
description: Runs a local handler
layer: business
triggers:
  - executable
entry: handler.js
---
```

Assert that:
- `entry` is exposed on the loaded skill
- `entryPath` resolves under the skill directory
- `executionMode` is `handler`

Also add a fixture with an invalid `entry: ../escape.js` and assert it is rejected or treated as non-executable.

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/skill-loader.test.ts`

Expected: FAIL because the loader does not yet expose execution metadata.

**Step 3: Write minimal implementation**

Update:
- `ProjectSkill` and `LoadedProjectSkill` in `src/chat/types.ts`
- `loadProjectSkills()` in `src/chat/skill-loader.ts`

Implement:
- frontmatter parsing for `entry`
- safe path resolution relative to the skill directory
- derived `executionMode: "prompt" | "handler"`

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/skill-loader.test.ts`

Expected: PASS

**Step 5: Commit**

```bash
git add src/chat/types.ts src/chat/skill-loader.ts test/chat/skill-loader.test.ts
git commit -m "feat: add executable skill metadata"
```

### Task 2: Add A Dedicated Skill Executor

**Files:**
- Create: `src/chat/skill-executor.ts`
- Test: `test/chat/skill-executor.test.ts`
- Reference: `src/chat/types.ts`

**Step 1: Write the failing test**

Create `test/chat/skill-executor.test.ts` with fixture handlers covering:
- valid handler exporting `run`
- module without `run`
- handler that throws
- handler that never resolves

Expect:
- valid handler returns a normalized `ChatTurnResult`
- missing `run` returns a configuration error
- thrown errors are wrapped
- timeouts are reported cleanly

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/skill-executor.test.ts`

Expected: FAIL because `src/chat/skill-executor.ts` does not exist.

**Step 3: Write minimal implementation**

Create `src/chat/skill-executor.ts` with:
- `executeProjectSkill()`
- dynamic `import()` from `entryPath`
- `run()` export validation
- timeout wrapper
- error/result normalization
- automatic `skill` metadata injection

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/skill-executor.test.ts`

Expected: PASS

**Step 5: Commit**

```bash
git add src/chat/skill-executor.ts test/chat/skill-executor.test.ts
git commit -m "feat: add project skill executor"
```

### Task 3: Route Handler-Backed Skills Through The Executor

**Files:**
- Modify: `src/chat/orchestrator.ts`
- Modify: `src/chat/skill-registry.ts`
- Test: `test/chat/orchestrator.test.ts`

**Step 1: Write the failing test**

Add an orchestrator test that:
- provides a matched skill with `executionMode: "handler"`
- expects the orchestrator to call the executor instead of `runSkill()` / hard-coded branch behavior

Also keep a test showing a prompt-only skill still uses the existing LLM reply path.

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/orchestrator.test.ts`

Expected: FAIL because orchestrator does not yet distinguish prompt vs handler skills.

**Step 3: Write minimal implementation**

Update orchestrator flow to:
- inspect matched skill execution mode
- call `executeProjectSkill()` for handler-backed skills
- keep prompt-only skills on the existing `generateSkillReply()` path

Only pass the minimal helper surface needed by migrated handlers:
- `writeReport`
- `collectHotVideos`
- `reply`

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/orchestrator.test.ts`

Expected: PASS

**Step 5: Commit**

```bash
git add src/chat/orchestrator.ts src/chat/skill-registry.ts test/chat/orchestrator.test.ts
git commit -m "feat: route executable skills through executor"
```

### Task 4: Migrate Write Report Into A Skill Handler

**Files:**
- Modify: `skills/business/write-report/SKILL.md`
- Create: `skills/business/write-report/handler.js`
- Test: `test/chat/orchestrator.test.ts`

**Step 1: Write the failing test**

Add a test that sends a report-style message, matches `write-report`, and expects:
- the skill handler to call `writeReport`
- the result artifact to remain a report
- the returned action to remain compatible with existing chat UI

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/orchestrator.test.ts -t "write report"`

Expected: FAIL because the skill does not yet declare an executable handler.

**Step 3: Write minimal implementation**

Update `skills/business/write-report/SKILL.md` to include:

```md
entry: handler.js
```

Create `skills/business/write-report/handler.js` exporting `run()` that:
- calls `helpers.writeReport(message)`
- returns a `ChatTurnResult`-compatible object

Do not refactor unrelated report behavior.

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/orchestrator.test.ts -t "write report"`

Expected: PASS

**Step 5: Commit**

```bash
git add skills/business/write-report/SKILL.md skills/business/write-report/handler.js test/chat/orchestrator.test.ts
git commit -m "feat: migrate write-report to skill handler"
```

### Task 5: Migrate Hot Videos Into A Skill Handler

**Files:**
- Modify: `skills/business/hot-videos/SKILL.md`
- Create: `skills/business/hot-videos/handler.js`
- Test: `test/chat/orchestrator.test.ts`

**Step 1: Write the failing test**

Add a test that sends a hot-video request and expects:
- the matched skill handler to call `collectHotVideos`
- the result artifact to remain a list
- the reply shape to remain unchanged for the UI

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/orchestrator.test.ts -t "hot videos"`

Expected: FAIL because the skill is not yet handler-backed.

**Step 3: Write minimal implementation**

Update `skills/business/hot-videos/SKILL.md` to include:

```md
entry: handler.js
```

Create `skills/business/hot-videos/handler.js` exporting `run()` that:
- calls `helpers.collectHotVideos()`
- returns a `ChatTurnResult`-compatible list artifact result

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/orchestrator.test.ts -t "hot videos"`

Expected: PASS

**Step 5: Commit**

```bash
git add skills/business/hot-videos/SKILL.md skills/business/hot-videos/handler.js test/chat/orchestrator.test.ts
git commit -m "feat: migrate hot-videos to skill handler"
```

### Task 6: Verify Prompt-Only Skills Still Work

**Files:**
- Modify: `test/chat/orchestrator.test.ts`
- Test: `test/chat/orchestrator.test.ts`

**Step 1: Write the failing test**

Add or tighten a test proving a skill without `entry` still:
- loads instructions
- routes through `runSkill()`
- returns `action: "skill"` behavior as before

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/orchestrator.test.ts -t "prompt-only"`

Expected: FAIL if the executor refactor accidentally changed prompt-only skill behavior.

**Step 3: Write minimal implementation**

Adjust orchestrator or executor boundaries so prompt-only skills continue to use the LLM-backed path unchanged.

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/orchestrator.test.ts -t "prompt-only"`

Expected: PASS

**Step 5: Commit**

```bash
git add test/chat/orchestrator.test.ts src/chat/orchestrator.ts
git commit -m "test: preserve prompt-only skill behavior"
```

### Task 7: Run Focused Verification

**Files:**
- Test: `test/chat/skill-loader.test.ts`
- Test: `test/chat/skill-executor.test.ts`
- Test: `test/chat/orchestrator.test.ts`
- Test: `test/app/chat-route.test.ts`
- Test: `test/app/chat-run-submit-route.test.ts`

**Step 1: Run focused suite**

Run:

```bash
pnpm test test/chat/skill-loader.test.ts test/chat/skill-executor.test.ts test/chat/orchestrator.test.ts test/app/chat-route.test.ts test/app/chat-run-submit-route.test.ts
```

Expected: PASS

**Step 2: Run type-check**

Run:

```bash
pnpm exec tsc --noEmit
```

Expected: PASS

**Step 3: Review migrated skills**

Check that:
- `write-report` and `hot-videos` each declare `entry`
- handler files stay small and only use passed helpers
- no shell execution path was introduced

**Step 4: Commit**

```bash
git add src/chat/types.ts src/chat/skill-loader.ts src/chat/skill-executor.ts src/chat/skill-registry.ts src/chat/orchestrator.ts skills/business/write-report/SKILL.md skills/business/write-report/handler.js skills/business/hot-videos/SKILL.md skills/business/hot-videos/handler.js test/chat/skill-loader.test.ts test/chat/skill-executor.test.ts test/chat/orchestrator.test.ts
git commit -m "feat: add project-local skill handler execution"
```
