# SkillHarbor Codex OAuth Integration Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace the placeholder browser device-flow auth path with a real OpenAI Codex OAuth PKCE flow, while keeping Codex CLI session reuse as the default auth path.

**Architecture:** Keep `codex-session` as the preferred source of truth by reading and refreshing `~/.codex/auth.json` when available. Add a second real auth path called `codex-oauth` for browser-based PKCE login inspired by OpenClaw's OpenAI Codex flow: generate PKCE + state, start browser auth, accept either localhost callback or pasted redirect URL, exchange at `auth.openai.com/oauth/token`, persist `{ access, refresh, expires, accountId }`, and refresh automatically when expired. Existing provider, rerank, and admin status layers should depend on the resolver only.

**Tech Stack:** Next.js App Router, TypeScript, Vitest, server-side fetch, PKCE helpers with Node crypto, current in-memory/db layer, OpenAI auth endpoints, existing LLM connection store

---

### Task 1: Rename the placeholder auth model from `device-flow` to `codex-oauth`

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/auth/types.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/db/schema.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/auth/store.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/test/llm/auth/types.test.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/test/llm/auth/store.test.ts`

**Step 1: Write the failing test**

Update tests to require:
- `codex-session`
- `codex-oauth`
- `api-key`

Ensure legacy `device-flow` is no longer treated as the canonical auth type.

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/llm/auth/types.test.ts test/llm/auth/store.test.ts
```

Expected: FAIL because the code still uses `device-flow`.

**Step 3: Write minimal implementation**

Rename the auth type everywhere in domain types and store logic:
- `device-flow` → `codex-oauth`

Do not change behavior yet; this task is naming and model alignment only.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/llm/auth/types.test.ts test/llm/auth/store.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/llm/auth/types.ts src/db/schema.ts src/llm/auth/store.ts test/llm/auth/types.test.ts test/llm/auth/store.test.ts
git commit -m "refactor: rename llm device flow to codex oauth"
```

### Task 2: Add Codex OAuth PKCE primitives

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/llm/auth/codex-oauth.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/llm/auth/codex-oauth.test.ts`

**Step 1: Write the failing test**

Write tests that verify:
- PKCE verifier and challenge are generated
- authorize URL includes `response_type=code`, `code_challenge`, `state`, and redirect URI
- remote/manual flow can parse a pasted redirect URL into `{ code, state }`
- invalid redirect URLs are rejected

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/llm/auth/codex-oauth.test.ts
```

Expected: FAIL because no PKCE helper exists.

**Step 3: Write minimal implementation**

Implement:
- PKCE verifier generation
- SHA-256 code challenge
- random `state`
- authorize URL builder for `https://auth.openai.com/oauth/authorize`
- helper to parse a redirect URL or callback query into `{ code, state }`

Use a narrow function surface so token exchange and refresh can build on top of it later.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/llm/auth/codex-oauth.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/llm/auth/codex-oauth.ts test/llm/auth/codex-oauth.test.ts
git commit -m "feat: add codex oauth pkce primitives"
```

### Task 3: Store OAuth auth sessions for browser login handoff

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/auth/types.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/auth/store.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/db/schema.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/db/client.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/llm/auth/codex-oauth-session.test.ts`

**Step 1: Write the failing test**

Write tests that verify auth sessions can store:
- `state`
- `codeVerifier`
- `redirectUri`
- `mode` (`local-callback` or `manual-paste`)
- expiration timestamp

Also verify UI-facing reads still exclude secret fields.

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/llm/auth/codex-oauth-session.test.ts
```

Expected: FAIL because auth sessions do not yet store PKCE state.

**Step 3: Write minimal implementation**

Extend auth session storage to persist PKCE-related fields required for callback validation and token exchange.

Do not add network calls yet.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/llm/auth/codex-oauth-session.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/llm/auth/types.ts src/llm/auth/store.ts src/db/schema.ts src/db/client.ts test/llm/auth/codex-oauth-session.test.ts
git commit -m "feat: persist codex oauth auth sessions"
```

### Task 4: Implement OAuth start + manual callback completion

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/auth/codex-oauth.ts`
- Create: `/home/dministrator/projects/SkillHarbor/app/api/llm/codex-oauth/start/route.ts`
- Create: `/home/dministrator/projects/SkillHarbor/app/api/llm/codex-oauth/callback/route.ts`
- Create: `/home/dministrator/projects/SkillHarbor/app/api/llm/codex-oauth/complete/route.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/llm/auth/codex-oauth-login.test.ts`

**Step 1: Write the failing test**

Write tests that verify:
- start route creates an auth session and returns an authorize URL
- callback or pasted redirect URL is validated against stored `state`
- invalid `state` is rejected
- valid completion stores an auth session in a pre-exchange state

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/llm/auth/codex-oauth-login.test.ts
```

Expected: FAIL because start/callback/complete routes do not exist.

**Step 3: Write minimal implementation**

Implement:
- start route for PKCE session creation
- callback route for localhost-style browser return
- complete route for manual redirect URL paste

Keep exchange out of scope for this task; this task only validates handoff and session completion inputs.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/llm/auth/codex-oauth-login.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/llm/auth/codex-oauth.ts app/api/llm/codex-oauth/start/route.ts app/api/llm/codex-oauth/callback/route.ts app/api/llm/codex-oauth/complete/route.ts test/llm/auth/codex-oauth-login.test.ts
git commit -m "feat: add codex oauth browser login handoff"
```

### Task 5: Exchange OpenAI OAuth codes for tokens

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/auth/codex-oauth.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/auth/store.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/llm/auth/codex-oauth-exchange.test.ts`

**Step 1: Write the failing test**

Write tests that verify:
- valid code exchange calls `https://auth.openai.com/oauth/token`
- token payload stores `accessToken`, `refreshToken`, `expiresAt`, and `accountId`
- missing required fields fail cleanly
- exchange failures do not leak secrets into errors

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/llm/auth/codex-oauth-exchange.test.ts
```

Expected: FAIL because no token exchange exists.

**Step 3: Write minimal implementation**

Implement token exchange using stored PKCE session fields:
- `grant_type=authorization_code`
- `code`
- `code_verifier`
- `redirect_uri`

Parse and store:
- `access_token`
- `refresh_token`
- `expires_in` or equivalent normalized into `expiresAt`
- `accountId` derived from token payload or exchange response metadata

Persist the resulting connection as `codex-oauth`.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/llm/auth/codex-oauth-exchange.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/llm/auth/codex-oauth.ts src/llm/auth/store.ts test/llm/auth/codex-oauth-exchange.test.ts
git commit -m "feat: exchange codex oauth codes for tokens"
```

### Task 6: Refresh expired Codex session and Codex OAuth tokens

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/auth/codex-session.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/auth/codex-oauth.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/auth/resolve-connection.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/llm/auth/codex-refresh.test.ts`

**Step 1: Write the failing test**

Write tests that verify:
- expired `codex-session` can refresh using local `refresh_token`
- expired `codex-oauth` can refresh using stored `refreshToken`
- refresh failure marks connection `reauth_required`
- resolver returns refreshed credentials when refresh succeeds

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/llm/auth/codex-refresh.test.ts
```

Expected: FAIL because refresh is incomplete or split across placeholder code.

**Step 3: Write minimal implementation**

Implement refresh logic against OpenAI token endpoint for both:
- Codex CLI-backed session refresh path
- SkillHarbor-managed Codex OAuth refresh path

Keep refresh logic narrowly scoped and shared where sensible.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/llm/auth/codex-refresh.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/llm/auth/codex-session.ts src/llm/auth/codex-oauth.ts src/llm/auth/resolve-connection.ts test/llm/auth/codex-refresh.test.ts
git commit -m "feat: refresh codex session and oauth credentials"
```

### Task 7: Update provider resolution and admin UI wording

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/src/llm/auth/resolve-connection.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/ui/model-connection/model-connection-view.tsx`
- Modify: `/home/dministrator/projects/SkillHarbor/app/admin/model/page.tsx`
- Modify: `/home/dministrator/projects/SkillHarbor/test/app/model-connection-page.test.tsx`
- Modify: `/home/dministrator/projects/SkillHarbor/test/llm/provider.test.ts`

**Step 1: Write the failing test**

Update tests to require:
- UI shows `已通过 Codex 会话连接`
- UI shows `已通过 OpenAI OAuth 连接`
- provider resolution prefers `codex-session`, then `codex-oauth`, then explicit `api-key`

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/app/model-connection-page.test.tsx test/llm/provider.test.ts
```

Expected: FAIL because wording and priority still reflect the placeholder model.

**Step 3: Write minimal implementation**

Update labels, resolver ordering, and page defaults to match the final auth design.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/app/model-connection-page.test.tsx test/llm/provider.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/llm/auth/resolve-connection.ts src/ui/model-connection/model-connection-view.tsx app/admin/model/page.tsx test/app/model-connection-page.test.tsx test/llm/provider.test.ts
git commit -m "refactor: align provider resolution with codex oauth auth paths"
```

### Task 8: Update docs and focused auth test command

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/docs/llm-connection.md`
- Modify: `/home/dministrator/projects/SkillHarbor/docs/plans/2026-03-12-llm-connection-design.md`
- Modify: `/home/dministrator/projects/SkillHarbor/package.json`

**Step 1: Write the failing test**

Use a documentation checklist requiring:
- `device-flow` wording removed or clearly deprecated
- `codex-session` and `codex-oauth` precedence documented
- manual redirect URL flow documented
- refresh behavior documented

**Step 2: Run validation to verify the gap**

Run:
```bash
pnpm test:llm-auth
```

Expected: PASS for code coverage so far, with documentation still outdated until updated manually.

**Step 3: Write minimal implementation**

Update docs to describe:
- Codex CLI session reuse
- OpenAI OAuth PKCE login
- manual redirect URL completion
- refresh rules
- degraded mode behavior

Keep `test:llm-auth` as the focused verification command if it still matches the auth test layout.

**Step 4: Run verification**

Run:
```bash
pnpm test:llm-auth
pnpm test
```

Expected: PASS.

**Step 5: Commit**

```bash
git add docs/llm-connection.md docs/plans/2026-03-12-llm-connection-design.md package.json
git commit -m "docs: update llm auth docs for codex oauth integration"
```
