# VideoOps UI Restructure Design

**Date:** 2026-06-09
**Status:** Approved by user direction

## Goal

Restructure the video editing UI around an operations workflow instead of a YouTube/highlight workflow. The UI should make clear what the backend can currently do: ingest/classify videos, generate analysis/edit plans, save composition plans, and prepare for future MP4 rendering.

## Current Problem

The backend now has a generic `src/video/*` domain with platform classification, content profiles, analysis bundles, and edit plans. The frontend still presents the product as a game/highlight tool:

- `/clip` foregrounds three game cards even though the backend supports game, short drama, seeding, knowledge, local life, tutorial, review, interview, and vlog.
- The workspace still uses highlight-first labels and YouTube-oriented components for local and generic assets.
- Composition controls exist, but they look like a test form and overstate the current render capability.
- The objective selector on the entry page is not carried into the generic edit-plan flow.

## Product Direction

Use a five-step VideoOps workflow:

1. **Import** - URL or local upload, with source and upload constraints.
2. **Classify** - content type, operating objective, target platform, and risk posture.
3. **Analyze** - transcript, media signals, AI summary, and candidate moments.
4. **Compose** - hook, clip order, captions, BGM, aspect ratio, CTA, and platform variant.
5. **Export** - save composition plan now; later upgrade to MP4 rendering when render API exists.

## UI Architecture

- Keep `/clip` as the entry page, but replace game-first cards with platform/source input, content type cards, objective chips, and target platform chips.
- Keep `/clip/[videoId]` routing behavior:
  - YouTube IDs render the existing YouTube analysis workspace with improved composition labels.
  - `local:*` renders the local VideoOps workspace.
  - `video_asset_*` renders the generic editor.
- Refactor the generic editor copy from "highlights" to "edit plan/candidate clips".
- Replace the composition editor's English test-form labels with Chinese production labels and clearer output status.

## Capability Boundaries

The UI must not claim full video export yet. It should say "保存合成方案" until a render execution API exists. Render-target controls are allowed because the saved plan already stores them.

## Verification

- Update React Testing Library tests for the new entry surface.
- Preserve existing local upload, non-YouTube ingest, YouTube routing, and generic video asset API behavior.
- Run targeted UI/API tests and `corepack pnpm exec tsc --noEmit`.
