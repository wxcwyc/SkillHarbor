# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
pnpm dev                        # Start Next.js dev server
pnpm build                      # Production build
pnpm test                       # Run all tests (Vitest, jsdom environment)
pnpm test:llm-auth              # Run LLM auth tests only
vitest run test/path/to/file.test.ts  # Run a single test file
```

## Architecture Overview

**Stack**: Next.js 15 (App Router), React 19, TypeScript, MongoDB, Vitest.

```
app/          → Next.js pages and API route handlers
src/          → Business logic (no Next.js dependencies)
  youtube/    → Core YouTube analysis pipeline
  llm/        → LLM provider abstraction
  db/         → In-memory database (LLM auth session state)
  rankings/   → MongoDB leaderboard store
  ui/         → React components
test/         → Vitest tests mirroring src/ and app/ structure
config/       → JSON assistant configuration files
```

## YouTube Analysis Pipeline

The main product feature. Data flows through independent stages, each stored separately in MongoDB:

1. **Ingest** (`src/youtube/ingest.ts`) — URL → videoId → metadata + caption tracks → normalized transcript segments → `youtube_videos` + `youtube_transcripts` collections. Transcript version is a SHA1 hash of track identity + segment content.

2. **Summary** (`src/youtube/summary-service.ts`) — Priority chain: LLM inference → local transcript extraction → `@steipete/summarize` CLI → LLM provider fallback. Results cached in-memory and persisted to the video record.

3. **Translation** (`src/youtube/translation-service.ts`) — LLM batch translation stored in `youtube_translations`.

4. **Highlights** (`src/youtube/highlight-service.ts`, `src/youtube/highlights/`) — Profile-driven detection with optional LLM reranking. Profiles define signals, rules, and output settings; stored in `youtube_highlight_profiles`.

5. **Analysis Snapshot** (`src/youtube/api.ts`) — Aggregates all stages into `YoutubeAnalysisSnapshot` with per-stage status (`missing | ready | failed | stale`).

**View Model pattern**: `src/youtube/view-model.ts` accepts an injected `YoutubeVideoPageClient` interface — the real implementation calls API routes, tests inject mocks.

**Store** (`src/youtube/store.ts`): Singleton MongoDB client. Collections use composite string IDs (e.g., `youtube:{videoId}:{lang}:{version}`). DB name from `SKILLHARBOR_MONGO_DB` env (default: `skillharbor`).

## LLM Provider (`src/llm/provider.ts`)

Single abstraction supporting three wire formats detected by `baseUrl`:
- **Chat Completions** — standard OpenAI `/v1/chat/completions`
- **Responses API** — `/responses` suffix
- **Codex Responses** — `chatgpt.com/backend-api/codex/responses` (SSE streaming, `stream: true`)

Auth types: `api-key`, `codex-oauth`, `codex-session` (session auth is blocked — returns `missing` state). Codex OAuth uses PKCE; tokens auto-refresh on 401. Daily token budget enforced per `usageSource` string before each request.

`requestProviderStructuredJson<T>()` is the generic entry point for all LLM calls that return structured JSON. It handles JSON extraction from fenced code blocks and balanced-brace snippets.

## Key Environment Variables

| Variable | Purpose |
|---|---|
| `SKILLHARBOR_MONGO_DB` | MongoDB database name (default: `skillharbor`) |
| `SKILLHARBOR_SUMMARIZE_BIN` | Path to summarize binary (default: local node_modules/.bin/summarize) |
| `SKILLHARBOR_YOUTUBE_SUMMARIZE` | `auto`/`0`/`false` to disable summarize feature |
| `SKILLHARBOR_YOUTUBE_SUMMARIZE_TIMEOUT_MS` | Timeout for summarize CLI (default: 12000) |
| `SKILLHARBOR_YOUTUBE_SUMMARIZE_MODEL` | Model override for summarize CLI |
| `SKILLHARBOR_YOUTUBE_SUMMARY_MAX_CHARS` | Max chars for summary output (default: 480) |

## Testing Conventions

- Tests live in `test/` mirroring the source layout.
- Services with module-level in-memory state expose a `__reset*ForTests()` function — call it in `beforeEach`/`afterEach` to avoid cross-test leakage.
- The summarize feature is disabled in tests unless `SKILLHARBOR_TEST_ENABLE_YOUTUBE_SUMMARIZE=1`.
- `vitest.setup.ts` is loaded before all tests; `vitest.config.ts` sets `environment: "jsdom"`.

## Code Conventions (from AGENTS.md)

- Clarify ambiguous requirements before implementing.
- Prefer the smallest solution; no speculative abstractions.
- Modify only files directly related to the task.
- Verify with concrete checks (tests/build/typecheck) before claiming completion.
- For code review: prioritize correctness bugs, regressions, security, missing tests — with file/line references.
