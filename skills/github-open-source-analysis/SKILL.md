---
name: github-open-source-analysis
description: Use when evaluating a GitHub repository as a user-facing open source project, especially when README-only summaries are too shallow and you need value, project ideas, quick start, constraints, and evidence grounded in repo files.
---

# GitHub Open Source Analysis

## Overview

Analyze a GitHub repository from the user's decision point of view. Do not stop at repo metadata or a README summary. Collect repository evidence first, then produce a structured conclusion about value, use cases, quick start, and constraints.

## When to Use

- A user wants to know whether an open source project is worth learning or adopting
- A GitHub detail page needs more than stars, description, and README prose
- You need grounded answers like "what can I build with this?" or "who is this for?"
- README-only summaries are producing vague language or generic recommendations

Do not use this for:
- Pure code search
- Simple repository listing
- News or changelog summarization

## Required Evidence

Collect these before asking the model to synthesize:

- Repository metadata
- README
- Root directory listing
- Key entry files when present:
  - `package.json`
  - `pyproject.toml`
  - `Cargo.toml`
  - `go.mod`
  - `requirements.txt`
  - `docker-compose.yml` / `docker-compose.yaml`
  - `Makefile`

If available, also consider:

- `docs/`
- `examples/`
- `demo/`

## Required Output

Return a structured result with:

- `valueProposition`
- `projectIdeas`
- `whyNow`
- `bestFor`
- `quickStart`
- `evidence`

Every section should be traceable to repository evidence. Avoid empty language like "candidate", "relevant capability", or "worth exploring" unless evidence is genuinely weak.

## Rules

- Lead with user outcomes, not implementation details
- Use repository facts to support claims
- Prefer conservative statements over invented capabilities
- Keep quick start actionable and short
- If evidence is thin, say what is known and what remains unclear
