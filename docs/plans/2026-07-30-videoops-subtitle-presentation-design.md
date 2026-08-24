# VideoOps Subtitle Presentation Design

## Goal

Let users finish subtitle appearance in the editing stage, verify the burned result in the publish stage, return to editing when needed, and only then publish.

## Design

- Extend the persisted subtitle style with font size, effect, and vertical margin while preserving defaults for existing output plans.
- Keep presets as quick starting points, but expose independent controls for size, effect, colors, position, and margin.
- Render a lightweight subtitle overlay in the composition preview using the same stored style.
- Map the stored style to ASS/FFmpeg settings for the final render.
- Keep compact caption splitting as a rendering safeguard rather than a replacement for presentation controls.
- The publish stage generates and previews the final video and provides an explicit return-to-edit action.

## Compatibility

Existing plans without the new fields normalize to a clean outlined subtitle, 46px font size, and 72px vertical margin.

