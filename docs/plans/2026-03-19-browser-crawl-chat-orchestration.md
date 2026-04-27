# Browser Crawl Chat Orchestration Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a chat-driven public crawl workflow that analyzes a seed page first, asks clarifying questions, then executes a constrained multi-page crawl and returns table or JSON output.

**Architecture:** Keep the existing single-page browser extraction as the primitive. Add a generic crawl module that performs bounded BFS over discovered links with dedupe and domain guards, plus a chat planner layer that turns the first-page analysis and user answers into a crawl plan. Update chat orchestration so crawl work happens in two phases: seed analysis with follow-up questions, then confirmed crawl execution with export artifacts.

**Tech Stack:** Next.js App Router, TypeScript, Vitest, existing Lightpanda browser extraction client

---

### Task 1: Add failing tests for generic crawl types and execution guards

**Files:**
- Create: `test/browser/crawl.test.ts`
- Create: `src/browser/crawl-types.ts`
- Create: `src/browser/crawl.ts`

**Step 1: Write the failing tests**

Add tests that require:
- seed-page analysis to group normalized child links and suggest crawl targets
- BFS crawl execution to respect `maxPages`, `maxDepth`, and same-domain constraints
- URL dedupe to prevent revisiting the same normalized URL
- export generation for `table` and `json`

**Step 2: Run test to verify it fails**

Run: `pnpm test test/browser/crawl.test.ts`
Expected: FAIL because `src/browser/crawl.ts` and `src/browser/crawl-types.ts` do not exist yet.

**Step 3: Write minimal implementation**

Create:
- `src/browser/crawl-types.ts` for analysis, plan, result, row, and export types
- `src/browser/crawl.ts` for link grouping, plan helpers, bounded BFS crawling, and export generation

**Step 4: Run test to verify it passes**

Run: `pnpm test test/browser/crawl.test.ts`
Expected: PASS

### Task 2: Add failing tests for chat-side crawl planning

**Files:**
- Create: `test/chat/browser-crawl-planner.test.ts`
- Create: `src/chat/browser-crawl-planner.ts`

**Step 1: Write the failing tests**

Add tests that require:
- first-page analysis to produce follow-up questions when the crawl goal or output format is still ambiguous
- confirmed user answers to produce a bounded crawl plan with recommended defaults
- planner output to clamp unsafe user requests to hard system limits

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/browser-crawl-planner.test.ts`
Expected: FAIL because `src/chat/browser-crawl-planner.ts` does not exist yet.

**Step 3: Write minimal implementation**

Create `src/chat/browser-crawl-planner.ts` with:
- follow-up question generation from seed analysis
- plan normalization helpers for limits and output format
- lightweight row extraction defaults for table and json exports

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/browser-crawl-planner.test.ts`
Expected: PASS

### Task 3: Add failing tests for multi-turn chat orchestration

**Files:**
- Modify: `test/chat/orchestrator.test.ts`
- Modify: `src/chat/types.ts`
- Modify: `src/chat/orchestrator.ts`

**Step 1: Write the failing tests**

Add tests that require:
- a browser crawl request with only a seed URL to return an analysis artifact plus clarifying questions instead of crawling immediately
- a confirmed follow-up request to execute the generic crawl module and return a `table` or `json` artifact
- existing single-page extraction prompts to continue working

**Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/orchestrator.test.ts`
Expected: FAIL because chat does not yet support staged crawl planning and execution.

**Step 3: Write minimal implementation**

Modify:
- `src/chat/types.ts` to add crawl-analysis and crawl-result artifact shapes if needed
- `src/chat/orchestrator.ts` to route crawl requests through `analyze -> question -> confirm -> crawl -> export`

**Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/orchestrator.test.ts`
Expected: PASS

### Task 4: Add failing tests for crawl API export surface

**Files:**
- Modify: `test/app/browser-extract-route.test.ts`
- Modify: `app/api/browser/extract/route.ts`

**Step 1: Write the failing tests**

Add tests that require:
- the route to continue supporting single-page extraction
- optional crawl requests with a plan payload to execute the generic crawler and return crawl exports
- invalid crawl plan payloads to be rejected cleanly

**Step 2: Run test to verify it fails**

Run: `pnpm test test/app/browser-extract-route.test.ts`
Expected: FAIL because the route only supports `{ url }`.

**Step 3: Write minimal implementation**

Modify `app/api/browser/extract/route.ts` to:
- keep `{ url }` single-page extraction behavior
- accept a bounded crawl plan payload
- dispatch to the generic crawl module only after validation

**Step 4: Run test to verify it passes**

Run: `pnpm test test/app/browser-extract-route.test.ts`
Expected: PASS

### Task 5: Verify focused end-to-end behavior

**Files:**
- Modify: `docs/plans/2026-03-19-browser-crawl-chat-orchestration.md`

**Step 1: Run focused verification**

Run: `pnpm test test/browser/crawl.test.ts test/chat/browser-crawl-planner.test.ts test/chat/orchestrator.test.ts test/app/browser-extract-route.test.ts`
Expected: PASS

**Step 2: Run type-check verification**

Run: `pnpm exec tsc --noEmit`
Expected: PASS

**Step 3: Record results**

Update this plan document or session notes with any deviations, constraints, or deferred work discovered during implementation.
