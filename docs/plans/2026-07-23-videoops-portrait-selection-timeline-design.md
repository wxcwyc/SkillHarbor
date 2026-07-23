# VideoOps Portrait Selection and Timeline Design

## 1. Goal

Turn the confirmed video portrait into a practical editing handoff:

1. Merge fragmented adjacent observations into meaningful source ranges.
2. Let the user choose which portrait candidates to keep.
3. Persist that choice as same-source `PortraitSlice` records.
4. Move directly to the slicing stage and show the selected ranges on the editor timeline.
5. Keep later subtitles, narration/voiceover, BGM, and output editing on the existing multitrack timeline.

This design extends the 2026-07-21 semantic editor design. It does not create another editor or another slicing API.

## 2. Product Boundary

- `VideoPortrait` remains a factual description of the uploaded video.
- Selection is an editing decision and is persisted on `PortraitSlice.enabled`, not on portrait timeline units.
- `CreativeBrief` still comes after portrait-level slicing.
- The first release remains `same_source`; it does not recall historical clips from other videos.

## 3. Portrait Consolidation

Before portrait persistence, timeline units from the same source are consolidated when they overlap or the gap is at most 1.5 seconds. Consolidation must:

- preserve the earliest start and latest end;
- union evidence IDs and semantic tags;
- retain the strongest use score per dimension;
- prefer the most useful editing role over a generic transition/background role;
- combine summaries without repeating identical statements;
- preserve source ownership and analysis-bundle references.

Long gaps are never merged solely because two events share a role or tag. A short factual event may remain short when no adjacent evidence supports a wider range.

## 4. Candidate Tiers and Defaults

Each consolidated unit receives a presentation-only tier:

- `core`: strong hook, proof, payoff, highlight, or conversion value;
- `supporting`: useful context or a coherent transition;
- `optional`: low-information background material.

Core and supporting candidates are selected by default. Optional candidates remain visible but unchecked. This tier is derived from existing use scores and does not alter portrait facts.

## 5. Interaction Flow

### Portrait stage

- Show the global portrait summary first.
- Show a compact candidate list with checkbox, summary, role, range, tier, best use, and one primary score.
- Clicking the candidate body seeks and previews the source range.
- Details reveal evidence count, all scores, tags, limitations, and edit hint.
- The primary action is `保存选择并进入切片`.

### Save handoff

The action runs sequentially:

1. Save a modified portrait summary when needed.
2. Confirm the portrait if it is not already confirmed.
3. `POST /api/video/slices` to create or restore portrait slices.
4. `PATCH /api/video/slices` so only selected portrait-unit slices remain enabled.
5. Notify the parent editor and switch the workflow to `slices`.

If one request fails, the UI remains on the portrait stage and reports the failed operation. Existing successful writes remain recoverable because all APIs are idempotent or restore persisted state.

### Slice stage and timeline

- `VideoSlicePanel` remains the detailed boundary editor.
- Enabled slices are mapped to the bottom video track immediately.
- Selecting a slice selects the corresponding timeline clip and seeks the player.
- Timeline trim or boundary changes persist through `PATCH /api/video/slices`.
- Disabled slices disappear from the active video track but remain available in the slice list.

Campaign/output-plan editing continues to use the existing output timeline with video, subtitle, narration/voiceover, and BGM tracks.

## 6. API Changes

Reuse:

- `PATCH /api/video/portraits/:portraitId`
- `POST/GET/PATCH /api/video/slices`

Extend the slice response with `portraitTimelineUnitIds` when it is not already exposed to the UI. No new endpoint is required.

## 7. UI Direction

Use the existing neutral dark editing environment. The memorable interaction is a clear left-to-right handoff from evidence-backed candidate selection to visible timeline clips.

- Avoid one large bordered card per event.
- Use compact rows and stable checkbox columns.
- Keep technical evidence and six-dimensional scores behind disclosure.
- Use restrained status colors: core, supporting, optional, selected.
- Preserve keyboard focus, readable contrast, and mobile stacking.

## 8. Acceptance Criteria

1. Overlapping or near-adjacent observations become one portrait range.
2. Distant events remain separate.
3. Users can select candidates and save at least one selection.
4. Saving confirms the portrait, creates slices, persists disabled choices, and changes to the slice stage.
5. Enabled slices appear on the bottom timeline without requiring campaign generation.
6. Slice selection seeks the source video.
7. Slice range edits update both the list and timeline.
8. Existing Brief, Campaign, OutputPlan, subtitle, narration/voiceover, BGM, and render behavior remains compatible.

