# SkillHarbor LLM SQLite Persistence Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Persist LLM OAuth sessions and connection state across requests and process restarts by backing the shared LLM auth routes and admin page with SQLite.

**Architecture:** Keep the existing in-memory database for tests and lightweight flows, but introduce a compatible SQLite-backed database implementation for `llm_connections` and `llm_auth_sessions`. Expose a shared server-side database singleton so Next.js routes and the admin model page read and write the same persisted state. Leave other business records in memory for now to keep the change minimal and focused on the LLM connection experience.

**Tech Stack:** Next.js App Router, TypeScript, Node `node:sqlite`, Vitest, existing db/auth store layer

---

### Task 1: Add failing SQLite persistence tests for LLM auth records

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/test/db/sqlite-llm-persistence.test.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/db/client.ts`

**Step 1: Write the failing test**

Write tests that verify:
- a SQLite database can persist `llm_auth_sessions` across two database instances
- a SQLite database can persist `llm_connections` across two database instances
- `consumeLlmAuthSession` removes the row durably
- `updateLlmConnection` updates persisted state and timestamps

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/db/sqlite-llm-persistence.test.ts
```

Expected: FAIL because no SQLite database implementation exists.

**Step 3: Write minimal implementation**

Add a shared database interface if needed, but do not wire routes yet.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/db/sqlite-llm-persistence.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add test/db/sqlite-llm-persistence.test.ts src/db/client.ts
git commit -m "feat: add sqlite llm persistence"
```

### Task 2: Add a shared server database singleton

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/db/shared.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/db/client.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/db/sqlite-llm-persistence.test.ts`

**Step 1: Write the failing test**

Extend tests to verify:
- `getSharedDatabase()` returns the same logical SQLite-backed store within the same process
- the shared DB file path defaults to a project-local SQLite file

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/db/sqlite-llm-persistence.test.ts
```

Expected: FAIL because no shared DB accessor exists.

**Step 3: Write minimal implementation**

Implement a server-side singleton backed by SQLite and create the `.data` directory when needed.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/db/sqlite-llm-persistence.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/db/shared.ts src/db/client.ts test/db/sqlite-llm-persistence.test.ts
git commit -m "feat: add shared sqlite database"
```

### Task 3: Switch LLM auth routes to the shared SQLite database

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/app/api/llm/connection/route.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/app/api/llm/codex-oauth/start/route.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/app/api/llm/codex-oauth/complete/route.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/app/api/llm/codex-oauth/callback/route.ts`
- Create: `/home/dministrator/projects/SkillHarbor/test/app/llm-routes-persistence.test.ts`

**Step 1: Write the failing test**

Write tests that verify:
- one route call can create an auth session and a later route call can read it
- connection API returns persisted connections created through the same shared database

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/app/llm-routes-persistence.test.ts
```

Expected: FAIL because routes still use isolated in-memory databases.

**Step 3: Write minimal implementation**

Replace route-local `createMemoryDatabase()` instances with `getSharedDatabase()`.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/app/llm-routes-persistence.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add app/api/llm/connection/route.ts app/api/llm/codex-oauth/start/route.ts app/api/llm/codex-oauth/complete/route.ts app/api/llm/codex-oauth/callback/route.ts test/app/llm-routes-persistence.test.ts
git commit -m "feat: persist llm auth routes with sqlite"
```

### Task 4: Hydrate the admin model page from the shared database

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/app/admin/model/page.tsx`
- Create: `/home/dministrator/projects/SkillHarbor/test/app/admin-model-page.test.tsx`

**Step 1: Write the failing test**

Write tests that verify:
- the admin model page reads real connection state from the shared database on initial render
- the rendered UI reflects a persisted `codex-oauth` or `codex-session` connection label

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/app/admin-model-page.test.tsx
```

Expected: FAIL because the page still passes `connections={[]}`.

**Step 3: Write minimal implementation**

Load connections through the shared database and pass them into `ModelConnectionView`.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/app/admin-model-page.test.tsx
```

Expected: PASS.

**Step 5: Commit**

```bash
git add app/admin/model/page.tsx test/app/admin-model-page.test.tsx
git commit -m "feat: hydrate admin model page from shared db"
```

### Task 5: Run full verification and document the persistent DB location

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/docs/llm-connection.md`
- Modify: `/home/dministrator/projects/SkillHarbor/docs/plans/2026-03-12-llm-connection-design.md`

**Step 1: Write the failing test**

No new unit test. Use documentation and full-suite verification for this task.

**Step 2: Run focused verification**

Run:
```bash
pnpm test test/db/sqlite-llm-persistence.test.ts test/app/llm-routes-persistence.test.ts test/app/admin-model-page.test.tsx
```

Expected: PASS.

**Step 3: Update documentation**

Document:
- the shared SQLite file path
- that LLM OAuth sessions and connections now persist across restarts
- that other business data is still in-memory

**Step 4: Run full test suite**

Run:
```bash
pnpm test
```

Expected: PASS.

**Step 5: Commit**

```bash
git add docs/llm-connection.md docs/plans/2026-03-12-llm-connection-design.md
git commit -m "docs: document sqlite-backed llm persistence"
```
