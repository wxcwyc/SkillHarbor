# Highlight Edit Page, URL Entry, and Local Video Upload

**Goal:** Three independent features:
1. URL paste entry — paste any YouTube link on a landing page, get redirected to the analysis pipeline.
2. Highlights composition edit page — dedicated `app/youtube/[videoId]/highlights/edit/page.tsx` where users compose the final clip: edit clips, add BGM, set intro/outro frames, pick transitions, choose export target.
3. Local video upload — upload an MP4/MKV from disk, ingest metadata locally, run the same highlight pipeline without YouTube APIs.

**Architecture:**
- URL paste is a pure client-side redirect with no new backend.
- Highlights edit page consumes the existing `YoutubeHighlightTimelineRecord` + `YoutubeCompositionPlan` types (Task 12 + Task 16). The compose API writes a `YoutubeCompositionPlanRecord` to MongoDB.
- Local video upload introduces a `LocalVideoRecord` (separate collection `local_videos`). IDs use prefix `local:` so all downstream highlight pipeline code that takes a `videoId` string works unchanged. Transcript comes from Whisper boundary (already injectable from Task 9).

---

## Task 17: URL Paste Entry Point

**Files:**
- Create: `app/new/page.tsx`
- Create: `src/ui/youtube/url-input-form.tsx`
- Test: `test/app/youtube-new-page.test.tsx`

**Step 1: Write failing tests**

Cover:
- Valid YouTube watch URL → shows extracted video id redirect target.
- Valid `youtu.be/` URL → same.
- Invalid URL → shows error message, no redirect.
- Empty input → submit disabled.

**Step 2: Implement**

`UrlInputForm` is a client component:
- Text input + Submit button.
- Calls `extractYoutubeVideoId(input)` on submit.
- On success: `router.push(/youtube/${videoId})`.
- On failure: show "Invalid YouTube URL" error.

`app/new/page.tsx` renders the form inside the existing layout.

**Step 3: Run tests**

```bash
corepack pnpm exec vitest run test/app/youtube-new-page.test.tsx
```

Expected: PASS.

---

## Task 18: Local Video Upload

**Files:**
- Modify: `src/youtube/types.ts` (add `LocalVideoRecord`)
- Create: `src/youtube/local-ingest.ts`
- Create: `app/api/youtube/local-upload/route.ts`
- Create: `app/local/[videoId]/page.tsx` (reuses video-workspace)
- Test: `test/youtube/local-ingest.test.ts`
- Test: `test/app/youtube-local-upload-route.test.ts`

**Step 1: Write failing tests**

Cover:
- `ingestLocalVideo` stores record with `source: "local"` and `id` prefixed `local:`.
- Duplicate filename hash → upsert, version bumped.
- Store upsert/get for `LocalVideoRecord`.
- Upload route accepts multipart, calls ingest, returns `{ videoId }`.
- Upload route rejects non-video MIME types with 422.

**Step 2: Implement `LocalVideoRecord`**

```ts
type LocalVideoRecord = {
  id: string;           // "local:{sha1(filename+size)}"
  source: "local";
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  durationMs?: number;
  title: string;        // filename without extension
  storagePath: string;  // server-side path after upload
  transcriptStatus: "missing" | "ready" | "failed";
  version: number;
  createdAt: string;
  updatedAt: string;
};
```

**Step 3: Implement `local-ingest.ts`**

`ingestLocalVideo({ filename, mimeType, sizeBytes, storagePath, store? })`:
- Compute id from `sha1(filename + sizeBytes)` with `local:` prefix.
- Upsert `LocalVideoRecord`.
- Return `{ videoId: record.id }`.

**Step 4: Implement upload route**

`POST /api/youtube/local-upload`:
- Parse `multipart/form-data`.
- Validate MIME type is `video/*`.
- Write to `os.tmpdir()/skillharbor-uploads/`.
- Call `ingestLocalVideo`.
- Return `{ videoId }`.

**Step 5: Local video page**

`app/local/[videoId]/page.tsx` — identical shell to the YouTube video page but with a "local video" badge and no YouTube-specific metadata (description, channel). Passes `videoId` (with `local:` prefix) to the highlight pipeline which works unchanged.

**Step 6: Run tests**

```bash
corepack pnpm exec vitest run test/youtube/local-ingest.test.ts test/app/youtube-local-upload-route.test.ts
```

Expected: PASS.

---

## Task 19: Highlights Composition Edit Page

**Files:**
- Create: `app/api/youtube/highlights/timeline/route.ts`
- Create: `app/api/youtube/highlights/compose/route.ts`
- Create: `src/youtube/highlights/compose-store.ts`
- Create: `src/ui/youtube/highlight-composition-editor.tsx`
- Create: `app/youtube/[videoId]/highlights/edit/page.tsx`
- Test: `test/app/youtube-highlights-compose-route.test.ts`
- Test: `test/ui/youtube-highlight-composition-editor.test.tsx`

**Step 1: Write failing API tests**

Cover:
- `GET /api/youtube/highlights/timeline?videoId=x` returns latest timeline or 404.
- `POST /api/youtube/highlights/compose` accepts a `YoutubeCompositionPlan`, validates it, persists, returns the saved plan id.
- Missing required fields return 422.

**Step 2: Implement timeline GET route**

Calls `getLatestTimeline(videoId)` from `src/youtube/highlights/timeline.ts` (already exists). Returns `YoutubeHighlightTimelineRecord` or 404.

**Step 3: Implement compose-store**

`YoutubeCompositionPlanRecord`:
```ts
{
  id: string;
  videoId: string;
  plan: YoutubeCompositionPlan;
  version: number;
  createdAt: string;
}
```

`upsertCompositionPlan(videoId, plan)` → upsert by `videoId`, bump version.
`getLatestCompositionPlan(videoId)` → latest record.

Add to store.ts.

**Step 4: Implement compose POST route**

Validates `plan.videoId` matches path/body, calls `upsertCompositionPlan`, returns `{ id, version }`.

**Step 5: Implement `HighlightCompositionEditor`**

Props:
```ts
{
  videoId: string;
  timeline: YoutubeHighlightTimelineRecord | null;
  onSave: (plan: YoutubeCompositionPlan) => Promise<void>;
}
```

Sections:
1. **Clips** — list from timeline items (enabled ones pre-checked). Each clip: title, startMs, endMs, voiceover text input, transition selector (cut/fade).
2. **BGM** — URL input, volume dB slider (0 to -30), fade-in/out ms.
3. **Intro/Outro** — checkbox enable, image URL input, duration ms.
4. **Output** — aspect ratio toggle (16:9 / 9:16), export target select (youtube/tiktok/reels), fps (30/60), format (mp4).
5. **Save Composition** button — builds `YoutubeCompositionPlan` from form state, calls `onSave`.

**Step 6: Implement edit page**

`app/youtube/[videoId]/highlights/edit/page.tsx`:
- Fetches timeline via `GET /api/youtube/highlights/timeline?videoId=x`.
- Renders `HighlightCompositionEditor`.
- On save: POST to `/api/youtube/highlights/compose`.
- Shows success/error message.

Link from the existing video page: add "Edit Composition →" button next to Save Timeline in `HighlightTimelineEditor` or in the video workspace.

**Step 7: Run tests**

```bash
corepack pnpm exec vitest run test/app/youtube-highlights-compose-route.test.ts test/ui/youtube-highlight-composition-editor.test.tsx
```

Expected: PASS.

---

## Execution Order

1. Task 17 — URL paste (no backend, pure UI)
2. Task 19 — Highlights edit page (core feature, uses existing types/store)
3. Task 18 — Local video upload (new storage model, heaviest)

## Verification

After each task run its targeted tests. After all three:

```bash
corepack pnpm exec vitest run test/app/youtube-new-page.test.tsx test/app/youtube-highlights-compose-route.test.ts test/ui/youtube-highlight-composition-editor.test.tsx test/youtube/local-ingest.test.ts test/app/youtube-local-upload-route.test.ts
corepack pnpm exec tsc --noEmit
```
