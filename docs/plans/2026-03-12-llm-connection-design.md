# SkillHarbor LLM Connection Design

## Scope

This design covers model connectivity only. It does not introduce project login, user auth, or tenant identity.

## Auth Precedence

`SkillHarbor` resolves model access in this order:

1. `codex-session`
2. saved `codex-oauth`
3. explicit `api-key`

`api-key` is not a default path. Environment variables alone do not activate it unless the caller explicitly enables fallback mode.

## Supported Auth Types

### `codex-session`

Reads local Codex auth material from `~/.codex/auth.json` and converts it into a provider-ready connection.

### `codex-oauth`

Creates an OpenAI Codex OAuth PKCE browser login, supports localhost callback or pasted redirect URL completion, stores the resulting tokens server-side, and can refresh expired connections later.

The current implementation persists `llm_auth_sessions` and `llm_connections` in `.data/skillharbor.sqlite` through a shared server-side SQLite database. This keeps browser login handoff and connection status stable across requests and process restarts without migrating the rest of the app's in-memory data model yet.

### `api-key`

Remains available only as an explicit fallback for environments where Codex session auth and browser auth are not available.

## Runtime Rules

- Tokens stay server-side.
- UI reads only sanitized connection records.
- Expired `codex-oauth` tokens attempt refresh before falling back to `reauth_required`.
- Search and rerank still work in degraded mode by using local summary generation when no live connection is available.
