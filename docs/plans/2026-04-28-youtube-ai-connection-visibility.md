# YouTube AI Connection Visibility Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在 `/admin/model` 页面显示 YouTube AI 能力状态，并提供最小测试入口，复用现有 Codex OAuth / API Key 连接。

**Architecture:** 新增一个服务端状态构建模块和一个测试接口，把现有 YouTube runtime 的后端优先级与 provider 连接状态转换成管理页可消费的 UI 数据。页面端只消费该状态，不自己推断连接能力。

**Tech Stack:** Next.js App Router, React client components, Vitest, existing LLM provider/runtime modules

---

### Task 1: Add YouTube AI status builder

**Files:**
- Create: `src/youtube/admin-ai-status.ts`
- Test: `test/youtube/admin-ai-status.test.ts`

**Step 1: Write the failing test**

覆盖：
- 无后端时返回全部不可用
- 仅 OpenAI 连接时返回 `openai` 可用
- 有 vLLM 健康时优先后端变成 `vllm`
- 有 Ollama 健康且无 vLLM 时优先后端变成 `ollama`

**Step 2: Run test to verify it fails**

Run: `corepack pnpm exec vitest run test/youtube/admin-ai-status.test.ts`

**Step 3: Write minimal implementation**

导出一个构建函数，返回：
- `backendOrder`
- `preferredBackend`
- `backends`
- `features`
- `summaryMessage`

**Step 4: Run test to verify it passes**

Run: `corepack pnpm exec vitest run test/youtube/admin-ai-status.test.ts`

### Task 2: Add status and test API routes

**Files:**
- Create: `app/api/youtube/admin-ai-status/route.ts`
- Create: `app/api/youtube/admin-ai-test/route.ts`
- Test: `test/app/youtube-admin-ai-routes.test.ts`

**Step 1: Write the failing tests**

覆盖：
- 状态接口返回 UI 需要的数据
- 测试接口返回 provider / vLLM / Ollama 的测试结果

**Step 2: Run tests to verify they fail**

Run: `corepack pnpm exec vitest run test/app/youtube-admin-ai-routes.test.ts`

**Step 3: Write minimal implementation**

状态接口调用状态构建模块；测试接口调用同一模块的 probe 能力。

**Step 4: Run tests to verify they pass**

Run: `corepack pnpm exec vitest run test/app/youtube-admin-ai-routes.test.ts`

### Task 3: Update `/admin/model` UI

**Files:**
- Modify: `src/ui/model-connection/model-connection-view.tsx`
- Test: `test/app/model-connection-page.test.tsx`

**Step 1: Write the failing UI test**

覆盖：
- 初始展示 YouTube AI 能力面板
- 测试按钮加载并显示结果

**Step 2: Run test to verify it fails**

Run: `corepack pnpm exec vitest run test/app/model-connection-page.test.tsx`

**Step 3: Write minimal implementation**

新增：
- 首屏拉取状态
- “测试 YouTube AI 能力” 按钮
- 状态/错误反馈

**Step 4: Run test to verify it passes**

Run: `corepack pnpm exec vitest run test/app/model-connection-page.test.tsx`

### Task 4: Verify integration

**Files:**
- No code changes

**Step 1: Run targeted tests**

Run:
- `corepack pnpm exec vitest run test/youtube/admin-ai-status.test.ts test/app/youtube-admin-ai-routes.test.ts test/app/model-connection-page.test.tsx`

**Step 2: Run typecheck**

Run: `corepack pnpm exec tsc --noEmit`

**Step 3: Stop if unrelated baseline failures remain elsewhere**

只报告本次范围验证结果，不顺手处理无关既有失败。
