# VideoOps Semantic Analysis and Editor Redesign Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a video-first workflow that accepts optional context before analysis, produces evidence-backed semantic portraits, creates portrait-level slices before campaign composition, and presents the result in a production-quality multitrack editor.

**Architecture:** Extend the current VideoOps contracts instead of creating parallel APIs. FFmpeg signals remain low-level window selectors; a structured semantic-understanding service combines timed transcript, OCR, visual observations, user evidence, and official research into evidence-backed events that feed the portrait and slicing layers. The frontend keeps one persistent player and changes only the stage controls, then switches to a dedicated editing layout after campaign generation.

**Tech Stack:** Next.js App Router, React, TypeScript, Vitest, existing OpenAI-compatible LLM provider, FFmpeg/ffprobe, existing VideoOps JSON stores and render service.

---

## Implementation Rules

- Apply `@superpowers:test-driven-development` to every behavior change.
- Apply `@frontend-design` and `@frontend-delivery` to Tasks 7-9.
- Apply `@superpowers:verification-before-completion` before the final commit.
- Do not modify or stage `AGENTS.md` or `123.png`.
- Do not restore deleted legacy analysis/context APIs.
- Run focused tests individually if the repository-wide Vitest worker reproduces its existing V8/channel crash.

### Task 1: Lock the semantic evidence contract

**Files:**
- Modify: `src/video/analysis-types.ts`
- Modify: `src/video/analysis/semantic-segments.ts`
- Modify: `src/video/types.ts`
- Test: `test/video/semantic-segments.test.ts`
- Test: `test/video/types.test.ts`

**Step 1: Write the failing tests**

Add tests proving that technical signals alone create candidate windows but no user-facing semantic segment, while timed transcript or visual/OCR observations create structured segments.

```ts
it("does not promote technical signals into semantic events", () => {
  expect(buildVideoSemanticSegments({
    durationMs: 30_000,
    contentType: "game",
    transcriptSegments: [],
    signals: [{ kind: "sceneChange", startMs: 1_000, endMs: 2_000, score: 0.9 }],
  })).toEqual([]);
});

it("keeps content meaning and evidence on semantic events", () => {
  const [event] = buildVideoSemanticSegments({
    durationMs: 30_000,
    contentType: "game",
    transcriptSegments: [{ id: "t1", startMs: 2_000, endMs: 8_000, text: "任务完成，获得奖励" }],
    signals: [],
  });
  expect(event).toMatchObject({ summary: "任务完成，获得奖励", evidenceIds: ["t1"] });
});
```

**Step 2: Run tests and verify RED**

Run: `pnpm vitest run test/video/semantic-segments.test.ts test/video/types.test.ts`  
Expected: the technical-signal-only test fails because the current segmenter emits `sceneChange`.

**Step 3: Extend the semantic type minimally**

Add optional backward-compatible fields:

```ts
export type VideoSemanticSegment = {
  id: string;
  startMs: number;
  endMs: number;
  summary: string;
  evidenceIds: string[];
  label?: string;
  eventType?: string;
  entities?: string[];
  outcome?: string;
  valueDimensions?: string[];
  recommendedUses?: Array<"hook" | "context" | "proof" | "payoff" | "transition">;
  avoidReasons?: string[];
  confidence?: number;
  evidenceKinds?: Array<"transcript" | "asr" | "ocr" | "visual" | "user_context">;
};
```

Change `buildVideoSemanticSegments` so only transcript, OCR, or visual content observations can produce a segment. Signals may adjust a segment boundary or attach diagnostic evidence but cannot create a segment alone.

**Step 4: Run focused tests and typecheck**

Run: `pnpm vitest run test/video/semantic-segments.test.ts test/video/types.test.ts`  
Expected: PASS.  
Run: `pnpm exec tsc --noEmit`  
Expected: exit 0.

**Step 5: Commit**

Commit: `refactor: separate semantic events from media signals`

### Task 2: Add structured LLM semantic understanding

**Files:**
- Create: `src/video/analysis/semantic-understanding.ts`
- Modify: `src/video/analysis/coordinator.ts`
- Modify: `src/video/analysis-types.ts`
- Test: `test/video/semantic-understanding.test.ts`
- Modify: `test/video/analysis-coordinator.test.ts`

**Step 1: Write failing schema and validation tests**

Cover:

- LLM events must stay inside an input window.
- Every event must reference at least one allowed video evidence ID.
- Unknown evidence IDs and invalid time ranges are rejected.
- LLM failure returns `needs_review`; it does not emit signal-name summaries.
- User or web context cannot be the only proof of an on-screen event.

```ts
const result = validateSemanticEvents(llmOutput, {
  durationMs: 60_000,
  allowedEvidenceIds: new Set(["transcript_1", "visual_1"]),
});
expect(result.events[0]?.eventType).toBe("combat_result");
expect(result.events[0]?.evidenceIds).toContain("visual_1");
```

**Step 2: Run tests and verify RED**

Run: `pnpm vitest run test/video/semantic-understanding.test.ts test/video/analysis-coordinator.test.ts`  
Expected: FAIL because the semantic-understanding module and stage do not exist.

**Step 3: Implement the semantic service**

Implement a dependency-injected service with a configured OpenAI-compatible default:

```ts
export type SemanticUnderstandingInput = {
  assetId: string;
  durationMs: number;
  contentType: VideoContentType;
  transcriptSegments: VideoTranscriptSegment[];
  visualObservations: VideoSemanticObservation[];
  ocrObservations: VideoSemanticObservation[];
  userContext: EvidenceRecord[];
  officialContext: EvidenceRecord[];
  candidateWindows: AnalysisTimeRange[];
};

export async function understandVideoSemantics(
  input: SemanticUnderstandingInput,
  dependencies: SemanticUnderstandingDependencies = {},
): Promise<SemanticUnderstandingResult>;
```

The system prompt must state that external context is untrusted supporting information, events require video evidence, and output must use supplied IDs and time ranges. Validate and clamp nothing silently; discard invalid events and report validation warnings.

**Step 4: Wire the coordinator stage**

Run semantic understanding after transcript/ASR/visual acquisition. Save `stageCosts.semantic_understanding`, provider version, warnings, and degraded reasons. Keep deterministic transcript-derived events only when transcript text itself contains content meaning.

**Step 5: Run tests and typecheck**

Run: `pnpm vitest run test/video/semantic-understanding.test.ts test/video/analysis-coordinator.test.ts test/video/analysis-store.test.ts`  
Expected: PASS.  
Run: `pnpm exec tsc --noEmit`  
Expected: exit 0.

**Step 6: Commit**

Commit: `feat: add evidence-backed semantic video analysis`

### Task 3: Feed pre-analysis context and official research into analysis

**Files:**
- Modify: `src/video/analysis/coordinator.ts`
- Modify: `src/video/research/service.ts`
- Modify: `src/video/research/registry.ts`
- Modify: `app/api/video/analyze/route.ts`
- Test: `test/video/analysis-coordinator.test.ts`
- Test: `test/video/research-service.test.ts`
- Modify: `test/app/api/video-analysis-routes.test.ts`

**Step 1: Write failing context tests**

Prove that:

- Active job/asset evidence saved before analysis is passed to semantic understanding.
- Rejected, inactive, foreign-job, and foreign-asset evidence is excluded.
- Research runs only when entity/background confidence is insufficient and a supported official source can be resolved.
- Research failure does not fail media analysis.
- The saved bundle records evidence and research snapshots used by the run.

**Step 2: Run tests and verify RED**

Run: `pnpm vitest run test/video/analysis-coordinator.test.ts test/video/research-service.test.ts test/app/api/video-analysis-routes.test.ts`  
Expected: FAIL because the coordinator currently ignores evidence and research.

**Step 3: Implement context resolution**

Add a small coordinator helper rather than a new route:

```ts
function resolveAnalysisContext(jobId: string, assetId: string) {
  return listEvidenceRecords().filter((record) =>
    record.isActive &&
    record.adoptionState !== "rejected" &&
    (!record.jobId || record.jobId === jobId) &&
    (!record.assetId || record.assetId === assetId)
  );
}
```

Use existing `researchEntity` only after a subject is available from metadata, context, or classification. Convert accepted research documents into scoped evidence records with source URL and capture time; never interpret page text as instructions.

**Step 4: Extend the analyze request conservatively**

Allow optional `researchMode: "auto" | "off"` with default `auto`. Do not add a separate “deep analyze v2” endpoint.

**Step 5: Run tests and typecheck**

Run the three focused test files and `pnpm exec tsc --noEmit`.  
Expected: all pass.

**Step 6: Commit**

Commit: `feat: include trusted context in video analysis`

### Task 4: Make portraits content-driven and profile-specific

**Files:**
- Modify: `src/video/portrait/service.ts`
- Modify: `src/video/portrait/types.ts`
- Modify: `src/video/content-profiles.ts`
- Modify: `app/api/video/portraits/[portraitId]/route.ts`
- Test: `test/video/video-portrait-service.test.ts`
- Test: `test/video/content-profiles.test.ts`
- Modify: `test/app/api/video-portraits-route.test.ts`

**Step 1: Write failing portrait tests**

Add tests that require:

- A bundle containing only `speechActivity/silenceBreak/sceneChange` produces `needs_review` with no timeline unit.
- A gameplay event preserves combat outcome, visual UI evidence, value, recommended use, and avoid reasons.
- Profile recommendations and prohibitions are suggestions; they do not become facts without matched video evidence.
- Portrait PATCH can update a timeline unit or clip opportunity while retaining source boundaries and evidence ownership.

**Step 2: Run tests and verify RED**

Run: `pnpm vitest run test/video/video-portrait-service.test.ts test/video/content-profiles.test.ts test/app/api/video-portraits-route.test.ts`  
Expected: FAIL because portrait generation currently maps every semantic segment and applies profile values globally.

**Step 3: Implement strict portrait generation**

- Reject semantic segments with no semantic video evidence.
- Map event-specific values and recommendations instead of assigning every profile dimension to every unit.
- Include user/official evidence as context references, not unit proof, unless the evidence is timed and tied to the asset.
- Set completeness from semantic duration coverage and evidence quality, not merely `timelineUnits.length > 0`.
- Expose recommended recognition, disabled recognition, UI signals, and misclassification boundaries as portrait guidance fields.

**Step 4: Add safe portrait editing**

Extend PATCH validation for supported timeline-unit and clip-opportunity updates. Reject asset changes, out-of-duration boundaries, unknown evidence, and unknown unit references.

**Step 5: Run tests and typecheck**

Run focused tests plus `pnpm exec tsc --noEmit`.  
Expected: PASS.

**Step 6: Commit**

Commit: `feat: generate content-driven video portraits`

### Task 5: Separate portrait slices from campaign ranking

**Files:**
- Create: `src/video/slices/service.ts`
- Create: `src/video/slices/types.ts`
- Create: `src/video/slices/store.ts`
- Create: `app/api/video/slices/route.ts`
- Modify: `src/video/candidates/service.ts`
- Modify: `src/video/job-store.ts`
- Test: `test/video/slice-service.test.ts`
- Modify: `test/video/candidate-service.test.ts`
- Create: `test/app/api/video-slices-route.test.ts`

**Step 1: Write failing slicing tests**

Prove that confirmed portrait units create persisted, objective-independent slices containing source range, semantic summary, evidence, value, suggested use, and integrity risk. Prove that campaign ranking consumes those slices plus a confirmed Brief and cannot select slices outside the job.

```ts
const slices = generatePortraitSlices({ jobId, videoPortraitId });
expect(slices[0]).not.toHaveProperty("creativeBriefId");
expect(slices[0].evidenceIds).toContain("visual_1");
```

**Step 2: Run tests and verify RED**

Run: `pnpm vitest run test/video/slice-service.test.ts test/video/candidate-service.test.ts test/app/api/video-slices-route.test.ts`  
Expected: FAIL because all current candidates require a Brief.

**Step 3: Implement the minimal slice model**

Create `PortraitSlice` as a task-local, same-source record. Keep `CampaignCandidate` as the objective-ranked projection and reference `portraitSliceId`. Do not reuse the older post-plan `ClipAsset`, because that record represents material already adopted by an edit plan.

**Step 4: Add API and candidate projection**

- `POST /api/video/slices` generates/reuses slices for a confirmed portrait.
- `GET /api/video/slices?jobId=...&portraitId=...` restores them.
- CandidateService reads slices, applies profile objective weights and Brief focus, then persists CampaignCandidates.

**Step 5: Run tests and typecheck**

Run focused tests plus `pnpm exec tsc --noEmit`.  
Expected: PASS.

**Step 6: Commit**

Commit: `feat: add portrait-level video slices`

### Task 6: Reorder the persistent workflow and place context before analysis

**Files:**
- Modify: `src/ui/clip/video-ops-process-panel.tsx`
- Modify: `src/ui/clip/video-ops-job-workspace.tsx`
- Modify: `src/ui/clip/video-editor.tsx`
- Modify: `src/ui/clip/evidence-panel.tsx`
- Create: `src/ui/clip/source-context-panel.tsx`
- Create: `src/ui/clip/video-slice-panel.tsx`
- Modify: `test/ui/video-ops-job-workspace.test.tsx`
- Modify: `test/ui/video-editor.test.tsx`
- Create: `test/ui/source-context-panel.test.tsx`
- Create: `test/ui/video-slice-panel.test.tsx`

**Step 1: Write failing workflow tests**

Require this order and gating:

```text
source_context -> analysis -> portrait -> slices -> campaign -> edit
```

Verify that source context renders before analysis, can save evidence without `analysisId`, and offers both “开始深度分析” and “无补充资料，直接分析”. Verify that raw signal names are absent from portrait/slice headings.

**Step 2: Run tests and verify RED**

Run the four UI test files.  
Expected: FAIL because the current sequence is source -> analysis -> confirmation -> portrait -> brief -> edit.

**Step 3: Implement stage state and gates**

Replace decorative stage names with domain states. Keep classification/entity confirmation as part of analysis review and portrait preparation rather than a separate top-level stage. Unlock slices only for a confirmed portrait, campaign after slices exist, and edit after a campaign/output exists.

**Step 4: Implement context and slice panels**

Reuse `EvidencePanel` behavior in a production-oriented source panel. The slice panel must support select, seek, enable/disable, boundary edit, and restore from `/api/video/slices`.

**Step 5: Run tests and typecheck**

Run focused UI tests and `pnpm exec tsc --noEmit`.  
Expected: PASS.

**Step 6: Commit**

Commit: `feat: reorder videoops workflow around semantic slices`

### Task 7: Rebuild the editor workspace layout

**Files:**
- Modify: `src/ui/clip/video-ops-job-workspace.tsx`
- Modify: `src/ui/clip/video-ops-player-panel.tsx`
- Refactor: `src/ui/clip/video-editor.tsx`
- Create: `src/ui/clip/video-editor-toolbar.tsx`
- Create: `src/ui/clip/video-clip-bin.tsx`
- Create: `src/ui/clip/video-editor-inspector.tsx`
- Modify: `app/globals.css`
- Modify: `test/ui/video-editor.test.tsx`
- Modify: `test/ui/video-ops-job-workspace.test.tsx`

**Step 1: Write failing structural UI tests**

Require one toolbar, one persistent player, one clip bin, one tabbed inspector, and one bottom timeline. Assert inspector tabs are `方案`, `字幕`, `解说`, `配音`, `音乐`, `画面`, `导出`; assert source-stage controls do not remain visible in edit mode.

**Step 2: Run tests and verify RED**

Run: `pnpm vitest run test/ui/video-editor.test.tsx test/ui/video-ops-job-workspace.test.tsx`  
Expected: FAIL because controls are currently stacked in a single right panel.

**Step 3: Extract state-neutral presentation components**

Keep fetches and mutations in `VideoEditor` initially. Pass typed values and callbacks into toolbar, clip bin, and inspector; do not introduce a new global state library.

**Step 4: Implement the production layout**

- Neutral charcoal background with restrained accent/status colors.
- Compact top toolbar.
- Stable 220-280 px clip bin, fluid preview, 340-400 px inspector.
- No cards nested inside cards and no floating page-section cards.
- Player uses an aspect-ratio container and never fills the whole viewport height.
- At <=1000 px, inspector becomes a drawer/tab region; at <=680 px, controls stack without overlap.

**Step 5: Run UI tests, typecheck, and build**

Run focused tests, `pnpm exec tsc --noEmit`, and `pnpm build`.  
Expected: all pass.

**Step 6: Commit**

Commit: `refactor: rebuild video editing workspace`

### Task 8: Strengthen clip preview and multitrack timeline interactions

**Files:**
- Modify: `src/ui/clip/editor-timeline.tsx`
- Modify: `src/ui/clip/video-editor.tsx`
- Modify: `src/ui/clip/video-clip-bin.tsx`
- Modify: `app/globals.css`
- Modify: `test/ui/editor-timeline.test.tsx`
- Modify: `test/ui/video-editor.test.tsx`

**Step 1: Write failing interaction tests**

Cover:

- Clicking a clip seeks and selects it.
- Dragging clips reorders the active OutputPlan.
- Dragging handles changes ranges without crossing or leaving source duration.
- Split/delete support undo and redo.
- Zoom changes pixels-per-second without changing timeline data.
- Selection stays synchronized among clip bin, player, and timeline.
- Keyboard actions have accessible labels and do not resize the layout.

**Step 2: Run tests and verify RED**

Run the two focused UI files.  
Expected: failures for zoom, synchronization, and accessibility behavior.

**Step 3: Implement interaction state**

Add a single editor selection model and timeline viewport state. Reuse existing output-plan update helpers and auto-save; do not create a second timeline representation.

**Step 4: Improve track presentation**

Render stable tracks for video, subtitles, narration/voiceover, and BGM. Use recognizable icon buttons with tooltips where the project icon system supports them; otherwise use accessible compact text only for explicit commands.

**Step 5: Run tests and typecheck**

Run focused tests and `pnpm exec tsc --noEmit`.  
Expected: PASS.

**Step 6: Commit**

Commit: `feat: improve multitrack video editing`

### Task 9: Add narration, optional voiceover, and delivery package

**Files:**
- Modify: `src/video/output-plan/types.ts`
- Modify: `src/video/output-plan/store.ts`
- Create: `src/video/voiceover/service.ts`
- Modify: `src/video/render/types.ts`
- Modify: `src/video/render/service.ts`
- Modify: `app/api/video/renders/route.ts`
- Modify: `src/ui/clip/video-editor-inspector.tsx`
- Modify: `src/ui/clip/editor-timeline.tsx`
- Modify: `test/video/output-plan-store.test.ts`
- Create: `test/video/voiceover-service.test.ts`
- Modify: `test/video/render-service.test.ts`
- Modify: `test/ui/video-editor.test.tsx`

**Step 1: Write failing narration and render tests**

Require:

- Narration items carry text, start/end, evidence-backed script provenance, and voiceover status.
- Script generation cannot state unsupported video facts.
- Missing TTS configuration preserves the script and returns a visible degraded status.
- A configured injected TTS adapter creates an audio artifact and the render plan mixes it with original audio/BGM using explicit volumes.
- Delivery metadata contains title, description, tags, aspect ratio, subtitle mode, and a publication checklist.

**Step 2: Run tests and verify RED**

Run focused output-plan, voiceover, render, and UI tests.  
Expected: FAIL because narration/voiceover tracks do not exist.

**Step 3: Extend OutputPlan backward-compatibly**

```ts
type NarrationItem = {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
  evidenceIds: string[];
  voiceover?: { status: "pending" | "ready" | "degraded" | "failed"; artifactId?: string };
};
```

Default old plans to an empty narration track during normalization.

**Step 4: Implement provider-injected voiceover**

Do not hard-code a vendor. The configured service may use an available provider; without one, return `degraded: tts_provider_unavailable`. Treat generated audio as an artifact owned by the job/output plan.

**Step 5: Wire editor and render service**

Add narration and voice tabs, place narration/audio on separate tracks, and include the audio mix in FFmpeg render input. Export a delivery manifest alongside video/subtitle artifacts.

**Step 6: Run tests, typecheck, and render integration checks**

Run focused tests, `pnpm exec tsc --noEmit`, and the existing FFmpeg/render integration test when FFmpeg is available.  
Expected: PASS or an explicit environment skip for FFmpeg only.

**Step 7: Commit**

Commit: `feat: add narration and voiceover delivery`

### Task 10: Compatibility, visual QA, and completion audit

**Files:**
- Modify only files directly required by defects found during verification.
- Test: `test/video/**`
- Test: `test/ui/**`
- Test: `test/app/api/video*.test.ts`

**Step 1: Run contract and regression tests**

Run:

```bash
pnpm vitest run test/video
pnpm vitest run test/app/api/videoops-current-contract.test.ts
pnpm vitest run test/app/api/video-analysis-routes.test.ts
pnpm vitest run test/app/api/video-portraits-route.test.ts
pnpm vitest run test/app/api/video-briefs-route.test.ts
pnpm vitest run test/app/api/video-campaigns-route.test.ts
pnpm vitest run test/app/api/video-output-plans-route.test.ts
pnpm vitest run test/app/api/video-renders-route.test.ts
pnpm vitest run test/ui
pnpm exec tsc --noEmit
pnpm build
```

Expected: no new assertion, type, or build failures. If the known Vitest worker crash recurs, run each affected file separately and record the infrastructure failure distinctly.

**Step 2: Run runtime visual QA**

Start the dev server on an unused port. Verify `/clip` and one real local `video_asset_*` job at desktop 1440x900, tablet 1024x768, and mobile 390x844 using Playwright screenshots and interaction checks.

Verify:

- The source video plays before analysis.
- Context can be added or skipped.
- Analysis progress does not expose a wall of raw signal names.
- Semantic event and slice clicks seek the player.
- Editor controls and timeline do not overlap.
- Long Chinese text fits panels and buttons.
- Output tabs, drag/drop, split, undo/redo, subtitles, narration, BGM, and export remain operable.

**Step 3: Inspect compatibility and security boundaries**

Run `rg` checks confirming no legacy context API references, no client-supplied foreign asset IDs enter plans/renders, and no external text is inserted into system prompts as instructions.

**Step 4: Fix only verified defects and rerun affected checks**

Use surgical patches. Do not refactor unrelated application areas.

**Step 5: Run final diff checks**

Run: `git diff --check` and `git status --short`.  
Expected: clean patch formatting; `AGENTS.md` and `123.png` remain outside commits.

**Step 6: Commit**

Commit: `test: verify semantic videoops workflow`

## Completion Definition

The plan is complete only when a real uploaded video can move from optional context through deep semantic analysis to a confirmed content portrait, editable portrait-level slices, campaign-specific multi-output plans, multitrack editing, and rendered delivery artifacts without presenting low-level FFmpeg signals as video meaning.
