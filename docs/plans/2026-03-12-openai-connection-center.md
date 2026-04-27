# OpenAI Connection Center Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Rebuild `/admin/model` into a real OpenAI connection center that exposes Codex session detection, browser OAuth, and API key setup through a clear UI and minimal APIs.

**Architecture:** Keep the current OpenAI-only backend but reshape it into three explicit connection methods. The UI becomes a small workflow with method selection and per-method actions, while the connection API returns both persisted connections and a live Codex session probe so the page reflects machine state instead of only DB state.

**Tech Stack:** Next.js App Router, React 19, Vitest, existing SQLite-backed auth store.

---

### Task 1: Expand connection state API

**Files:**
- Modify: `app/api/llm/connection/route.ts`
- Modify: `src/llm/auth/codex-session.ts`
- Modify: `src/llm/auth/store.ts`
- Test: `test/llm/auth/codex-session.test.ts`

**Step 1: Write failing tests**
- Add a route-level expectation that the connection payload includes a live Codex session candidate when `~/.codex/auth.json` is readable.

**Step 2: Implement minimal code**
- Add a safe UI projection for a resolved Codex session.
- Merge persisted records with the current machine Codex session probe in `GET /api/llm/connection`.

**Step 3: Verify**
- Run: `pnpm vitest run test/llm/auth/codex-session.test.ts`

### Task 2: Add explicit connection actions

**Files:**
- Create: `app/api/llm/connection/codex-session/route.ts`
- Create: `app/api/llm/connection/api-key/route.ts`
- Modify: `src/llm/auth/store.ts`
- Test: `test/llm/auth/api-key.test.ts`
- Test: `test/llm/auth/codex-session.test.ts`

**Step 1: Write failing tests**
- Add tests for persisting a chosen Codex session connection.
- Add tests for saving an OpenAI API key connection.

**Step 2: Implement minimal code**
- Add route handlers for `POST /api/llm/connection/codex-session` and `POST /api/llm/connection/api-key`.
- Persist explicit connection records with safe labels and states.

**Step 3: Verify**
- Run: `pnpm vitest run test/llm/auth/api-key.test.ts test/llm/auth/codex-session.test.ts`

### Task 3: Rebuild the model connection UI

**Files:**
- Modify: `src/ui/model-connection/model-connection-view.tsx`
- Test: `test/app/model-connection-page.test.tsx`

**Step 1: Write failing tests**
- Cover method selection for Codex session, OpenAI OAuth, and API key.
- Cover API key form submission.
- Cover using a detected Codex session.

**Step 2: Implement minimal code**
- Replace the single-button panel with a method picker and per-method action panels.
- Add better status/error text and automatic `window.open` for OAuth.

**Step 3: Verify**
- Run: `pnpm vitest run test/app/model-connection-page.test.tsx`

### Task 4: Verify end-to-end page behavior

**Files:**
- Modify: `test/app/admin-model-page.test.tsx`
- Modify: `test/app/pages.test.tsx`

**Step 1: Add or adjust tests**
- Ensure `/admin/model` still renders persisted connections.
- Ensure the page remains understandable with no stored connection but a detected machine session.

**Step 2: Verify**
- Run: `pnpm vitest run test/app/admin-model-page.test.tsx test/app/pages.test.tsx`

### Task 5: Final verification

**Step 1: Run targeted suite**
- Run: `pnpm vitest run test/app/model-connection-page.test.tsx test/app/admin-model-page.test.tsx test/llm/auth/api-key.test.ts test/llm/auth/codex-session.test.ts`

**Step 2: Run full suite**
- Run: `pnpm test`
