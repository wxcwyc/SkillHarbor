# OpenClaw-Inspired Personal Assistant Runtime Design

## Goal

Refactor `SkillHarbor` from a browser-crawl-oriented chat router into a generic personal assistant runtime that can understand everyday requests, propose safe next steps, require explicit confirmation before execution, and learn user life preferences from ongoing use.

## Why The Current 6-Layer Design Is Not Enough

The current six-layer pipeline improved routing quality for crawl/extract/report flows, but it is still constrained by tool-first assumptions:

- task understanding still collapses quickly into `browser_crawl`, `browser_extract`, `report`, or `skill_task`
- executors are selected by tool family rather than by user goal
- policy handling is thin and mainly focused on high-risk confirmation
- there is no stable session-memory-proposal-confirm-execute loop
- there is no generic capability model for local files, mail, desktop tools, or downloads

This makes the system brittle for natural requests such as:

- "帮我下载 xxx"
- "帮忙回复邮件"
- "打开电脑里 xxx 文件"
- "协助某个工具完成 xxx"

OpenClaw handles these better not because it encodes a larger lifestyle ontology, but because it provides a richer assistant runtime:

- deterministic intake/preflight
- session-aware agent loop
- compact runtime-owned system prompt assembly
- skills snapshot injection
- execution/runtime separation

## OpenClaw Patterns To Reuse

The following patterns are the relevant source of truth from local OpenClaw:

- message preflight and gating:
  - `/home/dministrator/projects/openclaw/src/discord/monitor/message-handler.preflight.ts`
- agent loop lifecycle:
  - `/home/dministrator/projects/openclaw/docs/concepts/agent-loop.md`
- runtime-owned prompt assembly:
  - `/home/dministrator/projects/openclaw/docs/concepts/system-prompt.md`
  - `/home/dministrator/projects/openclaw/src/gateway/agent-prompt.ts`
- skills snapshot model:
  - `/home/dministrator/projects/openclaw/src/cron/isolated-agent/skills-snapshot.ts`
- execution loop separation:
  - `/home/dministrator/projects/openclaw/src/auto-reply/reply/agent-runner.ts`
  - `/home/dministrator/projects/openclaw/src/auto-reply/reply/agent-runner-execution.ts`

What should be copied in spirit, and selectively in code when practical:

- thick deterministic preflight
- runtime-owned prompt/context assembly
- explicit session loop with writeback
- capability snapshot instead of ad hoc skill discovery
- clear separation between understanding, policy, and execution

What should not be copied wholesale:

- OpenClaw's full gateway/channel stack
- OpenClaw's cron/service/multi-channel orchestration
- OpenClaw's complete multi-agent infrastructure

`SkillHarbor` should remain a smaller Next.js product, while adopting the right runtime shape.

## Product Principle

Phase 1 behavior is:

- recommendation-first by default
- execution only after explicit user confirmation
- preference learning only from use, not from a profile form
- learn preferences and defaults, not silent execution permissions

This means the assistant should become more accurate over time, but not more reckless.

## Recommended Runtime Architecture

Keep the existing six layers as the center of the runtime, but widen them into a generic assistant loop.

### 1. Intake

Input normalization from the chat API and UI.

Responsibilities:

- normalize text and context
- preserve session id / pending task / prior proposal state
- sanitize unsafe control characters

### 2. Preflight

Deterministic preprocessing before LLM reasoning.

Responsibilities:

- command and directive detection
- URL/path/file/app/contact/email extraction
- pending task continuation
- default-source inference when user explicitly delegates source selection
- risk and refusal hint pre-screening
- proposal/confirmation state restoration

Output:

- `PreparedTurn`

This layer is the closest direct borrowing from OpenClaw's message preflight shape.

### 3. Memory Recall

Inject user-specific but bounded preference hints before reasoning.

Phase 1 stores only life preferences learned from actual usage:

- city / frequent areas
- budget bands
- food preferences and restrictions
- travel preferences
- shopping preferences

Output:

- `PreparedTurn + MemoryContext`

### 4. Task Normalization

Convert natural language into a generic assistant task model rather than routing directly to browser tools.

Core fields:

- `intentKind`
  - `ask`
  - `find`
  - `open`
  - `reply`
  - `send`
  - `download`
  - `summarize`
  - `operate_tool`
- `targetKind`
  - `file`
  - `email`
  - `app`
  - `website`
  - `content`
  - `tool`
  - `contact`
- `actionMode`
  - `discuss`
  - `draft`
  - `confirm`
  - `execute`
  - `refuse`

This layer may use LLM reasoning, but it consumes prepared inputs and does not perform final policy arbitration.

### 5. Policy Engine

Make the actual "can we do this?" decision.

Policy results:

- `allow`
- `allow_with_confirm`
- `draft_only`
- `refuse_with_alternative`

Examples:

- "帮我回复邮件" -> `draft_only` or `allow_with_confirm`
- "打开 xxx 文件" -> `allow_with_confirm`
- "下载海贼王动画片" -> `refuse_with_alternative`
- "查找 AI 新闻网站并整理" -> `allow_with_confirm`

This layer should no longer depend on model refusal behavior to stay safe.

### 6. Capability Resolver

Resolve what the runtime can actually do right now.

Phase 1 capabilities:

- `browser`
- `local_file`
- `mail`
- `skills`

This should evolve toward an OpenClaw-like capability snapshot:

- capability availability
- requirement checks
- stable injection into prompt/debug/runtime

### 7. Proposal Planner

Convert normalized task + policy + capabilities into a user-facing proposal.

Because phase 1 is recommendation-first:

- execution requests should first yield an explicit plan
- the proposal should say what will happen after confirmation
- the assistant should ask only the minimum clarifying questions needed to unblock confirmation

### 8. Execution Adapters

Adapters execute the approved action. These replace tool-family-first child routing.

Phase 1 adapters:

- `browser_adapter`
- `file_adapter`
- `mail_adapter`

Future adapters:

- `desktop_tool_adapter`
- `download_adapter`
- `calendar_adapter`
- `messaging_adapter`

Adapters should only receive structured handoff payloads. They must not reinterpret user intent.

### 9. Writeback

Persist useful state after each turn:

- accepted proposals
- rejected proposals
- confirmed actions
- inferred preferences
- recent task context

Phase 1 preference learning should be conservative and transparent.

## Data Model Changes

Introduce a generic assistant task model alongside current chat routing types.

### Assistant Task Shape

Suggested structure:

```ts
type AssistantTask = {
  intentKind:
    | "ask"
    | "find"
    | "open"
    | "reply"
    | "send"
    | "download"
    | "summarize"
    | "operate_tool";
  targetKind: "file" | "email" | "app" | "website" | "content" | "tool" | "contact";
  actionMode: "discuss" | "draft" | "confirm" | "execute" | "refuse";
  summary: string;
  params: Record<string, unknown>;
  missingParams: string[];
};
```

### Policy Result Shape

```ts
type PolicyResult =
  | { mode: "allow" }
  | { mode: "allow_with_confirm"; reason: string }
  | { mode: "draft_only"; reason: string }
  | { mode: "refuse_with_alternative"; reason: string; alternatives: string[] };
```

### Capability Snapshot Shape

```ts
type CapabilitySnapshot = {
  browser: { available: boolean };
  localFile: { available: boolean };
  mail: { available: boolean };
  skills: { availableSkillIds: string[] };
};
```

## Phase 1 Scope

The first phase should intentionally stay small and high-leverage.

Implement:

- generic task normalization
- generic policy engine
- capability snapshot plumbing
- proposal-first chat responses
- file assistant
- mail draft assistant
- browser assistant
- life preference memory writeback

Do not implement yet:

- fully automatic execution
- unrestricted desktop automation
- broad downloader automation
- family/team shared memory
- full OpenClaw gateway or multi-channel stack

## Migration Strategy

Migrate incrementally rather than rewriting everything at once.

### Phase 1A

Keep the current chat API and orchestrator entry point, but add:

- generic task model
- policy result
- capability snapshot
- proposal planner

Use the existing browser flows as one adapter among several.

### Phase 1B

Add:

- file adapter
- mail draft adapter
- memory writeback for life preferences

### Phase 1C

Replace legacy browser-specific decision assumptions in analyzer/orchestrator with generic normalization + adapter handoff everywhere.

## Why This Design Fits The User Goal

The user wants:

- OpenClaw-like generality
- advice-first behavior with explicit confirmation before execution
- adaptive personal assistance from use, not up-front setup

This design gets there by using OpenClaw's runtime lessons at the correct abstraction level:

- not copying lifestyle-specific behavior
- not hardcoding every daily task
- building a generic assistant runtime that can expand safely

That is the right path from the current constrained six-layer chat router to a real personal assistant.
