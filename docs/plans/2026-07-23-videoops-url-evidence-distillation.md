# VideoOps URL Evidence Distillation Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Convert user-provided URLs into concise Chinese supporting material while retaining raw source text only in an internal trace store.

**Architecture:** Add a small URL import service with a Steam structured adapter and generic browser fallback. Distill normalized source documents through the existing VideoOps LLM connection, persist raw captures separately, and save only validated Chinese output as user evidence.

**Tech Stack:** TypeScript, Next.js route handlers, Steam Web API, Puppeteer/Lightpanda fallback, existing OpenAI-compatible structured JSON provider, Vitest.

---

### Task 1: Steam Structured Source Adapter

**Files:**
- Create: `src/video/evidence/steam-source.ts`
- Test: `test/video/steam-evidence-source.test.ts`

1. Write failing tests for AppID extraction, `appdetails` URL construction, successful normalization, and failed Steam responses.
2. Run the focused test and confirm the adapter is missing.
3. Implement the adapter using `https://store.steampowered.com/api/appdetails`, `cc=cn`, and `l=schinese`.
4. Bound and normalize name, descriptions, genres, categories, developers, publishers, and release state.
5. Run the focused test and commit.

### Task 2: Internal Source Capture Store

**Files:**
- Create: `src/video/evidence/source-capture-store.ts`
- Test: `test/video/evidence-source-capture-store.test.ts`

1. Write failing persistence tests for a capture linked to job, asset, and evidence.
2. Implement a JSON store at `videoOpsStorePath("source-captures.json")`.
3. Store bounded raw text and a SHA-256 content hash.
4. Expose only create/get testable store functions; do not add a public API.
5. Run tests and commit.

### Task 3: LLM Evidence Distillation

**Files:**
- Create: `src/video/evidence/url-import.ts`
- Test: `test/video/url-evidence-import.test.ts`

1. Write failing tests for Steam routing, generic routing, Chinese structured output, invalid output, missing LLM, and cross-host redirects.
2. Normalize both adapters into `{adapter, sourceUrl, finalUrl, title, rawText, structuredSource}`.
3. Call `requestProviderStructuredJson` through `resolveVideoOpsLlmConnection`.
4. Instruct the model to separate source facts from video evidence and output Simplified Chinese.
5. Validate and render sections: `资料摘要`, `核心机制/特点`, `可用卖点`, `主题标签`, `风险与不确定项`.
6. Reject invalid output without returning raw content.
7. Run tests and commit.

### Task 4: Evidence API Integration

**Files:**
- Modify: `app/api/video/evidence/route.ts`
- Modify: `test/app/video-evidence-route.test.ts`

1. Replace URL-only raw extraction with the URL import service.
2. Create the visible `EvidenceRecord` from processed Chinese text.
3. Persist the internal source capture after evidence creation.
4. Keep manual text and file paths unchanged.
5. Return clear 400/503 Chinese errors for source and LLM failures.
6. Verify the evidence response contains no raw storefront text.

### Task 5: Import Feedback UI

**Files:**
- Modify: `src/ui/clip/evidence-panel.tsx`
- Modify: `test/ui/evidence-panel.test.tsx`

1. Add a URL-specific busy label `解析资料中...`.
2. Keep the existing source title and processed evidence rendering.
3. Verify URL-only submission and error recovery.

### Task 6: End-to-End Verification

1. Run focused evidence, research, browser, and UI tests.
2. Run `node node_modules/typescript/bin/tsc --noEmit`.
3. Run `node node_modules/next/dist/bin/next build`.
4. Call the local evidence import flow with the Bellwright Steam URL and verify Chinese structured output without storefront navigation or system requirements noise.
5. Confirm production VideoOps index checksums are unchanged by tests.

