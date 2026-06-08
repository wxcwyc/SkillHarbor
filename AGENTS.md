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

# [SkillHarbor] recent context, 2026-06-08 11:43am GMT+8

Legend: 🎯session 🔴bugfix 🟣feature 🔄refactor ✅change 🔵discovery ⚖️decision
Format: ID TIME TYPE TITLE
Fetch details: get_observations([IDs]) | Search: mem-search skill

Stats: 50 obs (17,246t read) | 938,406t work | 98% savings

### Jun 5, 2026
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
### Jun 8, 2026
669 11:04a 🔵 SkillHarbor local video route returns 404 after successful upload
672 11:05a 🔵 SkillHarbor VideoOps general video pipeline plan scoped and ready to implement
673 " 🟣 SkillHarbor src/video/types.ts — Task 1 of VideoOps pipeline implemented and green
675 11:08a 🔵 SkillHarbor video domain types — spec compliance review requested for Task 1
676 11:10a 🔵 SkillHarbor src/video/types.ts — full implementation confirmed, spec compliance verified
677 " 🔵 SkillHarbor video domain types — code quality review initiated
679 11:12a 🔵 SkillHarbor src/video/types.ts — full type inventory confirmed
680 " 🔵 SkillHarbor test/video/types.test.ts — structural shape and coverage gaps confirmed
681 11:13a 🟣 SkillHarbor Platform URL Classifier — Task 2 scoped
683 " 🟣 SkillHarbor platform-classifier.ts — classifyVideoUrl implemented and all 3 tests green
684 11:16a 🔵 SkillHarbor platform-classifier spec compliance review — Task 2
686 " 🔵 platform-classifier.ts — spec compliance review APPROVED
687 11:18a 🟣 SkillHarbor — In-Memory Video Asset Store implemented (Task 3)
689 11:19a 🟣 SkillHarbor asset-store.ts — Task 3 implemented and all tests green
690 11:21a 🔵 SkillHarbor Task 3 asset-store code review scope defined
692 11:22a 🔵 SkillHarbor asset-store.ts full implementation structure confirmed
693 11:24a 🔵 SkillHarbor Task 3 code review — mutable reference fix verification
694 " 🔴 SkillHarbor asset-store mutable reference fix confirmed APPROVED
696 11:32a 🔵 Chrome DevTools remote debugging connection confirmed at localhost:9222
697 " 🔵 SkillHarbor video domain — Task 4 URL Ingest Service plan confirmed
699 " 🟣 SkillHarbor Task 4 — ingest.test.ts created, TDD red phase confirmed
701 11:33a 🟣 SkillHarbor Task 4 — src/video/ingest.ts implemented
703 11:35a 🟣 SkillHarbor Task 4 — ingestVideoUrl green, all 3 tests passing
705 11:36a 🔵 SkillHarbor VideoOps general video pipeline implementation plan confirmed
706 " 🔵 SkillHarbor src/video/* domain — all 4 modules confirmed implemented and committed
709 " 🟣 SkillHarbor Task 5 — /api/video/ingest route implemented via TDD
710 11:39a 🟣 SkillHarbor /api/video/ingest route — TDD green phase confirmed, 2/2 tests passing

Access 938k tokens of past work via get_observations([IDs]) or mem-search skill.
</claude-mem-context>