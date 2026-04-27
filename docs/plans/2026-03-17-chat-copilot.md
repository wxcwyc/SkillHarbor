# Chat Copilot Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a new `/chat` page that supports normal LLM conversation, a first executable action flow, and high-risk confirmation without depending on `instrumentation`.

**Architecture:** The MVP adds a lightweight chat orchestrator behind `/api/chat`. The orchestrator classifies input into `chat`, `write_report`, or `blocked-high-risk`, then either replies directly with the LLM/fallback logic or produces an artifact-style report result. The UI is a new `/chat` client surface that submits messages, shows execution plans, and supports confirmation for high-risk requests.

**Tech Stack:** Next.js App Router, React client components, existing LLM connection/auth stack, Vitest, Testing Library.

---

### Task 1: Add failing orchestrator tests

**Files:**
- Create: `test/chat/orchestrator.test.ts`
- Modify: none

**Step 1: Write the failing test**
- Cover normal chat reply mode
- Cover report action mode
- Cover high-risk confirmation requirement

**Step 2: Run test to verify it fails**
Run: `pnpm test test/chat/orchestrator.test.ts`

**Step 3: Implement minimal orchestrator support**

**Step 4: Run test to verify it passes**
Run: `pnpm test test/chat/orchestrator.test.ts`

### Task 2: Add failing route and page tests

**Files:**
- Create: `test/app/chat-route.test.ts`
- Modify: `test/app/pages.test.tsx`

**Step 1: Write the failing tests**
- Route returns orchestrated chat payload
- `/chat` page renders the new chat shell

**Step 2: Run tests to verify they fail**
Run: `pnpm test test/app/chat-route.test.ts test/app/pages.test.tsx`

**Step 3: Implement route and page**

**Step 4: Run tests to verify they pass**
Run: `pnpm test test/app/chat-route.test.ts test/app/pages.test.tsx`

### Task 3: Implement chat UI and orchestration

**Files:**
- Create: `app/chat/page.tsx`
- Create: `app/api/chat/route.ts`
- Create: `src/chat/orchestrator.ts`
- Create: `src/chat/types.ts`
- Create: `src/chat/llm.ts`
- Create: `src/ui/chat/chat-view.tsx`
- Modify: `app/globals.css`
- Modify: `src/ui/home/home-view.tsx`

**Step 1: Implement the minimal code to satisfy tests**
- Render `/chat`
- Add client-side submit flow
- Add action plan/results rendering
- Add high-risk confirmation button

**Step 2: Run focused tests**
Run: `pnpm test test/chat/orchestrator.test.ts test/app/chat-route.test.ts test/app/pages.test.tsx`

### Task 4: Verify end-to-end quality

**Files:**
- Modify: `package.json` only if needed

**Step 1: Run full verification**
Run: `pnpm test test/chat/orchestrator.test.ts test/app/chat-route.test.ts test/app/pages.test.tsx`
Run: `pnpm exec tsc --noEmit`
Run: `pnpm build`

**Step 2: Commit**
Commit after verification with a focused message such as `feat: add chat copilot mvp`
