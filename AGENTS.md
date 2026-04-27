# Codex Constraints

## Karpathy-Guidelines (Required)

When handling code writing, refactoring, and code review tasks, Codex must follow these rules:

1. Clarify first
- If requirements are ambiguous or conflicting, ask concise clarifying questions before implementation.
- State key assumptions explicitly.

2. Simplicity first
- Prefer the smallest solution that fully satisfies the request.
- Do not add speculative abstractions, features, or configurability that were not requested.

3. Surgical changes
- Modify only files and lines directly related to the task.
- Do not perform unrelated refactors or formatting-only edits.

4. Verifiable goals
- Define success criteria before implementation.
- Verify with concrete checks (tests/build/typecheck/runtime checks) before claiming completion.

## Review Behavior
- For code review, prioritize: correctness bugs, regressions, security risks, and missing tests.
- Provide file/line references and actionable fixes.


<claude-mem-context>
# Memory Context

# [SkillHarbor] recent context, 2026-04-27 7:45pm GMT+8

Legend: 🎯session 🔴bugfix 🟣feature 🔄refactor ✅change 🔵discovery ⚖️decision
Format: ID TIME TYPE TITLE
Fetch details: get_observations([IDs]) | Search: mem-search skill

Stats: 38 obs (17,048t read) | 733,086t work | 98% savings

### Apr 22, 2026
100 7:46p 🔵 SkillHarbor has no summarize/video-overview-analysis skill — omx explore syntax confirmed
101 " 🔵 SkillHarbor summarize skill is text-based LLM Chinese summary — no video/multimodal analysis
103 7:47p 🔵 SkillHarbor youtube-summary-cli: external `summarize` binary spawned for YouTube video enrichment
106 " 🔵 summarize binary not installed on host — YouTube video enrichment silently disabled at runtime
108 7:52p 🔵 SkillHarbor summarize skill is text-only, no video/multimodal capability
109 7:53p 🔵 SkillHarbor skill loader architecture: recursive SKILL.md discovery with deduplication
112 7:59p 🔵 exec_command write_stdin Ctrl-C fails without tty=true flag
113 8:00p 🔵 steipete/summarize: full-featured video+audio summarization CLI investigated as potential SkillHarbor integration
115 8:01p 🔵 steipete/summarize token preflight and cost estimation architecture confirmed
116 8:11p 🔵 longcut GitHub project investigation — video highlight and translation pipeline
117 " 🔵 longcut repo structure confirmed — Next.js app with translation, transcript, and AI provider layers
118 8:13p 🔵 longcut full architecture confirmed — Next.js 15 + Grok/Gemini + Supadata transcript pipeline
119 " 🔵 longcut highlight generation: map-reduce pipeline with transcript chunking
120 " 🔵 longcut transcript pipeline: Supadata API → timestamp normalization → sentence merging
121 " 🔵 longcut sentence merger: hard limits prevent runaway sentence merging on unpunctuated auto-captions
122 " 🔵 longcut translation system: LLM-based batch translation with indexed parsing and retry
123 " 🔵 longcut client-side translation: TranslationBatcher with language-grouped queue and /api/translate endpoint
124 " 🔵 longcut summary and top-quotes endpoints: structured AI generation with timestamp citation and language output
135 8:14p 🔵 longcut quote hydration: findExactQuotes uses multi-strategy fuzzy matching to map AI-returned quotes back to transcript segments
136 " 🔵 longcut TranscriptViewer: per-segment lazy translation with auto-scroll sync and citation highlight navigation
145 8:20p 🔵 longcut translation wiring: selectedLanguage + onRequestTranslation prop-drilled to all UI components from analyze page
146 " 🔵 longcut analyze page state machine: IDLE → ANALYZING_NEW / LOADING_CACHED with multi-stage loading pipeline
147 8:38p 🔵 SkillHarbor YouTube summarization pipeline — full architecture confirmed
148 8:58p 🔵 SkillHarbor docs/plans directory — full plan history enumerated
149 " 🔵 SkillHarbor tech stack and app route structure confirmed
152 8:59p ⚖️ SkillHarbor YouTube LongCut pipeline design document written
153 9:02p ✅ SkillHarbor YouTube LongCut pipeline implementation plan written — 12 tasks
156 " 🔵 SkillHarbor youtube-summary-cli.ts full implementation confirmed
157 " 🔵 SkillHarbor test directory fully enumerated — 95 test files across 10 subdirectories
### Apr 24, 2026
158 8:59p 🔵 superpowers:executing-plans skill full content confirmed
159 9:00p 🔵 SkillHarbor YouTube Analysis Workspace implementation plan confirmed — 9-task plan ready for execution
160 " 🔵 SkillHarbor git repo has no commits yet — .worktrees not in .gitignore
### Apr 27, 2026
165 7:43p 🔵 SkillHarbor git repo has no commits — executing-plans skill blocked on worktree preflight
167 7:44p 🔵 executing-plans skill confirmed: using-git-worktrees is mandatory, master branch start requires explicit consent
168 7:45p 🔵 SkillHarbor .gitignore does not include .worktrees/ — safety verification step needed before worktree creation
169 " 🔵 git 2.43.0 --orphan worktree syntax confirmed: omit commit-ish, use -b flag
170 " 🔵 YouTube Analysis Workspace plan: 9-task TDD structure with Tasks 1–3 as first batch
174 " 🔵 Orphan worktree starts clean — untracked files from main do not bleed into child worktree

Access 733k tokens of past work via get_observations([IDs]) or mem-search skill.
</claude-mem-context>