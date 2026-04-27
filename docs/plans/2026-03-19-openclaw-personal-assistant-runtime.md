# OpenClaw Personal Assistant Runtime Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Transform `SkillHarbor` from a browser-centric chat router into an OpenClaw-inspired personal assistant runtime that supports generic task understanding, policy-based proposal/confirmation, capability snapshots, and phase-1 file/mail/browser assistance.

**Architecture:** Keep the current chat API and six-layer entry pipeline, but refactor the middle of the runtime around a generic assistant task model: `preflight -> memory recall -> task normalization -> policy engine -> capability resolver -> proposal planner -> execution adapter -> writeback`. Reuse current browser execution as one adapter, add file and mail adapters, and make policy decisions explicit instead of relying on model behavior or browser-first routing.

**Tech Stack:** Next.js App Router, TypeScript, Vitest, existing chat route/orchestrator stack, project-local skill registry, browser extraction/crawl services, Node filesystem/process utilities where allowed

---

### Task 1: Add failing tests for generic assistant task normalization

**Files:**
- Create: `test/chat/task-normalizer.test.ts`
- Create: `src/chat/task-normalizer.ts`
- Modify: `src/chat/intent-schema.ts`
- Modify: `src/chat/preflight.ts`

**Step 1: Write the failing tests**

Add tests that require:
- file-open prompts to normalize into `intentKind=open`, `targetKind=file`
- mail-reply prompts to normalize into `intentKind=reply`, `targetKind=email`
- download prompts to normalize into `intentKind=download`, `targetKind=content`
- discussion-only prompts to stay in `actionMode=discuss`

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/task-normalizer.test.ts`
Expected: FAIL because the task normalizer does not exist yet.

**Step 3: Write minimal implementation**

Create:
- `src/chat/task-normalizer.ts`

Modify:
- `src/chat/intent-schema.ts` to add generic assistant task and policy types
- `src/chat/preflight.ts` to surface extraction hints needed by the normalizer

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/task-normalizer.test.ts`
Expected: PASS

### Task 2: Add failing tests for explicit policy outcomes

**Files:**
- Create: `test/chat/policy-engine.test.ts`
- Create: `src/chat/policy-engine.ts`
- Modify: `src/chat/decision-layer.ts`

**Step 1: Write the failing tests**

Add tests that require:
- copyright-infringing media download requests to return `refuse_with_alternative`
- mail reply requests to default to `draft_only` or `allow_with_confirm`
- file open requests to require confirmation before execution
- browser/news research requests to return `allow_with_confirm`

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/policy-engine.test.ts`
Expected: FAIL because the policy engine does not exist yet.

**Step 3: Write minimal implementation**

Create:
- `src/chat/policy-engine.ts`

Modify:
- `src/chat/decision-layer.ts` to consume explicit policy results instead of only confidence/risk/missing-slot rules

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/policy-engine.test.ts`
Expected: PASS

### Task 3: Add failing tests for capability snapshots and proposal planning

**Files:**
- Create: `test/chat/capability-snapshot.test.ts`
- Create: `test/chat/proposal-planner.test.ts`
- Create: `src/chat/capability-snapshot.ts`
- Create: `src/chat/proposal-planner.ts`
- Modify: `src/chat/orchestrator.ts`
- Modify: `src/chat/types.ts`

**Step 1: Write the failing tests**

Add tests that require:
- the runtime to build a capability snapshot for browser/file/mail/skills
- executable tasks to first return a proposal describing what will happen after confirmation
- unavailable capabilities to produce bounded fallback text instead of pretending execution is possible

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/capability-snapshot.test.ts test/chat/proposal-planner.test.ts`
Expected: FAIL because capability snapshots and proposal planner modules do not exist yet.

**Step 3: Write minimal implementation**

Create:
- `src/chat/capability-snapshot.ts`
- `src/chat/proposal-planner.ts`

Modify:
- `src/chat/orchestrator.ts` to build capability snapshots and proposal-first responses
- `src/chat/types.ts` to expose proposal/debug structures

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/capability-snapshot.test.ts test/chat/proposal-planner.test.ts`
Expected: PASS

### Task 4: Add failing tests for phase-1 execution adapters

**Files:**
- Create: `test/chat/file-adapter.test.ts`
- Create: `test/chat/mail-adapter.test.ts`
- Create: `src/chat/adapters/file-adapter.ts`
- Create: `src/chat/adapters/mail-adapter.ts`
- Modify: `src/chat/agent-registry.ts`
- Modify: `src/chat/orchestrator.ts`

**Step 1: Write the failing tests**

Add tests that require:
- file-open requests to resolve candidate files and propose/execute opening after confirmation
- mail-reply requests to generate a reply draft and only send after explicit confirmation
- browser flows to continue working as one execution adapter among several

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/file-adapter.test.ts test/chat/mail-adapter.test.ts`
Expected: FAIL because file/mail adapters do not exist yet.

**Step 3: Write minimal implementation**

Create:
- `src/chat/adapters/file-adapter.ts`
- `src/chat/adapters/mail-adapter.ts`

Modify:
- `src/chat/agent-registry.ts` to become a generic adapter registry
- `src/chat/orchestrator.ts` to hand off to adapters instead of only browser-oriented agent types

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/file-adapter.test.ts test/chat/mail-adapter.test.ts`
Expected: PASS

### Task 5: Add failing tests for life-preference memory writeback

**Files:**
- Create: `test/chat/memory-writeback.test.ts`
- Create: `src/chat/memory-store.ts`
- Modify: `src/chat/orchestrator.ts`
- Modify: `src/chat/types.ts`

**Step 1: Write the failing tests**

Add tests that require:
- repeated lifestyle choices to update stored preferences from use
- preferences to influence later proposals without requiring a profile form
- execution permissions not to become silently auto-approved from preference learning

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/memory-writeback.test.ts`
Expected: FAIL because memory writeback does not exist yet.

**Step 3: Write minimal implementation**

Create:
- `src/chat/memory-store.ts`

Modify:
- `src/chat/orchestrator.ts` to write back confirmed choices and recall preferences
- `src/chat/types.ts` for memory context where needed

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/memory-writeback.test.ts`
Expected: PASS

### Task 6: Verify phase-1 assistant runtime behavior end-to-end

**Files:**
- Modify: `test/chat/orchestrator.test.ts`
- Modify: `test/app/chat-route.test.ts`
- Modify: `docs/plans/2026-03-19-openclaw-personal-assistant-runtime.md`

**Step 1: Write/update focused orchestration tests**

Cover:
- download-copyright refusal with legal alternatives
- mail reply proposal and confirm flow
- file open proposal and confirm flow
- browser/news recommendation-first flow

**Step 2: Run focused verification**

Run: `pnpm test test/chat/task-normalizer.test.ts test/chat/policy-engine.test.ts test/chat/capability-snapshot.test.ts test/chat/proposal-planner.test.ts test/chat/file-adapter.test.ts test/chat/mail-adapter.test.ts test/chat/memory-writeback.test.ts test/chat/orchestrator.test.ts test/app/chat-route.test.ts`
Expected: PASS

**Step 3: Run type-check verification**

Run: `pnpm exec tsc --noEmit`
Expected: PASS

**Step 4: Record deviations**

Update this plan with any deferred work, especially:
- desktop tool execution beyond browser/file/mail
- safe local file opening on all deployment targets
- real outbound mail sending integration
- richer life-preference retrieval and ranking
