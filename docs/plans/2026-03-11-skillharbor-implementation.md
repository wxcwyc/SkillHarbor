# SkillHarbor Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build the first internal version of SkillHarbor, a Chinese-first discovery platform with user-triggered agent exploration for skills, projects, and videos.

**Architecture:** The app is a web product backed by source adapters, structured storage, and constrained discovery agents. Search uses baseline recall plus agent exploration and LLM reranking; ranking pages use deterministic signals. The first version should optimize for reliable internal usage rather than public scale.

**Tech Stack:** Next.js, TypeScript, SQLite or PostgreSQL, background jobs, LLM APIs, tests with Vitest/Playwright as appropriate

---

### Task 1: Scaffold the project shell

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/package.json`
- Create: `/home/dministrator/projects/SkillHarbor/tsconfig.json`
- Create: `/home/dministrator/projects/SkillHarbor/next.config.ts`
- Create: `/home/dministrator/projects/SkillHarbor/app/layout.tsx`
- Create: `/home/dministrator/projects/SkillHarbor/app/page.tsx`
- Create: `/home/dministrator/projects/SkillHarbor/docs/plans/2026-03-11-skillharbor-design.md`
- Create: `/home/dministrator/projects/SkillHarbor/docs/plans/2026-03-11-skillharbor-implementation.md`

**Step 1: Write the failing test**

Create a smoke test that expects the home page to render the app name and top-level sections.

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test
```

Expected: FAIL because the project and page do not exist.

**Step 3: Write minimal implementation**

Scaffold a minimal Next.js app with a home page showing:
- `SkillHarbor`
- `Hot Skills`
- `Hot Projects`
- `Hot Videos`

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test
```

Expected: PASS for the smoke test.

**Step 5: Commit**

```bash
git add .
git commit -m "feat: scaffold SkillHarbor app shell"
```

### Task 2: Add the core data model and persistence layer

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/db/schema.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/db/client.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/db/migrations/`
- Create: `/home/dministrator/projects/SkillHarbor/test/db/schema.test.ts`

**Step 1: Write the failing test**

Write tests covering creation and retrieval for:
- sources
- items
- agent runs
- skill candidates

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/db/schema.test.ts
```

Expected: FAIL because schema and persistence do not exist.

**Step 3: Write minimal implementation**

Implement the initial schema with exact entities:
- `sources`
- `topics`
- `queries`
- `items`
- `item_evidence`
- `item_tags`
- `saved_items`
- `skill_candidates`
- `agent_runs`

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/db/schema.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add .
git commit -m "feat: add SkillHarbor persistence schema"
```

### Task 3: Build source adapter interfaces and built-in sources

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/sources/types.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/sources/github.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/sources/youtube.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/sources/rss.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/sources/awesome.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/sources/default-sources.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/sources/default-sources.test.ts`

**Step 1: Write the failing test**

Write tests that validate:
- adapter output normalizes into one shared candidate shape
- built-in sources load correctly by topic

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/sources/default-sources.test.ts
```

Expected: FAIL because adapters and defaults do not exist.

**Step 3: Write minimal implementation**

Define a normalized source result shape and minimal adapters. Seed built-in sources for:
- `skill`
- `project`
- `video`
- `agent`
- `automation`

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/sources/default-sources.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add .
git commit -m "feat: add source adapters and default sources"
```

### Task 4: Implement baseline recall for search

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/search/recall.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/search/tokenize.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/search/recall.test.ts`

**Step 1: Write the failing test**

Write tests for Chinese queries that recall candidates from normalized item fields and source metadata.

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/search/recall.test.ts
```

Expected: FAIL.

**Step 3: Write minimal implementation**

Implement deterministic recall over:
- title
- source description
- tags
- topic
- stored summaries

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/search/recall.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add .
git commit -m "feat: add baseline recall engine"
```

### Task 5: Implement constrained discovery agents

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/agents/types.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/agents/github-discovery.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/agents/content-discovery.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/agents/gap-discovery.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/agents/templates.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/agents/discovery-agents.test.ts`

**Step 1: Write the failing test**

Write tests that verify each agent:
- accepts constrained input
- emits structured candidate records
- respects exploration budget

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/agents/discovery-agents.test.ts
```

Expected: FAIL.

**Step 3: Write minimal implementation**

Implement the first three agent types with exact output fields:
- title
- type
- source
- link
- metrics
- evidence summary
- recommendation flags

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/agents/discovery-agents.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add .
git commit -m "feat: add constrained discovery agents"
```

### Task 6: Add LLM summarization and reranking

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/llm/summarize.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/llm/rerank.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/llm/prompts.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/llm/rerank.test.ts`

**Step 1: Write the failing test**

Write tests that verify the rerank pipeline returns Chinese output fields:
- summary
- use cases
- recommendation reason

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/llm/rerank.test.ts
```

Expected: FAIL.

**Step 3: Write minimal implementation**

Implement LLM wrappers and prompt templates for:
- Chinese summary generation
- Chinese use case generation
- query-aware reranking

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/llm/rerank.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add .
git commit -m "feat: add LLM reranking and summaries"
```

### Task 7: Build the main pages

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/app/search/page.tsx`
- Create: `/home/dministrator/projects/SkillHarbor/app/item/[id]/page.tsx`
- Create: `/home/dministrator/projects/SkillHarbor/app/admin/sources/page.tsx`
- Create: `/home/dministrator/projects/SkillHarbor/app/admin/runs/page.tsx`
- Create: `/home/dministrator/projects/SkillHarbor/src/ui/`
- Test: `/home/dministrator/projects/SkillHarbor/test/app/pages.test.tsx`

**Step 1: Write the failing test**

Write page tests for:
- home ranking sections
- search results rendering
- item detail rendering
- source admin rendering

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/app/pages.test.tsx
```

Expected: FAIL.

**Step 3: Write minimal implementation**

Build pages for:
- ranked home
- search with agent results
- item detail with Chinese explanation
- source management
- run status

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/app/pages.test.tsx
```

Expected: PASS.

**Step 5: Commit**

```bash
git add .
git commit -m "feat: add SkillHarbor product pages"
```

### Task 8: Add query execution and run tracking

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/search/run-search.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/runs/store-run.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/search/run-search.test.ts`

**Step 1: Write the failing test**

Write tests for the end-to-end search flow:
- accept Chinese query
- baseline recall
- agent exploration
- LLM enrichment
- persist run and results

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/search/run-search.test.ts
```

Expected: FAIL.

**Step 3: Write minimal implementation**

Implement orchestration for:
- query normalization
- recall
- agent execution
- reranking
- persistence

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/search/run-search.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add .
git commit -m "feat: add end-to-end search execution"
```

### Task 9: Add lightweight background support

**Files:**
- Create: `/home/dministrator/projects/SkillHarbor/src/jobs/refresh-rankings.ts`
- Create: `/home/dministrator/projects/SkillHarbor/src/jobs/refresh-default-sources.ts`
- Test: `/home/dministrator/projects/SkillHarbor/test/jobs/refresh-rankings.test.ts`

**Step 1: Write the failing test**

Write tests for:
- ranking cache refresh
- default-source refresh

**Step 2: Run test to verify it fails**

Run:
```bash
pnpm test test/jobs/refresh-rankings.test.ts
```

Expected: FAIL.

**Step 3: Write minimal implementation**

Implement small background jobs only for:
- hot ranking cache
- default-source sync

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test test/jobs/refresh-rankings.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add .
git commit -m "feat: add background ranking refresh"
```

### Task 10: Verify the product end to end

**Files:**
- Test: `/home/dministrator/projects/SkillHarbor/test/`

**Step 1: Write the failing test**

Define the acceptance scenario:
- user lands on ranked home
- user runs Chinese query
- agent exploration produces structured records
- result detail shows Chinese explanation

**Step 2: Run test to verify it fails**

Run the highest-value integration/e2e test before completing.

**Step 3: Write minimal implementation**

Fill any missing glue needed to make the acceptance flow pass.

**Step 4: Run test to verify it passes**

Run:
```bash
pnpm test
pnpm build
```

Expected: PASS.

**Step 5: Commit**

```bash
git add .
git commit -m "feat: complete SkillHarbor v1"
```
