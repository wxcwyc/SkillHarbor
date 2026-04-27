# SkillHarbor Frontend Product Closure Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Turn SkillHarbor into a real front-end-first discovery product for GitHub skills/projects and hot videos by connecting the key user-facing pages to minimal real backend APIs without using mocks.

**Architecture:** Keep the current Next.js App Router foundation and existing LLM auth layer, but pivot the product around four real pages: home, search, item detail, and model connection. Add only the backend capabilities required by those pages: GitHub Trending, GitHub search, YouTube search/hot feeds, item detail enrichment, and model connection actions. Use shared response shapes so the UI can move between homepage lists, search results, and item detail without ad hoc transforms in every page.

**Tech Stack:** Next.js App Router, TypeScript, Vitest, shared SQLite for LLM auth state, server-side fetch, existing LLM summarize/rerank layer

---

### Task 1: Define shared discovery result and item detail view models

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/discovery/types.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/src/ui/search/search-view.tsx`
- Modify: `/home/dministrator/projects/SkillHarbor/src/ui/item-detail/item-detail-view.tsx`
- Test: `/home/dministrator/projects/SkillHarbor/test/discovery/types.test.ts`

**Step 1: Write the failing test**

Write tests that require:
- a shared result card type that supports GitHub repos and videos
- a shared item detail type that includes title, source, url, metrics, summary, use cases, recommendation reason, and install/usage guidance

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/discovery/types.test.ts
```

Expected: FAIL because no shared discovery types exist.

**Step 3: Write minimal implementation**

Create shared typed models used by home, search, and detail pages. Update UI props to consume those models instead of narrow one-off page types.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/discovery/types.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/discovery/types.ts src/ui/search/search-view.tsx src/ui/item-detail/item-detail-view.tsx test/discovery/types.test.ts
git commit -m "refactor: add shared discovery view models"
```

### Task 2: Add real GitHub Trending and GitHub search services

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/discovery/github.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/discovery/github.test.ts`

**Step 1: Write the failing test**

Write tests that verify:
- GitHub Trending HTML can be parsed into ranked repo results
- GitHub repository search API responses normalize into the shared result shape
- repo fields include url, description, stars, language, and updated time when present

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/discovery/github.test.ts
```

Expected: FAIL because no GitHub discovery service exists.

**Step 3: Write minimal implementation**

Implement:
- `fetchGithubTrending()`
- `searchGithubRepositories(query)`
- normalization into the shared card model

Use server-side fetch only. Parse Trending from the real page response rather than substituting the search API for ranking.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/discovery/github.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/discovery/github.ts test/discovery/github.test.ts
git commit -m "feat: add github trending and search services"
```

### Task 3: Add real YouTube hot/search services

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/discovery/youtube.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/discovery/youtube.test.ts`

**Step 1: Write the failing test**

Write tests that verify:
- YouTube search responses normalize into the shared result shape
- hot video fetch returns ranked video cards
- video cards include title, channel, video url, published time, and summary fields

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/discovery/youtube.test.ts
```

Expected: FAIL because no YouTube discovery service exists.

**Step 3: Write minimal implementation**

Implement real YouTube service calls with environment-driven configuration. Normalize output so cards render consistently with GitHub results.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/discovery/youtube.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/discovery/youtube.ts test/discovery/youtube.test.ts
git commit -m "feat: add youtube discovery services"
```

### Task 4: Add homepage and search APIs

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/app/api/discovery/home/route.ts`
- Create: `/home/dministrator/projects/SkillHarbor/app/api/discovery/search/route.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/app/discovery-api.test.ts`

**Step 1: Write the failing test**

Write tests that verify:
- home API returns GitHub Trending cards and hot video cards
- search API returns normalized results for `all`, `skill`, `project`, and `video`
- search API rejects invalid query parameters cleanly

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/app/discovery-api.test.ts
```

Expected: FAIL because discovery APIs do not exist.

**Step 3: Write minimal implementation**

Add server routes that call the new GitHub and YouTube services and return normalized payloads for the UI.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/app/discovery-api.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add app/api/discovery/home/route.ts app/api/discovery/search/route.ts test/app/discovery-api.test.ts
git commit -m "feat: add discovery home and search apis"
```

### Task 5: Replace the static homepage with a real discovery dashboard

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/app/page.tsx`
- Modify: `/home/dministrator/projects/SkillHarbor/src/ui/signal-deck.tsx`
- Modify: `/home/dministrator/projects/SkillHarbor/app/globals.css`
- Test: `/home/dministrator/projects/SkillHarbor/test/app/home-page.test.tsx`

**Step 1: Write the failing test**

Update the home page test to require:
- a working search entry form
- a GitHub Trending section
- a hot videos section
- links from result cards into item detail pages

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/app/home-page.test.tsx
```

Expected: FAIL because the current home page is a static placeholder.

**Step 3: Write minimal implementation**

Render a real discovery dashboard using the home API/service layer. Keep the existing visual language but restructure the page around ranked result cards and clear sections.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/app/home-page.test.tsx
```

Expected: PASS.

**Step 5: Commit**

```bash
git add app/page.tsx src/ui/signal-deck.tsx app/globals.css test/app/home-page.test.tsx
git commit -m "feat: add real discovery homepage"
```

### Task 6: Turn the search page into a real interactive workbench

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/app/search/page.tsx`
- Modify: `/home/dministrator/projects/SkillHarbor/src/ui/search/search-view.tsx`
- Test: `/home/dministrator/projects/SkillHarbor/test/app/pages.test.tsx`
- Test: `/home/dministrator/projects/SkillHarbor/test/app/acceptance-flow.test.tsx`

**Step 1: Write the failing test**

Update tests to require:
- search query form submission
- topic filter controls
- normalized real results rendered as cards
- links from search results into detail pages

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/app/pages.test.tsx test/app/acceptance-flow.test.tsx
```

Expected: FAIL because the current search page is a server-only placeholder.

**Step 3: Write minimal implementation**

Replace the in-page memory-db search flow with the new real discovery service/API results. Support query persistence and topic filtering.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/app/pages.test.tsx test/app/acceptance-flow.test.tsx
```

Expected: PASS.

**Step 5: Commit**

```bash
git add app/search/page.tsx src/ui/search/search-view.tsx test/app/pages.test.tsx test/app/acceptance-flow.test.tsx
git commit -m "feat: add real discovery search workbench"
```

### Task 7: Add real item detail enrichment

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/discovery/item-detail.ts`
- Create: `/home/dministrator/projects/SkillHarbor/app/api/discovery/item/[id]/route.ts`
- Modify: `/home/dministrator/projects/SkillHarbor/app/item/[id]/page.tsx`
- Modify: `/home/dministrator/projects/SkillHarbor/src/ui/item-detail/item-detail-view.tsx`
- Test: `/home/dministrator/projects/SkillHarbor/test/app/item-detail-page.test.tsx`

**Step 1: Write the failing test**

Write tests that require:
- GitHub item detail to render repo link, summary, use cases, and install/usage guidance
- video item detail to render source link and viewing guidance
- missing item ids to fail cleanly

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/app/item-detail-page.test.tsx
```

Expected: FAIL because the detail page is static.

**Step 3: Write minimal implementation**

Implement a detail loader that:
- resolves item ids into source records
- enriches GitHub items using repo metadata and README content
- enriches videos using video metadata
- runs Chinese summary generation for explanation fields

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/app/item-detail-page.test.tsx
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/discovery/item-detail.ts app/api/discovery/item/[id]/route.ts app/item/[id]/page.tsx src/ui/item-detail/item-detail-view.tsx test/app/item-detail-page.test.tsx
git commit -m "feat: add enriched item detail page"
```

### Task 8: Connect the model connection page actions to real OAuth routes

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/src/ui/model-connection/model-connection-view.tsx`
- Modify: `/home/dministrator/projects/SkillHarbor/app/admin/model/page.tsx`
- Test: `/home/dministrator/projects/SkillHarbor/test/app/admin-model-page.test.tsx`

**Step 1: Write the failing test**

Update tests to require:
- clicking `连接模型` starts a Codex OAuth session
- the UI shows the authorize URL and manual redirect completion flow
- successful completion refreshes rendered connection state

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/app/admin-model-page.test.tsx
```

Expected: FAIL because the buttons are currently inert.

**Step 3: Write minimal implementation**

Turn the model connection page into a client/server handoff that calls:
- `/api/llm/codex-oauth/start`
- `/api/llm/codex-oauth/complete`
- `/api/llm/connection`

Keep secrets server-side and only show the user the authorize URL plus redirect paste form.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/app/admin-model-page.test.tsx
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/ui/model-connection/model-connection-view.tsx app/admin/model/page.tsx test/app/admin-model-page.test.tsx
git commit -m "feat: connect model auth page to oauth routes"
```

### Task 9: Final product verification and docs

**Files:**
- Modify: `/home/dministrator/projects/SkillHarbor/docs/llm-connection.md`
- Modify: `/home/dministrator/projects/SkillHarbor/docs/plans/2026-03-12-llm-connection-design.md`
- Modify: `/home/dministrator/projects/SkillHarbor/docs/plans/2026-03-11-skillharbor-design.md`

**Step 1: Focused verification**

Run:
```bash
pnpm test test/app/home-page.test.tsx test/app/pages.test.tsx test/app/acceptance-flow.test.tsx test/app/item-detail-page.test.tsx test/app/admin-model-page.test.tsx
```

Expected: PASS.

**Step 2: Full verification**

Run:
```bash
pnpm test
```

Expected: PASS.

**Step 3: Update docs**

Document:
- required env vars for GitHub and YouTube integrations
- the user-facing product flow
- the remaining production hardening items deferred after this round

**Step 4: Re-run any affected tests if docs required code changes**

Run:
```bash
pnpm test
```

Expected: PASS.

**Step 5: Commit**

```bash
git add docs/llm-connection.md docs/plans/2026-03-12-llm-connection-design.md docs/plans/2026-03-11-skillharbor-design.md
git commit -m "docs: update product flow and integration requirements"
```
