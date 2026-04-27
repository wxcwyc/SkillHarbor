# Project Skill Registry Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a project-local skill system so `/chat` can discover skill folders under `skills/`, route requests through them, and keep system skills separate from business skills.

**Architecture:** Add a Node-side skill loader that scans `skills/**/SKILL.md`, parses frontmatter into a lightweight registry, and reads full skill instructions only when a skill is selected. Update the chat orchestrator to choose between direct chat and registry-driven skills, while preserving existing built-in handlers behind stable skill ids.

**Tech Stack:** Next.js App Router, TypeScript, Vitest, Node `fs/promises`

---

### Task 1: Add failing tests for skill loading

**Files:**
- Create: `test/chat/skill-loader.test.ts`
- Test: `test/chat/skill-loader.test.ts`

**Step 1: Write the failing test**

Add tests that expect a loader to scan a fixture skill directory, parse frontmatter fields, and expose lazy-loaded instructions plus sibling resource paths.

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/skill-loader.test.ts`
Expected: FAIL because `src/chat/skill-loader.ts` does not exist yet.

**Step 3: Write minimal implementation**

Create a loader module that scans `skills/**/SKILL.md`, parses frontmatter, and loads full content on demand.

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/skill-loader.test.ts`
Expected: PASS

### Task 2: Add failing tests for router-driven chat skills

**Files:**
- Modify: `test/chat/orchestrator.test.ts`
- Test: `test/chat/orchestrator.test.ts`

**Step 1: Write the failing test**

Add tests that expect `/chat` orchestration to resolve a matched skill from a registry rather than only using hard-coded regex branches.

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/orchestrator.test.ts`
Expected: FAIL because the orchestrator does not yet use a skill registry.

**Step 3: Write minimal implementation**

Introduce registry-aware routing, then map stable skill ids like `write-report` and `hot-videos` onto existing handlers.

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/orchestrator.test.ts`
Expected: PASS

### Task 3: Implement project-local skill loader and registry

**Files:**
- Create: `src/chat/skill-loader.ts`
- Create: `src/chat/skill-registry.ts`
- Create: `src/chat/skill-router.ts`

**Step 1: Write minimal implementation**

Add loader, cacheable registry, and trigger-based router with support for `layer`, `triggers`, `requiresTools`, and lazy `instructions`.

**Step 2: Run focused tests**

Run: `pnpm test test/chat/skill-loader.test.ts test/chat/orchestrator.test.ts`
Expected: PASS

### Task 4: Add baseline project skills

**Files:**
- Create: `skills/system/planning-with-files/SKILL.md`
- Create: `skills/system/find-skills/SKILL.md`
- Create: `skills/system/using-superpowers/SKILL.md`
- Create: `skills/business/write-report/SKILL.md`
- Create: `skills/business/hot-videos/SKILL.md`

**Step 1: Define frontmatter**

Add `name`, `description`, `layer`, `triggers`, and optional capability metadata.

**Step 2: Add concise instructions**

Adapt the intent of the original Codex/OpenClaw skills into project-local instructions without copying tool-runtime-specific hooks.

**Step 3: Run focused tests**

Run: `pnpm test test/chat/skill-loader.test.ts test/chat/orchestrator.test.ts`
Expected: PASS

### Task 5: Verify application behavior

**Files:**
- Modify: `src/chat/orchestrator.ts`
- Modify: `src/chat/types.ts`
- Modify: `app/api/chat/route.ts` if needed

**Step 1: Run application-facing tests**

Run: `pnpm test test/chat/orchestrator.test.ts test/chat/skill-loader.test.ts test/app/chat-route.test.ts test/app/pages.test.tsx`
Expected: PASS

**Step 2: Run type-check/build verification**

Run: `pnpm build`
Expected: PASS

Run: `pnpm exec tsc --noEmit`
Expected: PASS after build generates `.next/types`
