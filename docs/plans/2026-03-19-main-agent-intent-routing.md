# Main Agent Intent Routing Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Refactor `/chat` into a six-layer routing pipeline with deterministic preflight, richer decision policy, and execution-only child agents so the assistant can decide between chat, clarification, confirmation, and handoff without feeling rigid.

**Architecture:** Keep the current orchestrator and child-agent registry as the execution foundation, but split the intake path into six explicit layers: input normalization, preflight packet building, decision-skill analysis, decision-layer arbitration, handoff building, and executor dispatch. Move deterministic cleanup logic out of `intent-analyzer`, upgrade the decision layer to return `execute | ask | confirm | handoff | stay_in_chat`, and make executors consume structured routing decisions instead of re-deriving user intent.

**Tech Stack:** Next.js App Router, TypeScript, Vitest, existing LLM connection layer, existing browser crawl/extract executors, project-local skill registry

---

### Task 1: Add failing tests for the preflight layer

**Files:**
- Create: `test/chat/preflight.test.ts`
- Create: `src/chat/preflight.ts`
- Modify: `src/chat/intent-schema.ts`

**Step 1: Write the failing tests**

Add tests that require:
- URL normalization and bare-domain completion to be handled in preflight
- known-site seed URL inference to be attached as a preflight hint instead of baked into analyzer fallback
- pending-task slot continuation hints to be surfaced from context without finalizing routing
- risk pre-screening and command/directive detection to be recorded in a structured packet

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/preflight.test.ts`
Expected: FAIL because `src/chat/preflight.ts` does not exist yet.

**Step 3: Write minimal implementation**

Create:
- `src/chat/preflight.ts` for deterministic packet building

Modify:
- `src/chat/intent-schema.ts` to add the packet and richer decision types shared by later layers

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/preflight.test.ts`
Expected: PASS

### Task 2: Add failing tests for richer decision policy behavior

**Files:**
- Modify: `test/chat/decision-layer.test.ts`
- Modify: `src/chat/decision-layer.ts`
- Modify: `skills/system/decision-policy/SKILL.md`

**Step 1: Write the failing tests**

Add tests that require:
- conversational prompts to return `stay_in_chat` instead of generic `execute`
- high-confidence executable tasks to return `handoff` with the selected child agent
- missing slots to return `ask`
- high-risk tasks to return `confirm`
- ambiguous low-confidence execution-looking requests to prefer `ask` over stiff fallback chat

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/decision-layer.test.ts`
Expected: FAIL because the current layer only returns `execute | ask | confirm`.

**Step 3: Write minimal implementation**

Modify:
- `src/chat/decision-layer.ts` to arbitrate between skill output and hard constraints
- `skills/system/decision-policy/SKILL.md` to describe the richer action space and softer chat behavior

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/decision-layer.test.ts`
Expected: PASS

### Task 3: Add failing tests for analyzer-to-decision-skill refactor

**Files:**
- Modify: `test/chat/intent-analyzer.test.ts`
- Modify: `src/chat/intent-analyzer.ts`
- Modify: `src/chat/llm.ts`

**Step 1: Write the failing tests**

Add tests that require:
- the analyzer to consume a prepared preflight packet instead of raw-message repair logic
- conversation-only prompts to stay conversational rather than being coerced into execution
- execution intents to preserve candidate agent and skill suggestions without final routing
- pending-task follow-ups to remain resumable through preflight hints

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/intent-analyzer.test.ts`
Expected: FAIL because the current analyzer still mixes preflight, fallback routing, and final action shaping.

**Step 3: Write minimal implementation**

Modify:
- `src/chat/intent-analyzer.ts` so it becomes the decision-skill layer over prepared input
- `src/chat/llm.ts` so the structured prompt returns richer next-step suggestions without owning final arbitration

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/intent-analyzer.test.ts`
Expected: PASS

### Task 4: Add failing tests for orchestrator six-layer routing

**Files:**
- Modify: `test/chat/orchestrator.test.ts`
- Modify: `src/chat/orchestrator.ts`
- Modify: `src/chat/agent-registry.ts`
- Modify: `src/chat/types.ts`

**Step 1: Write the failing tests**

Add tests that require:
- the orchestrator to execute `normalize -> preflight -> decision skill -> decision layer -> handoff -> executor`
- chat-only turns to bypass executor handoff and reply conversationally
- handoff decisions to dispatch a fixed child agent without re-guessing intent inside the executor
- pending task context to carry forward through the richer decision output

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/orchestrator.test.ts`
Expected: FAIL because the current orchestrator still directly interprets `IntentAnalysis` as an executor command.

**Step 3: Write minimal implementation**

Modify:
- `src/chat/orchestrator.ts` to use the six-layer pipeline
- `src/chat/agent-registry.ts` so executors consume a final handoff rather than acting as a second router
- `src/chat/types.ts` to expose richer debug and next-context data

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/orchestrator.test.ts`
Expected: PASS

### Task 5: Verify API compatibility and focused quality

**Files:**
- Modify: `test/app/chat-route.test.ts`
- Modify: `app/api/chat/route.ts`
- Modify: `docs/plans/2026-03-19-main-agent-intent-routing.md`

**Step 1: Run focused verification**

Run: `pnpm test test/chat/preflight.test.ts test/chat/intent-analyzer.test.ts test/chat/decision-layer.test.ts test/chat/orchestrator.test.ts test/app/chat-route.test.ts`
Expected: PASS

**Step 2: Run type-check verification**

Run: `pnpm exec tsc --noEmit`
Expected: PASS

**Step 3: Record deviations**

Update this plan with any deferred work, especially:
- dynamic executor expansion beyond the current fixed child-agent set
- additional conversational styles beyond the current concise Chinese assistant baseline
- future planner/multi-agent delegation above the six-layer router
