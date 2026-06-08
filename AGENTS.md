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

# [SkillHarbor] recent context, 2026-06-08 10:35am GMT+8

Legend: 🎯session 🔴bugfix 🟣feature 🔄refactor ✅change 🔵discovery ⚖️decision
Format: ID TIME TYPE TITLE
Fetch details: get_observations([IDs]) | Search: mem-search skill

Stats: 50 obs (16,482t read) | 892,768t work | 98% savings

### Apr 22, 2026
156 9:02p 🔵 SkillHarbor youtube-summary-cli.ts full implementation confirmed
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
177 7:46p 🔵 SkillHarbor package.json confirmed — @steipete/summarize is the CLI dependency Task 3 works around
178 " 🔵 SkillHarbor .gitignore is severely under-specified — six untracked paths need ignore entries before initial commit
181 7:47p 🔵 git index is on a read-only filesystem — git add/commit/worktree all blocked in SkillHarbor
184 7:50p 🔵 skills/system/superpowers is an embedded git repo — added to SkillHarbor index without submodule registration
186 7:53p 🔴 git restore --staged fails on commitless repo — "could not resolve HEAD" blocks unstaging superpowers
188 " 🔵 git rm --cached of embedded gitlink requires -f force flag — safety check treats gitlink as "different from HEAD"
191 " ✅ SkillHarbor initial commit index prepared — superpowers gitlink removed, ~230 files staged cleanly
193 7:56p ✅ SkillHarbor bootstrap commit created — ac7dbf1 is first HEAD on master, worktree creation now unblocked
194 8:04p ⚖️ SkillHarbor executing-plans preflight blocked — worktree location decision required
196 " ✅ SkillHarbor git worktree created at .worktrees/youtube-analysis-t1-3
197 " 🔵 pnpm install in worktree requires escalated sandbox permissions — EROFS without them
198 8:07p 🔵 SkillHarbor baseline test run: 9 pre-existing failures across 3 files before plan work begins
### Jun 5, 2026
612 4:48p 🔵 MongoDB authentication error in getCachedItemDetail
613 5:20p ✅ SkillHarbor graphify knowledge graph rebuilt — 4721 nodes, 6926 edges, 307 communities
614 5:24p 🔵 SkillHarbor pnpm test — command/setup failure
615 " 🔵 SkillHarbor — pnpm not in PATH, corepack available as workaround
617 5:26p 🔵 SkillHarbor vitest run — 9 failures across 3 test files: timeouts, MongoDB EPERM, and codex session assertion
619 5:42p 🔵 noiz-clip 视频切片迁移方案文档已存在于 SkillHarbor
622 5:43p 🔵 noiz-clip 视频切片迁移方案全文确认 — 6阶段迁移计划
623 " 🔵 SkillHarbor youtube 模块文件清单确认 — highlights 管线已有完整骨架
624 " ✅ 迁移执行计划建立 — Phase 0/1 五步任务拆解
626 5:45p 🔵 SkillHarbor signal 接口已具备 available:false 降级模式 — 适配器注入模式确认
627 " 🟣 src/youtube/highlights/signals/ffmpeg.ts 新建 — Phase 1 ffmpeg 适配器实现完成
628 " 🟣 audio.ts 更新 — ENOENT 错误捕获，ffmpeg 不可用时返回 available:false
629 " 🟣 ffmpeg-signal-adapters.test.ts 新建 — Phase 1 ffmpeg 适配器的 TDD 测试套件
631 5:48p 🟣 scene-change.ts 更新 — ENOENT 错误捕获，ffmpeg 不可用时返回 available:false
632 " ✅ SkillHarbor Phase 1A 验证通过 — 17 个测试全绿，TypeScript 编译无报错
633 " 🔵 SkillHarbor Phase 0 基线确认 — 9 个预存失败测试，与迁移无关
634 5:51p ⚖️ Phase 1B 开始 — 将 ffmpeg 适配器接入本地视频分析流程
647 6:09p 🔵 SkillHarbor YouTube highlights composition pipeline — full type system and store architecture confirmed
648 6:10p 🟣 compose-builder TDD — test written for buildCompositionPlanFromTimeline
651 " 🟣 SkillHarbor compose-builder.ts implemented — buildCompositionPlanFromTimeline green
654 6:11p 🔴 compose route — 2 new tests fail: route doesn't handle videoId-only "build from timeline" POST path
658 6:13p 🟣 SkillHarbor render-ffmpeg.ts — buildFfmpegRenderPlan implemented for clip-and-concat pipeline
659 " 🟣 SkillHarbor story-units.ts — narrative role inference for drama timeline items
660 " 🔴 compose route shouldBuildFromTimeline guard — refined to avoid triggering on partial explicit plans
661 6:16p 🔵 SkillHarbor full test suite — 149/152 files pass; 3 pre-existing failures confirmed unrelated to new work
664 6:21p 🔵 SkillHarbor .env.local — no LLM API key configured; SKILLHARBOR_LLM_API_KEY env var is the expected injection point
666 " 🔵 SkillHarbor LLM provider.ts — three request formats: ChatCompletions, Responses API, and Codex SSE stream

Access 893k tokens of past work via get_observations([IDs]) or mem-search skill.
</claude-mem-context>