# LLM Connection Guide

## What This Module Does

`SkillHarbor` now has a standalone `llm connection` layer for summary generation and reranking. It is separate from any future project login system.

## Connection Order

The resolver chooses the first usable auth path:

1. `codex-session`
2. stored `codex-oauth`
3. explicit `api-key`

If none are usable, the app falls back to local Chinese summary generation instead of failing the whole search flow.

## Current Files

- `src/llm/auth/types.ts`
- `src/llm/auth/codex-session.ts`
- `src/llm/auth/codex-oauth.ts`
- `src/llm/auth/api-key.ts`
- `src/llm/auth/resolve-connection.ts`
- `src/llm/auth/store.ts`
- `src/llm/provider.ts`

## Operational Notes

- `codex-session` reads local Codex auth state from `~/.codex/auth.json`.
- `codex-oauth` uses OpenAI Codex OAuth PKCE and stores auth sessions plus sanitized connection state in a shared server-side SQLite database.
- If localhost callback is unavailable, the flow can complete from a pasted redirect URL.
- `api-key` requires explicit enablement. It is not auto-selected just because env vars exist.
- UI should only consume `listConnectionsForUi` or equivalent sanitized responses.

## Persistence

- LLM OAuth sessions and stored model connections now persist at `.data/skillharbor.sqlite`.
- You can override that path with `SKILLHARBOR_DB_PATH` when you need an isolated database for tests or alternate environments.
- This persistence currently only covers `llm_auth_sessions` and `llm_connections`.
- Other app data is still backed by the in-memory database layer.

## Expected Environment

Optional provider env vars:

- `SKILLHARBOR_LLM_BASE_URL`
- `SKILLHARBOR_LLM_MODEL`
- `SKILLHARBOR_LLM_API_KEY`

`SKILLHARBOR_LLM_API_KEY` only matters when explicit API key fallback is enabled by the caller.

## Degraded Mode

When auth is missing, expired, or needs reauthorization:

- provider requests return structured connection state
- `generateChineseSummary` falls back to local summary generation
- search remains usable
- admin UI can surface reconnect or reauth actions
- expired `codex-session` and `codex-oauth` credentials can refresh against the OpenAI token endpoint before falling back to `reauth_required`
