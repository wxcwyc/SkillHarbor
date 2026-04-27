# SkillHarbor Design

## Summary

`SkillHarbor` is a Chinese-first internal discovery tool for finding useful skills, open-source projects, and related videos. Its first version focuses on user-initiated search with agent-assisted exploration rather than scheduled background harvesting as the primary product behavior.

The product goal is not just to aggregate links. It should help users quickly understand what an item is, when it is useful, and why it is worth attention, especially in cases where GitHub or other native search tools do not surface the best candidates.

## Product Scope

### In Scope

- Chinese-first internal web tool
- Multi-source discovery across GitHub, YouTube, RSS, awesome lists, and manually added sources
- User search triggers immediate agent exploration
- Default ranking views for hot skills, projects, and videos
- LLM-generated Chinese summaries, use cases, and recommendation reasons
- Manual source management
- Candidate marking for "worth deeper research" and "could become a skill"

### Out of Scope

- Public multi-tenant website
- Fully automated skill publishing
- Open-ended autonomous browsing without task templates
- Complex auth or community features
- High-risk automation across authenticated sites

## Core Product Thesis

The core of the first version is not the dashboard. The core is the discovery engine.

The platform should combine:

1. Broad candidate recall from multiple sources
2. Agent-led active exploration for user queries
3. LLM-based Chinese explanation and reranking

This same engine can later support adjacent domains such as tool recommendation, video recommendation, SaaS discovery, or product recommendation.

## User Experience

### Default Home Experience

The home page should default to ranked discovery rather than raw recency. Users should immediately see useful categories such as hot skills, hot projects, and hot videos, ordered by understandable signals such as stars, freshness, source authority, and internal saved counts.

### Search Experience

The primary interaction is Chinese search. A user can type intent-driven queries such as:

- "找能自动管理 Linear 的 skill"
- "适合 Codex 的 workflow skill"
- "值得关注的 agent 工具"

The system should:

1. Run baseline recall across indexed sources
2. Launch a topic-specific discovery agent for deeper exploration
3. Merge recalled and newly discovered items
4. Use an LLM to rerank and explain results in Chinese

### Detail Experience

Each item detail page should provide:

- What it is
- Recommended use cases
- Why it was surfaced
- Source link
- Basic metrics such as stars, updated time, or source type

## Discovery Architecture

### Main Layers

- `source adapters`
  Collect from GitHub, YouTube, RSS, awesome lists, and manual sources
- `discovery agents`
  Actively explore sources for a user query or topic template
- `ranking and explanation`
  Use an LLM to summarize, label, and rerank in Chinese
- `web app`
  Present ranked lists, search, details, and internal admin controls

### Why Not Copy OpenClaw Directly

`openclaw` is useful as a reference for agent capability organization, tool execution, and future extensibility. It is not the right first-version application skeleton because `SkillHarbor` is primarily a discovery product, not an agent runtime.

## Agent Model

### Agent Type

The first version should use constrained task-oriented discovery agents rather than fully open-ended agents.

Each agent run has fixed inputs:

- `topic`
- `goal`
- `query seeds`
- `source policy`
- `budget`
- `output schema`

### First-Version Agent Flow

1. Expand query seeds
2. Search allowed sources
3. Inspect top candidate pages
4. Extract evidence
5. Keep or discard candidates
6. Emit structured records
7. Send records to LLM summarization and reranking

### First-Version Agent Types

- `GitHub discovery agent`
- `content discovery agent`
- `gap discovery agent`

The `gap discovery agent` should only identify recurring unmet needs and produce skill-candidate records. It should not auto-publish new skills in v1.

## Data Model

The first version should center around these entities:

- `sources`
- `topics`
- `queries`
- `items`
- `item_evidence`
- `item_tags`
- `saved_items`
- `skill_candidates`
- `agent_runs`

## Pages

### `/`

Default ranked discovery across categories:

- hot skills
- hot projects
- hot videos

### `/search`

Chinese search with agent-assisted exploration and explanation.

### `/item/[id]`

Detail page with summary, use cases, source, metrics, and recommendation reason.

### `/admin/sources`

Manage built-in and custom sources.

### `/admin/runs`

View discovery runs, run states, and failures.

## Ranking Strategy

### Default Ranking

Do not use the LLM for default home rankings. Use explainable ranking based on:

- stars or equivalent popularity
- recent activity
- source reliability
- theme fit
- internal save or shortlist counts

### Search Ranking

Use hybrid retrieval:

1. Rules-based recall
2. Agent-based exploration
3. LLM reranking and explanation

## Technology Direction

Recommended first-version stack:

- `Next.js` for app shell and server routes
- `PostgreSQL` or `SQLite` for initial storage
- background job runner for small recurring tasks
- LLM integration for summarization and reranking

The architecture should leave room for future extraction of agent workers into separate services.

## Naming

Project name:

- `SkillHarbor`

Positioning:

- internal discovery tool
- Chinese-first
- skills, projects, and videos first
- extensible discovery engine later
