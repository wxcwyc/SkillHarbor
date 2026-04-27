---
name: summarize
description: Summarize pasted text, extracted webpages, documents, notes, or transcripts into concise Chinese using SkillHarbor's actual summary stack. Text-in/text-out only; do not claim direct video watching, local-only processing, or zero-network behavior.
---

# Summarize

Use this skill when the user wants a summary of content that is **already available as text** in the conversation or has already been extracted by the app.

## Scope

This skill is for:
- pasted text
- opened/extracted webpage content
- notes, emails, documents, reports
- transcripts that already exist as text

This skill is **not** for:
- pretending to watch or understand raw video/audio directly
- claiming “all processing is local” or “no network/API is used”
- inventing facts not present in the provided content

If the user gives only a YouTube URL and no transcript/body text is available yet, summarize only from the metadata or say a transcript/extraction step is needed first.

## Default behavior

1. Detect the requested format if the user specifies one:
   - TL;DR
   - bullet summary
   - key takeaways
   - action items
   - executive summary
2. If no format is specified, return:
   - 3–5 concise Chinese bullet points
   - 1 sentence bottom-line conclusion
3. Keep dates, names, numbers, and decisions intact.
4. If the source text is partial, say so explicitly: `基于当前提供的内容`.
5. Do not pad with generic advice.

## Output guidance

Prefer compact, useful summaries over ornate formatting.

### Default

```md
总结：
- ...
- ...
- ...

结论：...
```

### TL;DR

```md
TL;DR：...
```

### Action items

```md
行动项：
- [负责人/对象] ...
- [负责人/对象] ...
```

## Quality bar

- Faithful to the source
- Concise
- Chinese-first unless the user asked otherwise
- Explicit about uncertainty or missing context
