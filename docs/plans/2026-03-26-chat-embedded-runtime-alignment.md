# Chat Embedded Runtime Alignment Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Upgrade `SkillHarbor` chat execution from a synchronous orchestrator into an OpenClaw-inspired embedded runtime with session-lane serialization, run lifecycle records, structured execution events, and runtime-owned context assembly.

**Architecture:** Keep the existing `preflight -> task normalization -> policy -> proposal` front half, but replace the current direct executor tail with a real run runtime: `run creation -> session lane -> context assembly -> execution runtime -> event/writeback -> final result`. Reuse current adapters and browser flows, but make them execute inside a shared runtime contract instead of being called ad hoc from `orchestrator.ts`.

**Tech Stack:** Next.js App Router, TypeScript, Vitest, current chat/orchestrator stack, shared SQLite state, existing browser/file/mail/recommendation adapters, project-local skill registry

---

### Task 1: Define runtime run model and failing lifecycle tests

**Files:**
- Create: `test/chat/runtime-runner.test.ts`
- Create: `src/chat/runtime/types.ts`
- Create: `src/chat/runtime/run-store.ts`
- Modify: `src/chat/types.ts`
- Modify: `src/db/schema.ts`
- Modify: `src/db/client.ts`

**Step 1: Write the failing tests**

Add tests that require:
- every execution-capable chat turn to create a `runId`
- run records to track `queued | running | completed | failed`
- lifecycle events to capture `start`, `end`, and `error`
- proposal-only turns to skip runtime run creation

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/runtime-runner.test.ts`
Expected: FAIL because no runtime run model or store exists.

**Step 3: Write minimal implementation**

Create:
- `src/chat/runtime/types.ts`
- `src/chat/runtime/run-store.ts`

Modify:
- `src/chat/types.ts` to carry `runId`, lifecycle metadata, and runtime event summaries
- `src/db/schema.ts` and `src/db/client.ts` to persist lightweight run records and event logs

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/runtime-runner.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add test/chat/runtime-runner.test.ts src/chat/runtime/types.ts src/chat/runtime/run-store.ts src/chat/types.ts src/db/schema.ts src/db/client.ts
git commit -m "feat: add chat runtime run lifecycle model"
```

### Task 2: Add session-lane queueing for serialized chat execution

**Files:**
- Create: `test/chat/runtime-lane.test.ts`
- Create: `src/chat/runtime/session-lane.ts`
- Modify: `src/chat/orchestrator.ts`
- Modify: `src/chat/runtime/run-store.ts`

**Step 1: Write the failing tests**

Add tests that require:
- two execution turns on the same session to serialize instead of racing
- different sessions to execute independently
- follow-up confirmations to reuse the same session lane

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/runtime-lane.test.ts`
Expected: FAIL because there is no session-lane queue.

**Step 3: Write minimal implementation**

Create:
- `src/chat/runtime/session-lane.ts`

Modify:
- `src/chat/orchestrator.ts` to derive a stable session key from context and dispatch runtime work through the lane
- `src/chat/runtime/run-store.ts` to update `queued -> running -> completed/failed`

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/runtime-lane.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add test/chat/runtime-lane.test.ts src/chat/runtime/session-lane.ts src/chat/orchestrator.ts src/chat/runtime/run-store.ts
git commit -m "feat: serialize chat execution per session lane"
```

### Task 3: Move prompt and context assembly into a runtime-owned builder

**Files:**
- Create: `test/chat/runtime-context.test.ts`
- Create: `src/chat/runtime/context-assembler.ts`
- Modify: `src/chat/llm.ts`
- Modify: `src/chat/orchestrator.ts`
- Modify: `src/chat/types.ts`

**Step 1: Write the failing tests**

Add tests that require runtime prompt/context assembly to include:
- prepared message packet
- recalled preference snapshot
- pending action / pending recommendation / opened page context
- capability snapshot and matched skills summary

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/runtime-context.test.ts`
Expected: FAIL because runtime context assembly is still split across orchestrator branches.

**Step 3: Write minimal implementation**

Create:
- `src/chat/runtime/context-assembler.ts`

Modify:
- `src/chat/llm.ts` to consume runtime-assembled context instead of ad hoc inputs
- `src/chat/orchestrator.ts` to build one normalized runtime context object before execution
- `src/chat/types.ts` to type the runtime context payload

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/runtime-context.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add test/chat/runtime-context.test.ts src/chat/runtime/context-assembler.ts src/chat/llm.ts src/chat/orchestrator.ts src/chat/types.ts
git commit -m "refactor: centralize chat runtime context assembly"
```

### Task 4: Unify adapters under one execution runtime contract

**Files:**
- Create: `test/chat/runtime-execution.test.ts`
- Create: `src/chat/runtime/execution-runtime.ts`
- Modify: `src/chat/adapters/file-adapter.ts`
- Modify: `src/chat/adapters/mail-adapter.ts`
- Modify: `src/chat/adapters/recommendation-adapter.ts`
- Modify: `src/chat/orchestrator.ts`

**Step 1: Write the failing tests**

Add tests that require:
- file open execution to emit structured `tool_start/tool_end`
- mail draft/send execution to emit the same runtime event shape
- recommendation execution to run through the same execution runtime instead of direct adapter calls
- execution failures to persist `error` events and return bounded user-facing replies

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/runtime-execution.test.ts`
Expected: FAIL because adapters are still invoked directly from orchestrator branches.

**Step 3: Write minimal implementation**

Create:
- `src/chat/runtime/execution-runtime.ts`

Modify:
- file/mail/recommendation adapters to expose a common execution contract
- `src/chat/orchestrator.ts` to hand structured actions to the execution runtime

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/runtime-execution.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add test/chat/runtime-execution.test.ts src/chat/runtime/execution-runtime.ts src/chat/adapters/file-adapter.ts src/chat/adapters/mail-adapter.ts src/chat/adapters/recommendation-adapter.ts src/chat/orchestrator.ts
git commit -m "feat: add unified chat execution runtime"
```

### Task 5: Add runtime wait/status surfaces for chat runs

**Files:**
- Create: `test/app/chat-runtime-route.test.ts`
- Create: `app/api/chat/runs/[runId]/route.ts`
- Modify: `src/chat/runtime/run-store.ts`
- Modify: `src/chat/types.ts`

**Step 1: Write the failing tests**

Add tests that require:
- a run status route to return lifecycle state for a `runId`
- completed runs to expose final result metadata
- failed runs to expose safe error text without leaking internals

**Step 2: Run test to verify it fails**

Run: `pnpm test test/app/chat-runtime-route.test.ts`
Expected: FAIL because no run status API exists.

**Step 3: Write minimal implementation**

Create:
- `app/api/chat/runs/[runId]/route.ts`

Modify:
- `src/chat/runtime/run-store.ts` to expose `getRun`/`listEventsForRun`
- `src/chat/types.ts` to surface run status in chat responses when available

**Step 4: Run test to verify it passes**

Run: `pnpm test test/app/chat-runtime-route.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add test/app/chat-runtime-route.test.ts app/api/chat/runs/[runId]/route.ts src/chat/runtime/run-store.ts src/chat/types.ts
git commit -m "feat: expose chat runtime run status"
```

### Task 6: Migrate orchestrator execution paths onto the embedded runtime

**Files:**
- Modify: `test/chat/orchestrator.test.ts`
- Modify: `test/app/chat-route.test.ts`
- Modify: `src/chat/orchestrator.ts`
- Modify: `src/chat/agent-registry.ts`
- Modify: `src/chat/proposal-planner.ts`

**Step 1: Write/update failing orchestration tests**

Cover:
- proposal-first turns still return immediately without runtime execution
- confirmed file/mail actions now return `runId` and runtime-backed metadata
- recommendation search/open/summarize chain still works after runtime migration
- browser crawl/extract and report paths still respect old behavior while sharing the new runtime tail

**Step 2: Run focused verification**

Run: `pnpm test test/chat/orchestrator.test.ts test/app/chat-route.test.ts`
Expected: FAIL until orchestrator is migrated.

**Step 3: Write minimal implementation**

Modify:
- `src/chat/orchestrator.ts` to split `planning` from `execution`
- `src/chat/agent-registry.ts` so browser/report/skill handoffs can run inside runtime execution
- `src/chat/proposal-planner.ts` to keep proposal-only turns outside the runtime lane

**Step 4: Run focused verification**

Run: `pnpm test test/chat/orchestrator.test.ts test/app/chat-route.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add test/chat/orchestrator.test.ts test/app/chat-route.test.ts src/chat/orchestrator.ts src/chat/agent-registry.ts src/chat/proposal-planner.ts
git commit -m "refactor: migrate chat execution onto embedded runtime"
```

### Task 7: Verify runtime alignment and record deferred gaps

**Files:**
- Modify: `docs/plans/2026-03-26-chat-embedded-runtime-alignment.md`

**Step 1: Run focused runtime verification**

Run: `pnpm test test/chat/runtime-runner.test.ts test/chat/runtime-lane.test.ts test/chat/runtime-context.test.ts test/chat/runtime-execution.test.ts test/chat/orchestrator.test.ts test/app/chat-runtime-route.test.ts test/app/chat-route.test.ts`
Expected: PASS

**Step 2: Run broader regression verification**

Run: `pnpm test test/chat/llm.test.ts test/llm/provider.test.ts test/app/llm-routes-persistence.test.ts test/app/model-connection-page.test.tsx test/discovery/item-detail-cache.test.ts`
Expected: PASS

**Step 3: Run type-check verification**

Run: `pnpm exec tsc --noEmit`
Expected: PASS

**Step 4: Record deferred work**

Update this plan with any remaining gaps, especially:
- streaming assistant/tool deltas to the UI
- abort/cancel semantics
- full transcript persistence
- desktop tool adapter integration
- richer memory compaction/writeback
