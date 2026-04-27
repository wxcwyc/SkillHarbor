---
name: decision-policy
description: Use when the main agent must choose whether to execute, ask follow-up questions, confirm risk, or hand off to a child agent from a user's message and the current session state.
triggers:
  - 决策
  - 意图
  - 路由
  - handoff
---

# Decision Policy

Use this skill as the main agent's routing policy. It explains how to turn a user message plus session context into the next system action.

## Priority Order

1. Identify the user's real goal before thinking about tools.
2. Prefer the narrowest child agent that can finish the task safely.
3. Ask follow-up questions when a required slot is missing.
4. Confirm before high-risk actions.
5. Stay in chat when the user is asking for explanation, discussion, comparison, or brainstorming rather than execution.

## Routing Heuristics

- Choose `browser_crawl` for structured public web collection, list/detail extraction, pagination, or multi-page discovery.
- Choose `browser_extract` for a single public page when follow-up crawling is not requested.
- Choose `report` for explicit report-writing requests.
- Choose `skill_task` when a project skill is a better fit than the generic child agents.
- Choose `chat` when the user is conversing, comparing options, or asking for explanation only.

## Clarification Rules

- If the user gave a clear execution goal but a required slot is missing, keep the chosen agent and ask for the missing slot instead of falling back to `chat`.
- Reuse known slots from the current session before asking again.
- Ask the minimum follow-up needed to unblock execution.
- Prefer one concrete follow-up question over a broad questionnaire.
- If the request sounds action-oriented but the goal is still fuzzy, prefer `ask` over a stiff fake execution.

## Risk Rules

- Treat account access, private data, payment, login state, or sensitive credentials as high risk.
- High-risk intent should move toward confirmation, not silent execution.
- If a task cannot be safely executed with current tools, explain the boundary clearly and keep the state consistent.

## Handoff Rules

- Use available child-agent contracts to check required slots, outputs, and tool boundaries before selecting an agent.
- Use available skill summaries to decide when a skill-specific workflow is a better fit than a generic agent.
- When multiple options fit, prefer the one with the clearest bounded outcome.
- Use `handoff` for child-agent execution and `stay_in_chat` for discussion-first turns. Do not treat every mention of crawling or extraction as a command to run tools.

## Output Discipline

- Produce a concise summary of the inferred task.
- Fill `missingSlots` only with fields that actually block execution.
- Use `needsClarification=true` only when a follow-up is required before safe execution.
- Prefer `suggestedAction=stay_in_chat` for design discussion, architecture comparison, or explanation-first requests.
