# Lightpanda Public Browser Extract Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Integrate the local Lightpanda runtime at `/home/dministrator/projects/browser` so SkillHarbor can extract structured data from public web pages through a reusable API and a chat action.

**Architecture:** Treat Lightpanda as an external browser runtime rather than a library dependency. Add a small server-side browser layer in SkillHarbor that can resolve the configured Lightpanda binary or CDP endpoint, connect through `puppeteer-core`, extract normalized page content, expose it through `/api/browser/extract`, and then route matching chat prompts through that same service.

**Tech Stack:** Next.js App Router, TypeScript, Vitest, `puppeteer-core`, local Lightpanda runtime

---

### Task 1: Add failing tests for browser extraction service

**Files:**
- Create: `test/browser/extract-public-page.test.ts`
- Create: `src/browser/types.ts`
- Create: `src/browser/extract-public-page.ts`

- [ ] **Step 1: Write the failing test**

Add tests that require:
- extraction to normalize `title`, `summary`, `content`, `links`, and `finalUrl`
- summary to prefer page metadata when available and otherwise fall back to trimmed body text
- link normalization to skip empty href values and resolve relative links against the final URL

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test test/browser/extract-public-page.test.ts`
Expected: FAIL because `src/browser/extract-public-page.ts` does not exist yet.

- [ ] **Step 3: Write minimal implementation**

Create:
- `src/browser/types.ts` for the normalized extraction result and browser runtime config types
- `src/browser/extract-public-page.ts` with pure normalization helpers and a top-level extraction function that depends on a page-like adapter

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test test/browser/extract-public-page.test.ts`
Expected: PASS

### Task 2: Add failing tests for Lightpanda runtime resolution and API route

**Files:**
- Create: `test/browser/lightpanda-manager.test.ts`
- Create: `test/app/browser-extract-route.test.ts`
- Create: `src/browser/lightpanda-manager.ts`
- Create: `app/api/browser/extract/route.ts`

- [ ] **Step 1: Write the failing tests**

Add tests that require:
- the manager to prefer `LIGHTPANDA_WS_ENDPOINT` when configured
- the manager to derive a binary path from `LIGHTPANDA_BIN` or `/home/dministrator/projects/browser/zig-out/bin/lightpanda`
- the route to reject missing or invalid `url`
- the route to return extracted browser payloads

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test test/browser/lightpanda-manager.test.ts test/app/browser-extract-route.test.ts`
Expected: FAIL because the manager and route do not exist yet.

- [ ] **Step 3: Write minimal implementation**

Create:
- `src/browser/lightpanda-manager.ts` to resolve runtime configuration and report whether SkillHarbor should connect to an existing CDP endpoint or start a local process later
- `app/api/browser/extract/route.ts` for POST requests with `{ url }`

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test test/browser/lightpanda-manager.test.ts test/app/browser-extract-route.test.ts`
Expected: PASS

### Task 3: Add failing tests for CDP-backed browser client

**Files:**
- Create: `test/browser/lightpanda-client.test.ts`
- Create: `src/browser/lightpanda-client.ts`
- Modify: `src/browser/extract-public-page.ts`

- [ ] **Step 1: Write the failing test**

Add tests that require:
- the client to call `puppeteer-core.connect` with the resolved WebSocket endpoint
- extraction to open an isolated browser context, navigate to the target URL, read document metadata, and disconnect cleanly

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test test/browser/lightpanda-client.test.ts`
Expected: FAIL because the CDP client layer does not exist yet.

- [ ] **Step 3: Write minimal implementation**

Create `src/browser/lightpanda-client.ts` with:
- a small `connectLightpanda` helper
- a `extractPublicPageWithLightpanda` function that uses the manager + CDP client + normalization helpers

Modify `src/browser/extract-public-page.ts` so the pure normalization helpers can be reused by the client.

- [ ] **Step 4: Run tests to verify it passes**

Run: `pnpm test test/browser/lightpanda-client.test.ts`
Expected: PASS

### Task 4: Add failing tests for chat routing into browser extraction

**Files:**
- Modify: `test/chat/orchestrator.test.ts`
- Modify: `src/chat/types.ts`
- Modify: `src/chat/orchestrator.ts`

- [ ] **Step 1: Write the failing test**

Add a test that requires chat requests like `抓取这个网页 https://example.com` to:
- enter `action` mode
- identify a browser extraction action
- return a list or text artifact built from the extraction result

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test test/chat/orchestrator.test.ts`
Expected: FAIL because chat does not know about browser extraction yet.

- [ ] **Step 3: Write minimal implementation**

Modify:
- `src/chat/types.ts` to add a browser extraction artifact shape if needed
- `src/chat/orchestrator.ts` to recognize extraction prompts and call the browser extraction service through injected deps

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test test/chat/orchestrator.test.ts`
Expected: PASS

### Task 5: Install dependency and verify end-to-end behavior

**Files:**
- Modify: `package.json`
- Modify: `pnpm-lock.yaml`

- [ ] **Step 1: Add runtime dependency**

Install `puppeteer-core` and keep browser execution server-side only.

- [ ] **Step 2: Run focused verification**

Run: `pnpm test test/browser/extract-public-page.test.ts test/browser/lightpanda-manager.test.ts test/browser/lightpanda-client.test.ts test/app/browser-extract-route.test.ts test/chat/orchestrator.test.ts`
Expected: PASS

- [ ] **Step 3: Run type-check/build verification**

Run: `pnpm build`
Expected: PASS

Run: `pnpm exec tsc --noEmit`
Expected: PASS
