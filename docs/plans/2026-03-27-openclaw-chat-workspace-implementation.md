# OpenClaw Chat Workspace Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 把 `/chat` 改造成 OpenClaw 风格的独立聊天工作区，让主线程干净、runtime 默认隐藏、结果内容卡片化。

**Architecture:** 保留现有 chat runtime、SSE、polling、artifact 和 debug 数据结构，只重构前端页面壳、消息布局和信息显隐层级。`ChatView` 继续作为核心容器，但从内容页组件重构为 workspace shell，并把 runtime/debug 细节下沉到隐藏 inspector。 

**Tech Stack:** Next.js App Router, React client components, TypeScript, global CSS, Vitest, Testing Library

---

### Task 1: Write UI Structure Tests For The New Workspace

**Files:**
- Modify: `test/ui/chat-view.test.tsx`
- Reference: `src/ui/chat/chat-view.tsx`

**Step 1: Write the failing test**

Add tests that expect:
- no `SignalDeck`-style masthead copy in the main chat thread
- a dedicated workspace header
- runtime details hidden behind an explicit action instead of always expanded
- message thread and composer dock markers to exist

**Step 2: Run test to verify it fails**

Run: `pnpm test test/ui/chat-view.test.tsx`

Expected: FAIL because current `ChatView` still renders the old content-page structure.

**Step 3: Write minimal implementation**

Do not implement yet. Move to Task 2 after observing the failing assertions.

**Step 4: Run test to verify it still fails for the expected reason**

Run: `pnpm test test/ui/chat-view.test.tsx -t "workspace"`

Expected: FAIL with missing new layout markers.

### Task 2: Replace SignalDeck Layout With Workspace Shell

**Files:**
- Modify: `src/ui/chat/chat-view.tsx`
- Modify: `app/chat/page.tsx`
- Test: `test/ui/chat-view.test.tsx`

**Step 1: Write the failing test**

Use the tests from Task 1 as the active red tests.

**Step 2: Run test to verify it fails**

Run: `pnpm test test/ui/chat-view.test.tsx`

Expected: FAIL because the workspace shell does not yet exist.

**Step 3: Write minimal implementation**

Change `ChatView` so it renders:
- `chat-workspace`
- `chat-workspace-header`
- `chat-thread`
- `chat-composer-dock`

Remove the `SignalDeck` wrapper from the chat page path.

**Step 4: Run test to verify it passes**

Run: `pnpm test test/ui/chat-view.test.tsx`

Expected: PASS for structure assertions.

### Task 3: Move Runtime And Debug Into Hidden Inspector

**Files:**
- Modify: `src/ui/chat/chat-view.tsx`
- Modify: `app/globals.css`
- Test: `test/ui/chat-view.test.tsx`

**Step 1: Write the failing test**

Add tests that expect:
- runtime details not shown by default
- a visible lightweight status trigger on assistant messages
- clicking the trigger reveals runtime/debug details

**Step 2: Run test to verify it fails**

Run: `pnpm test test/ui/chat-view.test.tsx -t "runtime"`

Expected: FAIL because runtime details are currently rendered inline.

**Step 3: Write minimal implementation**

Refactor message chrome:
- keep status chip visible
- move run details into hidden expandable inspector
- keep JSON link and debug content inside the inspector

**Step 4: Run test to verify it passes**

Run: `pnpm test test/ui/chat-view.test.tsx -t "runtime"`

Expected: PASS.

### Task 4: Restyle Message Bubbles And Result Cards

**Files:**
- Modify: `src/ui/chat/chat-view.tsx`
- Modify: `app/globals.css`
- Test: `test/ui/chat-view.test.tsx`

**Step 1: Write the failing test**

Add assertions for:
- dedicated assistant/user row wrappers
- result cards rendered inside the assistant message body
- recommendation/list/report content using unified card containers

**Step 2: Run test to verify it fails**

Run: `pnpm test test/ui/chat-view.test.tsx -t "card|bubble|thread"`

Expected: FAIL because the current DOM does not expose the new structure.

**Step 3: Write minimal implementation**

Create consistent message substructure:
- row
- bubble
- meta/status area
- body
- artifact card region

Keep existing data rendering behavior intact while changing presentation.

**Step 4: Run test to verify it passes**

Run: `pnpm test test/ui/chat-view.test.tsx`

Expected: PASS.

### Task 5: Upgrade Composer Into A Floating Workspace Dock

**Files:**
- Modify: `src/ui/chat/chat-view.tsx`
- Modify: `app/globals.css`
- Test: `test/ui/chat-view.test.tsx`

**Step 1: Write the failing test**

Add assertions for:
- composer dock wrapper
- sticky/fixed composer container class
- preserved send behavior and textarea label

**Step 2: Run test to verify it fails**

Run: `pnpm test test/ui/chat-view.test.tsx -t "composer"`

Expected: FAIL because the old composer structure is still in use.

**Step 3: Write minimal implementation**

Refactor the input area into a dedicated dock with:
- helper text
- textarea
- send action row

Do not change submit logic.

**Step 4: Run test to verify it passes**

Run: `pnpm test test/ui/chat-view.test.tsx -t "composer"`

Expected: PASS.

### Task 6: Preserve Streaming And Run Hydration Behavior

**Files:**
- Modify: `src/ui/chat/chat-view.tsx`
- Test: `test/ui/chat-view.test.tsx`
- Test: `test/app/chat-runtime-stream-route.test.ts`
- Test: `test/app/chat-runtime-route.test.ts`
- Test: `test/app/chat-run-submit-route.test.ts`

**Step 1: Write the failing test**

If needed, tighten current tests so they verify:
- queued state still appears
- delta text still streams into the active bubble
- completed payload still hydrates the final result

**Step 2: Run test to verify it fails**

Run: `pnpm test test/ui/chat-view.test.tsx test/app/chat-runtime-stream-route.test.ts test/app/chat-runtime-route.test.ts test/app/chat-run-submit-route.test.ts`

Expected: FAIL only if the UI refactor broke runtime hydration.

**Step 3: Write minimal implementation**

Adjust state wiring so the new DOM structure preserves:
- SSE updates
- polling fallback
- context updates
- final result hydration

**Step 4: Run test to verify it passes**

Run: `pnpm test test/ui/chat-view.test.tsx test/app/chat-runtime-stream-route.test.ts test/app/chat-runtime-route.test.ts test/app/chat-run-submit-route.test.ts`

Expected: PASS.

### Task 7: Verify Full Chat Surface

**Files:**
- Modify: `app/globals.css`
- Test: `test/chat/orchestrator.test.ts`
- Test: `test/chat/llm.test.ts`
- Test: `test/ui/chat-view.test.tsx`

**Step 1: Run focused suite**

Run:

```bash
pnpm test test/chat/orchestrator.test.ts test/chat/llm.test.ts test/ui/chat-view.test.tsx test/app/chat-runtime-route.test.ts test/app/chat-run-submit-route.test.ts test/app/chat-runtime-stream-route.test.ts
```

Expected: PASS.

**Step 2: Run type-check**

Run:

```bash
pnpm exec tsc --noEmit
```

Expected: PASS.

**Step 3: Review mobile/desktop layout classes**

Check `app/globals.css` for responsive breakpoints and ensure:
- thread width is controlled
- composer remains usable on mobile
- inspector does not overflow

**Step 4: Commit**

```bash
git add docs/plans/2026-03-27-openclaw-chat-workspace-design.md docs/plans/2026-03-27-openclaw-chat-workspace-implementation.md src/ui/chat/chat-view.tsx app/chat/page.tsx app/globals.css test/ui/chat-view.test.tsx
git commit -m "feat: redesign chat as openclaw-style workspace"
```
