# Local Video Frame Extraction Plan

**Date:** 2026-05-07  
**Context:** YouTube storyboard frames work only for public YouTube videos. Locally uploaded videos need an independent frame extraction path for LLM visual analysis.

## Problem

`fetchYoutubeStoryboardFrames` scrapes `ytInitialPlayerResponse` from YouTube watch pages. It returns nothing for local video files stored in `storagePath` (see `src/youtube/local-ingest.ts`). Without frames, the visual highlight path falls back to evenly-spaced segments with no semantic content.

## Proposed Solution

Two extraction modes, selected by upload context:

### Mode A — Client-side canvas extraction (preferred for browser uploads)

When the user selects a local file in the clip editor:

1. Create a hidden `<video>` element pointing to a `URL.createObjectURL(file)`.
2. On `loadedmetadata`, compute sample timestamps: `[durationMs * i / N for i in 1..N]` (N ≈ 20–30).
3. For each timestamp: `video.currentTime = t/1000` → wait for `seeked` → draw to a `<canvas>` → `canvas.toDataURL("image/jpeg", 0.7)`.
4. Collect base64 JPEG strings → send to `/api/youtube/highlights` as `frameDataUrls: string[]`.

**Pros:** No server storage, no ffmpeg dependency, works in the browser.  
**Cons:** Requires the user's browser to decode the video (works for H.264/WebM, may fail for exotic codecs); large frames if not resized (cap canvas at 320×180).

### Mode B — Server-side ffmpeg extraction (for server-stored files)

After `/api/youtube/local-upload` saves the file to disk:

1. Spawn `ffmpeg -i <storagePath> -vf "fps=1/5,scale=320:-1" -f image2 /tmp/frames/%04d.jpg`.
2. Read all output JPEGs, base64-encode, store URLs or inline data in the local video record.
3. Expose frames via a `/api/youtube/local-frames?videoId=local:xxx` route so the highlight service can fetch them.

**Pros:** Reliable, codec-agnostic, server controls quality.  
**Cons:** Requires ffmpeg binary (add `@ffmpeg-installer/ffmpeg` or system ffmpeg); disk I/O; adds latency before highlight generation.

## Integration with Highlight Service

`generateHighlightsFromMetadata` in `src/youtube/inference.ts` currently calls `fetchYoutubeStoryboardFrames`. Extend its `YoutubeInferenceHighlightsFromMetadataInput` with:

```ts
frameDataUrls?: string[];  // base64 data URLs from local extraction
```

When `frameDataUrls` is present, skip the YouTube storyboard fetch and use these directly as `imageUrls` in the LLM call.

## Files to Create/Modify

| File | Change |
|---|---|
| `src/youtube/inference.ts` | Add `frameDataUrls?` to `YoutubeInferenceHighlightsFromMetadataInput`; use when provided |
| `src/youtube/highlight-service.ts` | Pass `frameDataUrls` from `generateHighlights` params → inference |
| `app/api/youtube/highlights/route.ts` | Accept `frameDataUrls?: string[]` in POST body |
| `src/ui/clip/video-editor.tsx` | Client-side canvas extraction on local file select |
| `app/api/youtube/local-frames/route.ts` | (Mode B only) Serve frames for server-stored files |
| `src/youtube/local-ingest.ts` | (Mode B only) Trigger ffmpeg after file save, store frame paths |

## Recommendation

Start with **Mode A** (client-side canvas). It requires no new server dependencies and works immediately for the existing local upload flow. Add Mode B only if codec compatibility becomes an issue or server-side frame reuse is needed across sessions.

## Open Questions

- Should frames be stored in MongoDB (as base64 strings) or re-extracted on each highlight request?
- Maximum frame count for LLM context: currently capped at 8 images. Local videos may need 15–20 for long files.
- Privacy: local frames should never leave the user's session without explicit consent (no third-party storage).
