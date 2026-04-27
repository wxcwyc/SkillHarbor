# SkillHarbor External Source Degraded Mode Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Prevent homepage, search, and item detail pages from crashing when GitHub or YouTube integrations fail, and surface clear user-facing degraded-state messages instead.

**Architecture:** Keep the current real GitHub and YouTube integrations, but wrap them in typed result objects that separate successful items from integration failures. Page loaders should render whatever data is still available and attach readable status messages for missing API keys, 403 responses, rate limits, and partial detail failures instead of throwing fatal errors into the page render path.

**Tech Stack:** Next.js App Router, TypeScript, Vitest, existing discovery services and pages

---

### Task 1: Add typed integration status results for GitHub and YouTube

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/src/discovery/github.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/discovery/youtube.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/discovery/status.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/discovery/status.test.ts`

**Step 1: Write the failing test**

Write tests that require:
- success responses to return `{ items, error: null }`
- missing keys and `403` responses to map to specific status codes
- callers to be able to inspect the error without throwing

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/discovery/status.test.ts
```

Expected: FAIL because discovery services still throw directly.

**Step 3: Write minimal implementation**

Add a shared result type and helper mapping from upstream HTTP failures to product-facing status codes.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/discovery/status.test.ts
```

Expected: PASS.

### Task 2: Keep homepage and search usable when one source fails

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/app/page.tsx`
- Modify: `/home/dministrator/projects/SkillHarbor/app/search/page.tsx`
- Modify: `/home/dministrator/projects/SkillHarbor/src/ui/search/search-view.tsx`
- Test: `/home/dministrator/projects/SkillHarbor/test/app/home-page.test.tsx`
- Test: `/home/dministrator/projects/SkillHarbor/test/app/pages.test.tsx`
- Test: `/home/dministrator/projects/SkillHarbor/test/app/acceptance-flow.test.tsx`

**Step 1: Write the failing test**

Update tests to require:
- homepage still renders GitHub Trending when YouTube returns `403`
- homepage shows a readable hot-video unavailable message
- search page still shows GitHub results when YouTube fails
- search page shows a readable per-source degraded message

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/app/home-page.test.tsx test/app/pages.test.tsx test/app/acceptance-flow.test.tsx
```

Expected: FAIL because pages still treat upstream failures as fatal.

**Step 3: Write minimal implementation**

Wrap source calls, collect partial results, and render degraded-state messages in the relevant panels.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/app/home-page.test.tsx test/app/pages.test.tsx test/app/acceptance-flow.test.tsx
```

Expected: PASS.

### Task 3: Make item detail partially usable on enrichment failures

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/src/discovery/item-detail.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/ui/item-detail/item-detail-view.tsx`
- Test: `/home/dministrator/projects/SkillHarbor/test/app/item-detail-page.test.tsx`

**Step 1: Write the failing test**

Update tests to require:
- GitHub detail can still render repo basics if README fetch fails
- YouTube detail can render a clear unavailable message instead of crashing when video metadata fails

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/app/item-detail-page.test.tsx
```

Expected: FAIL because detail loading still throws on upstream failures.

**Step 3: Write minimal implementation**

Split fatal versus non-fatal enrichment failures and render partial detail with status messaging where possible.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/app/item-detail-page.test.tsx
```

Expected: PASS.

### Task 4: Full verification

**Files:**
- No new files

**Step 1: Run focused verification**

Run:
```bash
pnpm test test/discovery/status.test.ts test/app/home-page.test.tsx test/app/pages.test.tsx test/app/acceptance-flow.test.tsx test/app/item-detail-page.test.tsx
```

Expected: PASS.

**Step 2: Run full verification**

Run:
```bash
pnpm test
```

Expected: PASS.
