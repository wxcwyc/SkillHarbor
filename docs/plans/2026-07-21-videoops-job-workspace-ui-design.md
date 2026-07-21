# VideoOps Job Workspace UI Design

## Goal

Make an existing VideoOps job open directly into a focused video-analysis and editing workspace. Remove duplicate ingest controls and the standalone source-card strip, while preserving multi-source selection and truthful source capabilities.

## Considered Approaches

1. Remove all source information after ingest. This maximizes space but makes multi-source jobs impossible to understand or switch.
2. Put source selection and capabilities in the source-video header. This keeps the player as the visual center and preserves multi-source operation without a second navigation surface.
3. Keep a permanent thumbnail rail beside the player. This supports many assets but reduces space for analysis controls and duplicates the later clip bin.

Approach 2 is selected.

## Layout

- Remove the job-page URL input, add-link button, upload button, upload progress, and standalone source list.
- Use a compact dark job header for the job title, status, objective, and target platform.
- Keep the six-stage process navigation and task context in a restrained dark utility rail above the active stage.
- Place source identity in the source-video component header: title, source, asset ID, transcript status, and media status.
- For multiple assets, render an accessible source selector in that header. For one asset, render static identity only.
- Keep `VideoEditor` and all existing workflow APIs unchanged.

## Visual Direction

Use a quiet professional editing-console style: near-black canvas, charcoal panels, neutral text, thin separators, and the existing warm orange only for active state and primary actions. Avoid decorative cards, gradients, large headings, and light page bands around the editor.

## Responsive Behavior

- Desktop: compact header, horizontal process navigation/context, full-width source-video workspace.
- Tablet/mobile: metadata wraps, process stages remain tappable, source selector fills available width, and the embedded editor stacks without horizontal page overflow.

## Verification

- Component tests prove old ingest controls are absent and source switching happens through the source-video header.
- Existing workflow-stage tests continue to pass.
- TypeScript and production build pass.
- Visual QA at desktop and 390x844 confirms hierarchy, source playback, and no horizontal overflow.
