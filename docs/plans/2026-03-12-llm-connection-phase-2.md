# SkillHarbor LLM Connection Phase 2 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a standalone LLM connection module that prefers Codex-style authenticated sessions over manual API keys, and route existing summarization and reranking through that connection layer.

**Architecture:** Keep project auth out of scope. Introduce an internal `llm connection` subsystem with pluggable auth strategies (`codex-session`, `device-flow`, `api-key`), a server-side token store, and a provider runtime that resolves the best available connection before issuing model requests. Existing `summarize` and `rerank` code should depend only on the resolved connection state, not on raw environment variables.

**Tech Stack:** Next.js App Router, TypeScript, Vitest, server-side fetch, existing in-memory/db layer, browser-based auth handoff for device flow

---

### Task 1: Define the LLM connection domain model

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/llm/auth/types.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/provider.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/llm/auth/types.test.ts`

**Step 1: Write the failing test**

Write tests that define the expected connection model:
- `codex-session`
- `device-flow`
- `api-key`
- connection states: `connected`, `expired`, `reauth_required`, `missing`
- resolved provider config includes `model`, `baseUrl`, `headers`, and `authType`

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/llm/auth/types.test.ts
```

Expected: FAIL because the auth type model does not exist.

**Step 3: Write minimal implementation**

Create explicit types for:
- `LlmAuthType`
- `LlmConnectionState`
- `ResolvedLlmConnection`
- `StoredLlmConnection`
- `LlmAuthSession`

Keep `src/llm/provider.ts` compiling by importing these types and replacing any direct config assumptions with typed placeholders.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/llm/auth/types.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/llm/auth/types.ts src/llm/provider.ts test/llm/auth/types.test.ts
git commit -m "feat: define llm connection domain model"
```

### Task 2: Add a server-side store for model connections

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/llm/auth/store.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/db/schema.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/db/client.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/llm/auth/store.test.ts`

**Step 1: Write the failing test**

Write tests that verify the store can:
- save one active connection per auth type
- retrieve the preferred active connection
- mark a connection `expired`
- mark a connection `reauth_required`
- hide token material from UI-facing reads

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/llm/auth/store.test.ts
```

Expected: FAIL because no connection store or schema exists.

**Step 3: Write minimal implementation**

Add persistence for:
- `llm_connections`
- `llm_auth_sessions`

Include fields for:
- `provider`
- `authType`
- `accountLabel`
- `accessToken`
- `refreshToken`
- `expiresAt`
- `scopes`
- `state`
- `lastError`
- `createdAt`
- `updatedAt`

Expose store methods for:
- `saveConnection`
- `listConnections`
- `getPreferredConnection`
- `updateConnectionState`
- `createAuthSession`
- `consumeAuthSession`

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/llm/auth/store.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/llm/auth/store.ts src/db/schema.ts src/db/client.ts test/llm/auth/store.test.ts
git commit -m "feat: add llm connection store"
```

### Task 3: Implement Codex session resolution

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/llm/auth/codex-session.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/llm/auth/resolve-connection.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/llm/auth/codex-session.test.ts`

**Step 1: Write the failing test**

Write tests that verify:
- resolver detects a valid Codex-style local session source
- missing session returns `missing` without throwing
- malformed session metadata returns `reauth_required`
- resolver ranks `codex-session` above other connection types

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/llm/auth/codex-session.test.ts
```

Expected: FAIL because no Codex session resolver exists.

**Step 3: Write minimal implementation**

Implement a resolver that:
- inspects configured local session locations or adapter inputs
- converts readable session metadata into `ResolvedLlmConnection`
- never exposes raw session secrets to the client
- returns a typed connection state instead of throwing for expected absence

Keep the session-source lookup behind a narrow adapter function so the exact local credential source can change later without touching call sites.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/llm/auth/codex-session.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/llm/auth/codex-session.ts src/llm/auth/resolve-connection.ts test/llm/auth/codex-session.test.ts
git commit -m "feat: add codex session llm auth resolver"
```

### Task 4: Implement browser-based device flow auth

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/llm/auth/device-flow.ts`
- Create: `/home/dministrator/projects/SkillHarbor/app/api/llm/device-flow/start/route.ts`
- Create: `/home/dministrator/projects/SkillHarbor/app/api/llm/device-flow/poll/route.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/llm/auth/device-flow.test.ts`

**Step 1: Write the failing test**

Write tests that verify:
- start route creates an auth session and returns a browser verification URL
- poll route returns `pending` before approval
- poll route stores the resulting connection after approval
- expired or canceled sessions return `reauth_required`

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/llm/auth/device-flow.test.ts
```

Expected: FAIL because device flow routes and session handling do not exist.

**Step 3: Write minimal implementation**

Implement:
- a start handler that creates `llm_auth_sessions`
- a polling handler that checks authorization completion
- a small adapter for token exchange and refresh
- state transitions: `pending`, `connected`, `expired`, `reauth_required`

Do not add project login. This flow is only for model connection.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/llm/auth/device-flow.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/llm/auth/device-flow.ts app/api/llm/device-flow/start/route.ts app/api/llm/device-flow/poll/route.ts test/llm/auth/device-flow.test.ts
git commit -m "feat: add browser-based llm device flow auth"
```

### Task 5: Keep API key as explicit fallback only

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/llm/auth/api-key.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/auth/resolve-connection.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/llm/auth/api-key.test.ts`

**Step 1: Write the failing test**

Write tests that verify:
- API key env config resolves only when explicitly enabled
- resolver still prefers `codex-session` over API key
- API key connection never appears as the default onboarding path

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/llm/auth/api-key.test.ts
```

Expected: FAIL because API key fallback is still hard-coded in the provider layer.

**Step 3: Write minimal implementation**

Move env-based provider config into an `api-key` auth strategy and update resolver precedence:
1. `codex-session`
2. saved `device-flow`
3. explicit `api-key`

Require a dedicated flag or explicit selection before treating env keys as active.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/llm/auth/api-key.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/llm/auth/api-key.ts src/llm/auth/resolve-connection.ts test/llm/auth/api-key.test.ts
git commit -m "feat: demote api key to explicit llm fallback"
```

### Task 6: Refactor provider, summarize, and rerank to use resolved connections

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/provider.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/summarize.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/rerank.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/test/llm/provider.test.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/test/llm/rerank.test.ts`

**Step 1: Write the failing test**

Add tests that verify:
- provider uses resolved connection headers instead of direct env access
- local fallback summary still works when no connection is available
- rerank can surface summaries using `codex-session` or `device-flow`
- provider returns a typed failure when connection exists but auth is expired

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/llm/provider.test.ts test/llm/rerank.test.ts
```

Expected: FAIL because provider still reads env vars directly.

**Step 3: Write minimal implementation**

Refactor:
- `provider.ts` to call `resolveConnection`
- `summarize.ts` to stay pure and local-fallback capable
- `rerank.ts` to consume provider results without knowing the auth type

Return structured provider results with:
- `ok`
- `connectionState`
- `authType`
- `summary`
- `error`

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/llm/provider.test.ts test/llm/rerank.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/llm/provider.ts src/llm/summarize.ts src/llm/rerank.ts test/llm/provider.test.ts test/llm/rerank.test.ts
git commit -m "refactor: route llm calls through connection resolver"
```

### Task 7: Add model connection status APIs and admin UI

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/app/api/llm/connection/route.ts`
- Create: `/home/dministrator/projects/SkillHarbor/app/admin/model/page.tsx`
- Create: `/home/dministrator/projects/SkillHarbor/src/ui/model-connection/model-connection-view.tsx`
- Test: `/home/dministrator/projects/SkillHarbor/test/app/model-connection-page.test.tsx`

**Step 1: Write the failing test**

Write tests that verify the admin model page can:
- show `connected` via Codex
- show `connected` via browser auth
- show `expired` and reauth CTA
- show `missing` with connect CTA
- avoid exposing token fields in rendered output

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/app/model-connection-page.test.tsx
```

Expected: FAIL because no model connection page or API exists.

**Step 3: Write minimal implementation**

Build an internal admin page that shows:
- current connection state
- auth type label
- provider/model label
- connect or reconnect actions
- last error

Do not add general user auth. Keep the page internal and status-oriented.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/app/model-connection-page.test.tsx
```

Expected: PASS.

**Step 5: Commit**

```bash
git add app/api/llm/connection/route.ts app/admin/model/page.tsx src/ui/model-connection/model-connection-view.tsx test/app/model-connection-page.test.tsx
git commit -m "feat: add llm connection status admin page"
```

### Task 8: Cover token refresh, expiry, and regression flows

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/auth/device-flow.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/auth/store.ts`
- Create: `/home/dministrator/projects/SkillHarbor/test/llm/auth/refresh.test.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/test/app/acceptance-flow.test.tsx`

**Step 1: Write the failing test**

Write tests that verify:
- expired tokens attempt refresh before failing
- refresh failure marks connection `reauth_required`
- UI state updates after refresh failure
- end-to-end search still returns local fallback content when auth is unavailable

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/llm/auth/refresh.test.ts test/app/acceptance-flow.test.tsx
```

Expected: FAIL because refresh and degraded-mode behavior are not fully modeled.

**Step 3: Write minimal implementation**

Add refresh handling and degraded mode rules:
- refresh on demand for expired connections
- mark `reauth_required` on terminal auth failures
- keep search and ranking functional with local fallback summaries

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/llm/auth/refresh.test.ts test/app/acceptance-flow.test.tsx
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/llm/auth/device-flow.ts src/llm/auth/store.ts test/llm/auth/refresh.test.ts test/app/acceptance-flow.test.tsx
git commit -m "feat: add llm token refresh and degraded mode handling"
```

### Task 9: Document configuration and operating rules

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/docs/plans/2026-03-12-llm-connection-design.md`
- Create: `/home/dministrator/projects/SkillHarbor/docs/llm-connection.md`
- Modify: `/home/dministrator/projects/SkillHarbor/package.json`

**Step 1: Write the failing test**

Write a lightweight documentation-oriented test or validation checklist that requires:
- auth precedence to be documented
- no-project-login scope to be documented
- fallback behavior to be documented

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/llm/auth/api-key.test.ts
```

Expected: PASS for code, but documentation gap remains until the checklist is completed manually.

**Step 3: Write minimal implementation**

Document:
- connection precedence
- supported auth types
- expected environment variables
- device flow behavior
- degraded mode behavior
- security constraint that tokens stay server-side

If useful, add a script entry for focused auth tests, such as:
```json
"test:llm-auth": "vitest run test/llm/auth"
```

**Step 4: Run verification**

Run:
```bash
pnpm test
```

Expected: PASS, with docs present and code paths covered.

**Step 5: Commit**

```bash
git add docs/plans/2026-03-12-llm-connection-design.md docs/llm-connection.md package.json
git commit -m "docs: add llm connection operating guide"
```
