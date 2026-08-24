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

# [SkillHarbor] recent context, 2026-08-11 10:34am GMT+8

Legend: 🎯session 🔴bugfix 🟣feature 🔄refactor ✅change 🔵discovery ⚖️decision
Format: ID TIME TYPE TITLE
Fetch details: get_observations([IDs]) | Search: mem-search skill

Stats: 50 obs (26,426t read) | 4,988,781t work | 99% savings

### Jul 23, 2026
1202 11:05a 🔵 SkillHarbor VideoPortrait — Complete Type Schema and All Field Contracts Mapped
1203 " 🔵 SkillHarbor VideoPortrait — Full Generation Pipeline from Analysis to Store
1204 " 🔵 SkillHarbor VideoPortrait — Evidence Taxonomy and Trust Level Architecture
1208 11:06a 🔵 VideoPortrait LLM Integration — No Runtime JSON Schema Validation
1209 " 🔵 EvidenceRecord Trust Level System — Already Stratified, Flattened at Portrait Layer
1210 " 🔵 Event Merge Architecture — Upstream Merge for LocalEventObservations, No Merge at Portrait Layer
1211 " 🔵 Chinese Output Gap — Profile structureHints/timelineUnitRoles Are English Strings
1212 " 🔵 VideoPortrait Staleness Detection — Dependency Snapshot Comparison at Read Time
1213 " 🔵 Portrait Slice Generation — Driven Entirely by clipOpportunities, Falls Back to Per-Unit Slices
1214 " 🔵 Subagent Synthesis — VideoPortrait Analysis Complete with Confirmed Minimum Change Inventory
1216 11:29a 🔵 SkillHarbor VideoPortrait — Read-Only Code Review Scope Confirmed (Six Dimensions)
1217 11:31a 🔵 SkillHarbor VideoPortrait — Code Review Scope Defined (S121 Continuation)
1218 11:34a 🔵 SkillHarbor VideoPortrait Diff — Full Architecture and Risk-Area Findings Confirmed
1219 " 🔵 SkillHarbor VideoPortrait Git Diff — 18 Files, 702 Insertions, Single Intelligence Feature Layer
1220 " 🔵 portrait/service.ts — mergeCompatibleUnits() and deterministicUseScores() Logic Analysis
1221 " 🔵 LLM Boundary Enforcement — Times and Evidence Cannot Be Modified; Chinese Enforced; Prompt Coverage Gaps
1222 " 🔵 portrait/store.ts — Backward-Compatible Normalization for New Intelligence Fields
1223 " 🔵 UI panel (video-portrait-panel.tsx) — New Intelligence Fields Rendered; useScores Required in Type Contract
1224 " 🔴 Test Failure — isClipOpportunity Threshold and Score Missing Context Dimension
1225 " 🔵 clipOpportunities Downstream Impact — slices/service.ts and candidates/service.ts Contract Unchanged
1226 " 🔵 Test Coverage Assessment — E2E Test Updated; mergeCompatibleUnits Multi-Bundle Case Not Tested
1227 11:36a 🔵 SkillHarbor VideoPortrait — git diff code review scope defined (S121 continuation)
1228 11:37a 🔵 SkillHarbor VideoPortrait — Adversarial Code Review Scope Confirmed (S122)
1229 11:40a 🔵 SkillHarbor VideoPortrait Diff Scope — 18 Files, 699 Insertions
1230 " 🔵 SegmentIntelligence Data Flow — Local → Merge → Semantic → Portrait
1231 " 🔵 Clip Opportunity Gating via isClipOpportunity() — Score Threshold Filtering Before CreativeBrief
1232 " 🔵 mergeCompatibleUnits() Merge Rules and Identity Conditions
1233 11:41a 🔵 SkillHarbor VideoPortrait — Read-Only Code Review Initiated for Single-Video Analysis and Portrait Enhancement Changes
1243 11:45a 🔵 SkillHarbor VideoPortrait — Code Review: 19-File Diff Architecture Map
1244 " 🔵 LLM Time/Evidence Boundary — CLEAR: All Three LLM Stages Enforce Hard Provenance Guards
1245 " 🔵 Portrait Time Unit Merge — Provenance Preserved: Merge Requires Same EventType + Overlapping Timestamps + Shared Evidence or Description
1246 " 🔵 New Field Backward Compatibility — Handled: normalizeTimelineUnits() Provides Safe Defaults for Legacy Persisted Portraits
1247 " 🔴 clipOpportunities isClipOpportunity Filter Breaks Existing Route Test — Confirmed Failing Test
1248 " 🔵 Chinese Output and UI Null Safety — CLEAR: All New Fields are Chinese-Guarded and Array-Defaulted
1249 " 🔵 Test Gap Analysis — Route Test Broken; Three Other Coverage Gaps Identified
### Jul 24, 2026
1395 3:08p 🔵 SkillHarbor "画像确认 → 内容切片" Data Flow — Read-Only Audit Scope Confirmed
1401 3:11p 🔵 SkillHarbor "画像确认 → 内容切片" — Q1: Why Unchecked Portrait Units Still Appear on Slice Page
1402 " 🔵 SkillHarbor "画像确认 → 内容切片" — Q2: Why Timeline May Not Show All Enabled Slices
1403 " 🔵 SkillHarbor "画像确认 → 内容切片" — Q3: User Operations Available in Slice Stage
1404 " 🔵 SkillHarbor Portrait Timeline Unit Generation — No Consolidation Merging, Each Semantic Segment Becomes Independent Unit
1405 3:12p 🔵 SkillHarbor — Read-Only Audit: Profile-to-Slice Generation Data Chain
1409 3:18p ⚖️ SkillHarbor Task 1 — video-slice-panel.tsx TDD Scope and Ownership Boundary
1410 3:19p 🔵 SkillHarbor Task 2 — Read-Only Spec Compliance Review Scope Confirmed
1411 3:20p 🟣 VideoSlicePanel Task 1 — TDD RED→GREEN Complete, All 7 Tests Pass
1412 3:22p 🔵 SkillHarbor Task 2 — SourceSliceTimeline Spec Compliance Review: PASS with Architecture Gap
1418 3:24p 🔵 SkillHarbor Task 1+2 — Read-Only Code Review Scope Confirmed
1421 3:25p 🔵 SkillHarbor Task 3 + Task 4 — Read-Only Spec Compliance Review Scope Confirmed
1422 3:27p 🔵 SkillHarbor Task 1+2 — Full Source Read: VideoSlicePanel and SourceSliceTimeline Architecture
1425 3:31p 🔵 SkillHarbor Task 1+2 — Code Review Scope Confirmed for Video Slice Workbench UI
1426 3:32p 🔵 SkillHarbor — LSP Server Unavailable in Dev Environment (Transport Closed)

Access 4989k tokens of past work via get_observations([IDs]) or mem-search skill.
</claude-mem-context>