# YouTube Publishing, Performance Evaluation, and Strategy Learning Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a recoverable YouTube authorization, publishing, analytics, evaluation, and approved-strategy-learning loop that improves future new-video briefs without regenerating previously published videos.

**Architecture:** Keep the existing `VideoPortrait -> CreativeBrief -> OutputPlan -> RenderArtifact` pipeline and add a separate SQLite-backed publishing domain. Next.js handles OAuth, commands, and read APIs; a dedicated `videoops-worker` claims leased jobs for uploads, processing checks, metrics snapshots, evaluations, and insight generation. Deterministic code owns metrics and scores, while the LLM only explains evidence-backed results.

**Tech Stack:** Next.js 15 route handlers, TypeScript, Node `fetch`, Node `crypto`, Node `sqlite`, Vitest, React Testing Library, YouTube Data API v3, YouTube Analytics API v2, `tsx` worker runtime.

---

## Constraints

- Only YouTube is implemented in this phase.
- Do not import ClipForge's Python CLI, OpenClaw, Windows scheduler, JSON settings, or project model.
- Never write OAuth client secrets, access tokens, refresh tokens, resumable session URLs, or authorization codes to logs or API responses.
- Published records freeze the exact output plan revision, render artifact, metadata, and strategy inputs used at publication time.
- A completed publication is never automatically regenerated, replaced, deleted, or republished.
- Evaluations improve only future new-video briefs after a user accepts an insight.
- Missing Analytics values remain `null`; they must not be normalized to zero.
- Each task follows TDD and is committed independently.

## Environment

Document these variables in `.env.example` without real values:

```text
YOUTUBE_CLIENT_ID=
YOUTUBE_CLIENT_SECRET=
YOUTUBE_REDIRECT_URI=http://localhost:3000/api/youtube/oauth/callback
YOUTUBE_TOKEN_ENCRYPTION_KEY=
VIDEOOPS_PUBLISHING_DB_PATH=
VIDEOOPS_WORKER_ID=
```

`YOUTUBE_TOKEN_ENCRYPTION_KEY` is a base64-encoded 32-byte key used by AES-256-GCM.

---

### Task 1: Publishing Domain Types and Encrypted SQLite Store

**Files:**
- Create: `src/video/publishing/types.ts`
- Create: `src/video/publishing/crypto.ts`
- Create: `src/video/publishing/database.ts`
- Create: `test/video/publishing-crypto.test.ts`
- Create: `test/video/publishing-database.test.ts`
- Modify: `.env.example`

**Step 1: Write failing encryption tests**

Cover:

- Encrypting and decrypting a refresh token with a valid 32-byte key.
- Two encryptions of the same token produce different ciphertext because IVs differ.
- Decryption fails after authentication-tag or ciphertext tampering.
- Missing or malformed `YOUTUBE_TOKEN_ENCRYPTION_KEY` fails closed.
- Returned encrypted records contain only `{ version, iv, ciphertext, tag }`.

**Step 2: Run the encryption test and verify RED**

Run:

```bash
npm test -- test/video/publishing-crypto.test.ts
```

Expected: FAIL because `encryptSecret` and `decryptSecret` do not exist.

**Step 3: Implement the minimal encryption boundary**

Use `createCipheriv("aes-256-gcm", key, randomBytes(12))`. Decode the environment key once per operation, require exactly 32 bytes, and never include plaintext in thrown errors.

**Step 4: Write failing database tests**

Define and test:

- `YouTubeConnection`
- `Publication`
- `PublishingJob`
- `PerformanceSnapshot`
- `StrategyEvaluation`
- `StrategyInsight`

Database expectations:

- Connection refresh tokens are stored only as encrypted JSON.
- Publication `idempotencyKey` is unique.
- Snapshot `(publicationId, window)` is unique and immutable.
- Jobs can be inserted, read, and listed by publication.
- Insight status transitions preserve timestamps.
- A fresh database can reopen all records after process restart.

**Step 5: Run the database test and verify RED**

Run:

```bash
npm test -- test/video/publishing-database.test.ts
```

Expected: FAIL because the publishing database does not exist.

**Step 6: Implement SQLite schema and repositories**

Create a dedicated SQLite database at:

```text
VIDEOOPS_PUBLISHING_DB_PATH
  or .data/videoops-publishing.sqlite
```

Enable WAL, `busy_timeout=5000`, foreign keys, and indexes for:

```text
youtube_connections(channel_id, status)
publications(idempotency_key, connection_id, status, published_at)
publishing_jobs(status, run_at, lease_expires_at)
performance_snapshots(publication_id, window)
strategy_evaluations(publication_id, snapshot_window)
strategy_insights(status, connection_id, objective, content_type, entity_name, format)
```

Repository methods must return cloned domain values, not raw SQLite rows.

**Step 7: Run tests**

Run:

```bash
npm test -- test/video/publishing-crypto.test.ts test/video/publishing-database.test.ts
npm exec tsc -- --noEmit
```

Expected: PASS.

**Step 8: Commit**

```bash
git add .env.example src/video/publishing test/video/publishing-crypto.test.ts test/video/publishing-database.test.ts
git commit -m "feat: add secure publishing persistence"
```

---

### Task 2: YouTube OAuth and Channel Connections

**Files:**
- Create: `src/video/publishing/youtube-oauth.ts`
- Create: `app/api/youtube/connections/route.ts`
- Create: `app/api/youtube/connections/[connectionId]/route.ts`
- Create: `app/api/youtube/oauth/start/route.ts`
- Create: `app/api/youtube/oauth/callback/route.ts`
- Create: `test/video/youtube-oauth.test.ts`
- Create: `test/app/youtube-oauth-routes.test.ts`

**Step 1: Write failing OAuth service tests**

Test:

- Authorization URL contains `state`, offline access, incremental consent, and exactly the required scopes.
- OAuth state is random, one-time, and expires after 15 minutes.
- Callback rejects missing, mismatched, expired, and already-consumed state.
- Authorization code exchange is server-side.
- Channel identity is read using `channels.list?part=id,snippet&mine=true`.
- Refresh token is encrypted before persistence.
- Existing channel authorization is updated rather than duplicated.
- Token endpoint failures are classified as `needs_reauth`, `revoked`, `quota`, or `provider_error`.

Required scopes:

```text
https://www.googleapis.com/auth/youtube.upload
https://www.googleapis.com/auth/youtube.readonly
https://www.googleapis.com/auth/yt-analytics.readonly
```

**Step 2: Run tests and verify RED**

```bash
npm test -- test/video/youtube-oauth.test.ts
```

**Step 3: Implement OAuth service using server-side HTTP**

Implement:

- Google authorization URL creation.
- Code exchange.
- Access-token refresh from encrypted refresh token.
- Channel identity lookup.
- Token revocation.
- Sanitized error classification.

Do not persist short-lived access tokens. Obtain them in memory from the encrypted refresh token.

**Step 4: Write failing route tests**

Test:

- `POST /api/youtube/oauth/start` returns only `{ authorizationUrl }`.
- Callback persists the connection then redirects to `/clip?youtube=connected`.
- `GET /api/youtube/connections` never exposes encrypted token fields.
- `DELETE` revokes and removes local credentials while retaining publication history.

**Step 5: Implement routes**

Use `runtime = "nodejs"`. Return stable error codes suitable for the UI:

```text
YOUTUBE_OAUTH_NOT_CONFIGURED
YOUTUBE_OAUTH_STATE_INVALID
YOUTUBE_OAUTH_STATE_EXPIRED
YOUTUBE_CHANNEL_NOT_FOUND
YOUTUBE_REAUTH_REQUIRED
```

**Step 6: Run tests**

```bash
npm test -- test/video/youtube-oauth.test.ts test/app/youtube-oauth-routes.test.ts
npm exec tsc -- --noEmit
```

**Step 7: Commit**

```bash
git add src/video/publishing/youtube-oauth.ts app/api/youtube test/video/youtube-oauth.test.ts test/app/youtube-oauth-routes.test.ts
git commit -m "feat: add youtube channel authorization"
```

---

### Task 3: Channel Authorization UI in the Publish Stage

**Files:**
- Create: `src/ui/clip/youtube-channel-selector.tsx`
- Modify: `src/ui/clip/video-publication-panel.tsx`
- Modify: `src/ui/clip/video-editor.tsx`
- Modify: `app/globals.css`
- Create: `test/ui/youtube-channel-selector.test.tsx`
- Modify: `test/ui/video-editor.test.tsx`

**Step 1: Write failing UI tests**

Test:

- Publish stage loads authorized channels once on mount.
- Empty state shows `授权 YouTube 频道`.
- Authorization opens the returned Google URL.
- Active, reauthorization-required, and revoked channels have distinct states.
- Selecting a channel does not mutate the output plan.
- OAuth query result refreshes the connection list.
- No token or credential fields are rendered.

**Step 2: Run tests and verify RED**

```bash
npm test -- test/ui/youtube-channel-selector.test.tsx test/ui/video-editor.test.tsx
```

**Step 3: Implement the selector**

Use a compact channel row with channel title, channel ID suffix, status, selected state, and reauthorize/remove actions. Only render it during the `publish` workflow stage.

**Step 4: Run tests**

```bash
npm test -- test/ui/youtube-channel-selector.test.tsx test/ui/video-editor.test.tsx
```

**Step 5: Commit**

```bash
git add src/ui/clip/youtube-channel-selector.tsx src/ui/clip/video-publication-panel.tsx src/ui/clip/video-editor.tsx app/globals.css test/ui
git commit -m "feat: add youtube channel selection to publishing"
```

---

### Task 4: Freeze Publication Inputs and Create Idempotent Publish Commands

**Files:**
- Create: `src/video/publishing/publication-service.ts`
- Create: `app/api/video/publications/route.ts`
- Create: `app/api/video/publications/[publicationId]/route.ts`
- Create: `app/api/video/publications/[publicationId]/retry/route.ts`
- Create: `app/api/video/publications/[publicationId]/cancel/route.ts`
- Create: `test/video/publication-service.test.ts`
- Create: `test/app/video-publications-routes.test.ts`

**Step 1: Write failing service tests**

Test that publication creation rejects:

- Missing or inactive connection.
- Missing render artifact.
- Artifact belonging to another output plan or revision.
- Non-video artifact.
- Failed or stale publication package.
- Unsupported privacy status.
- Scheduled time in the past.

Test that successful creation freezes:

- Output plan ID and revision.
- Render artifact ID and storage path fingerprint.
- Title, description, tags, cover text, and pinned comment.
- Objective, strategy, audience, content type, entity, format, clip roles, narration style, and duration.
- Connection and privacy settings.

Call the service twice with identical inputs and expect the same `Publication` and one queued job.

**Step 2: Run tests and verify RED**

```bash
npm test -- test/video/publication-service.test.ts
```

**Step 3: Implement publication snapshot creation**

Build the idempotency key from:

```text
connectionId
outputPlanId
outputPlanRevision
renderArtifactId
metadata fingerprint
privacyStatus
scheduledAt
```

Never recompute a completed publication from mutable output-plan state.

**Step 4: Write and implement route tests**

Routes return sanitized publication and job state. Retry is allowed only for retryable failed jobs. Cancel cannot alter a published item.

**Step 5: Run tests**

```bash
npm test -- test/video/publication-service.test.ts test/app/video-publications-routes.test.ts
npm exec tsc -- --noEmit
```

**Step 6: Commit**

```bash
git add src/video/publishing/publication-service.ts app/api/video/publications test/video/publication-service.test.ts test/app/video-publications-routes.test.ts
git commit -m "feat: add idempotent publication commands"
```

---

### Task 5: Resumable YouTube Upload Client

**Files:**
- Create: `src/video/publishing/youtube-upload.ts`
- Create: `test/video/youtube-upload.test.ts`

**Step 1: Write failing upload client tests**

Use injected `fetch`, file stat, and ranged-read dependencies. Test:

- Starts a resumable session with title, description, tags, category, privacy, and optional `publishAt`.
- Persists the returned session URL before uploading bytes.
- Sends chunks with correct `Content-Range`.
- Handles HTTP `308 Resume Incomplete`.
- Queries the committed offset after a worker restart.
- Refreshes an expired access token without restarting the upload.
- Treats an already-returned YouTube `videoId` as completed.
- Classifies quota, invalid metadata, reauthorization, provider processing, and retryable network failures.
- Never includes session URL or tokens in errors.

**Step 2: Run tests and verify RED**

```bash
npm test -- test/video/youtube-upload.test.ts
```

**Step 3: Implement the client**

Use native HTTP/fetch against:

```text
POST https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable
PUT  <resumable-session-url>
GET  https://www.googleapis.com/youtube/v3/videos
```

Read the final MP4 in bounded chunks. Expose progress callbacks based on acknowledged bytes.

**Step 4: Run tests**

```bash
npm test -- test/video/youtube-upload.test.ts
npm exec tsc -- --noEmit
```

**Step 5: Commit**

```bash
git add src/video/publishing/youtube-upload.ts test/video/youtube-upload.test.ts
git commit -m "feat: add resumable youtube uploads"
```

---

### Task 6: Persistent Job Leases and Dedicated Worker

**Files:**
- Create: `src/video/publishing/job-queue.ts`
- Create: `src/video/publishing/worker.ts`
- Create: `scripts/videoops-worker.ts`
- Modify: `package.json`
- Create: `test/video/publishing-job-queue.test.ts`
- Create: `test/video/publishing-worker.test.ts`

**Step 1: Write failing queue tests**

Test:

- Only one worker can claim a due job.
- Lease renewal prevents another worker from claiming it.
- Expired leases are recoverable.
- Retryable failure increments attempt and schedules exponential backoff with jitter.
- Permanent failure does not retry.
- Completed and cancelled jobs cannot be claimed.
- The queue recovers after database reopen.

**Step 2: Run tests and verify RED**

```bash
npm test -- test/video/publishing-job-queue.test.ts
```

**Step 3: Implement queue leasing**

Use one SQLite transaction for claim:

```text
queued/retry_wait + runAt <= now + no active lease
  -> running + leaseOwner + leaseExpiresAt
```

Never hold a transaction during network or file I/O.

**Step 4: Write failing worker tests**

Test:

- Worker handles immediate and scheduled publish jobs.
- Upload progress updates persistent job progress.
- Completed upload records provider video ID exactly once.
- Processing-check job is enqueued after upload.
- Interrupting and recreating the worker resumes the same job/session.
- `needs_reauth` pauses connection jobs without deleting them.

**Step 5: Implement worker**

Add runtime script:

```json
"videoops:worker": "tsx scripts/videoops-worker.ts",
"videoops:worker:once": "tsx scripts/videoops-worker.ts --once"
```

Add `tsx` as a runtime dependency. The continuous worker should sleep when no work is due and handle SIGINT/SIGTERM without claiming new jobs.

**Step 6: Run tests**

```bash
npm test -- test/video/publishing-job-queue.test.ts test/video/publishing-worker.test.ts
npm exec tsc -- --noEmit
```

**Step 7: Commit**

```bash
git add package.json pnpm-lock.yaml scripts/videoops-worker.ts src/video/publishing/job-queue.ts src/video/publishing/worker.ts test/video
git commit -m "feat: add recoverable publishing worker"
```

---

### Task 7: Publish Controls and Real Upload Progress

**Files:**
- Create: `src/ui/clip/youtube-publish-control.tsx`
- Modify: `src/ui/clip/video-publication-panel.tsx`
- Modify: `src/ui/clip/video-editor.tsx`
- Modify: `app/globals.css`
- Create: `test/ui/youtube-publish-control.test.tsx`
- Modify: `test/ui/video-editor.test.tsx`

**Step 1: Write failing UI tests**

Test:

- Publish button is disabled until channel, final artifact, and successful publication package exist.
- User can choose `private`, `unlisted`, or `public`.
- User can choose immediate or future scheduled publishing.
- Submit creates one publication.
- UI displays queued, upload byte progress, YouTube processing, published, failed, and reauthorization states.
- Rapid clicks do not create duplicate requests.
- Retry targets the existing publication rather than creating a new one.
- Published result shows YouTube URL.

**Step 2: Run tests and verify RED**

```bash
npm test -- test/ui/youtube-publish-control.test.tsx test/ui/video-editor.test.tsx
```

**Step 3: Implement controls**

Keep upload polling conservative:

- Poll only while the selected publication is nonterminal.
- Start at two seconds and back off to ten seconds.
- Stop on terminal state, unmount, or selection change.
- Never reuse voiceover or render polling loops.

**Step 4: Run tests**

```bash
npm test -- test/ui/youtube-publish-control.test.tsx test/ui/video-editor.test.tsx
```

**Step 5: Commit**

```bash
git add src/ui/clip/youtube-publish-control.tsx src/ui/clip/video-publication-panel.tsx src/ui/clip/video-editor.tsx app/globals.css test/ui
git commit -m "feat: add youtube publishing controls"
```

---

### Task 8: YouTube Analytics Collection and Immutable Windows

**Files:**
- Create: `src/video/publishing/youtube-analytics.ts`
- Create: `src/video/publishing/performance-service.ts`
- Create: `app/api/video/publications/[publicationId]/performance/route.ts`
- Create: `app/api/video/publications/[publicationId]/sync/route.ts`
- Create: `test/video/youtube-analytics.test.ts`
- Create: `test/video/performance-service.test.ts`
- Create: `test/app/video-publication-performance-route.test.ts`

**Step 1: Write failing Analytics client tests**

Test:

- Data API statistics and Analytics report values are mapped separately.
- `null` values remain `null`.
- `dataThroughDate` is captured.
- No rows produce `data_pending`, not zero metrics.
- Missing Analytics scope produces `needs_reauth`.
- Quota and rate-limit errors are retryable with provider-specific backoff.

Query Analytics with `ids=channel==MINE`, `dimensions=video`, and `filters=video==<videoId>`.

**Step 2: Run tests and verify RED**

```bash
npm test -- test/video/youtube-analytics.test.ts
```

**Step 3: Implement the Analytics client**

Collect:

```text
views
engagedViews when available
averageViewDuration
averageViewPercentage
estimatedMinutesWatched
likes
comments
shares
subscribersGained
subscribersLost
```

Unsupported or unavailable metrics remain absent/null without failing the whole snapshot.

**Step 4: Write failing performance-service tests**

Test:

- Publishing completion schedules 24h, 72h, and 7d jobs.
- A window is saved only when provider coverage reaches that window.
- `data_pending` reschedules without creating a zero snapshot.
- Existing ready snapshot is immutable.
- Manual sync queues work but does not execute provider requests in the route.

**Step 5: Implement service and worker handlers**

Store provider raw-response diagnostics by hash/reference, not in UI response. Never replace a ready snapshot with a later failure.

**Step 6: Run tests**

```bash
npm test -- test/video/youtube-analytics.test.ts test/video/performance-service.test.ts test/app/video-publication-performance-route.test.ts
npm exec tsc -- --noEmit
```

**Step 7: Commit**

```bash
git add src/video/publishing/youtube-analytics.ts src/video/publishing/performance-service.ts app/api/video/publications test/video test/app/video-publication-performance-route.test.ts
git commit -m "feat: collect youtube performance snapshots"
```

---

### Task 9: Deterministic Objective Evaluation

**Files:**
- Create: `src/video/publishing/evaluation.ts`
- Create: `src/video/publishing/evaluation-service.ts`
- Create: `test/video/publishing-evaluation.test.ts`
- Create: `test/video/publishing-evaluation-service.test.ts`

**Step 1: Write failing scoring tests**

Use fixtures for all current objectives:

```text
growth
conversion
seeding
education
entertainment
brand
```

Test:

- Rates use views only when views are positive.
- Net subscriber rate uses gained minus lost.
- Engagement rate uses only available metrics.
- Completion uses average percentage/duration without inventing missing values.
- Baseline uses same channel, objective, content type, and format first.
- Entity is added only when enough matching samples exist.
- Fewer than three samples yields `descriptive`.
- Three/four samples yields `low_confidence`.
- Five or more yields `evaluable`.
- Conversion without external conversion data is explicitly proxy-only.
- Absolute views are not compared across unrelated channels.

Represent relative performance as a baseline index where the cohort median is `100`; do not claim a causal effect.

**Step 2: Run tests and verify RED**

```bash
npm test -- test/video/publishing-evaluation.test.ts
```

**Step 3: Implement deterministic evaluator**

Return:

```ts
{
  dataQuality,
  baselineScope,
  baselineSampleSize,
  components: [{ metric, value, baseline, index, weight, availability }],
  objectiveScore: number | null,
  status,
  limitations: string[]
}
```

Weights are explicit per objective and ignored/renormalized when a metric is unavailable.

**Step 4: Implement service**

Create or replace an evaluation only for the same publication/window while it is not finalized. The 7d evaluation is final unless an administrator explicitly requests recalculation.

**Step 5: Run tests**

```bash
npm test -- test/video/publishing-evaluation.test.ts test/video/publishing-evaluation-service.test.ts
npm exec tsc -- --noEmit
```

**Step 6: Commit**

```bash
git add src/video/publishing/evaluation.ts src/video/publishing/evaluation-service.ts test/video
git commit -m "feat: evaluate youtube strategy performance"
```

---

### Task 10: Evidence-Bound Strategy Insights and Approval

**Files:**
- Create: `src/video/publishing/strategy-insights.ts`
- Create: `app/api/video/strategy-insights/route.ts`
- Create: `app/api/video/strategy-insights/[insightId]/accept/route.ts`
- Create: `app/api/video/strategy-insights/[insightId]/reject/route.ts`
- Create: `test/video/strategy-insights.test.ts`
- Create: `test/app/video-strategy-insights-routes.test.ts`

**Step 1: Write failing insight tests**

Test:

- No insight is generated for `descriptive` evaluations.
- Low-confidence insight clearly preserves confidence and limitations.
- Prompt receives frozen strategy variables, raw metric deltas, baseline scope, sample size, and limitations.
- Prompt does not receive OAuth tokens or resumable session data.
- Provider output cannot alter metric values, baseline, or scope.
- Recommendation changes at most two primary variables.
- Recommendation cannot instruct regeneration or republication of the evaluated video.
- Unsupported causal language is rejected or softened.
- Accept/reject transitions are idempotent.

**Step 2: Run tests and verify RED**

```bash
npm test -- test/video/strategy-insights.test.ts
```

**Step 3: Implement deterministic boundary and LLM writer**

The LLM output schema:

```ts
{
  finding: string;
  recommendation: string;
  variablesToChange: Array<{
    variable: "duration" | "clip_structure" | "narration" | "cta" |
      "title_angle" | "description" | "tags" | "publish_time" | "format";
    currentObservation: string;
    nextVideoChange: string;
  }>;
  confidenceExplanation: string;
}
```

Reject outputs that reference unsupported metrics, change scope, exceed two variables, or propose modifying the old publication.

**Step 4: Implement APIs**

List filters:

```text
status
connectionId
objective
contentType
entityName
format
```

Accept/reject endpoints require the current insight status and return `409` on conflicting transitions.

**Step 5: Run tests**

```bash
npm test -- test/video/strategy-insights.test.ts test/app/video-strategy-insights-routes.test.ts
npm exec tsc -- --noEmit
```

**Step 6: Commit**

```bash
git add src/video/publishing/strategy-insights.ts app/api/video/strategy-insights test/video/strategy-insights.test.ts test/app/video-strategy-insights-routes.test.ts
git commit -m "feat: add reviewable strategy insights"
```

---

### Task 11: Data Monitoring and Insight Review UI

**Files:**
- Create: `app/clip/publications/page.tsx`
- Create: `app/clip/insights/page.tsx`
- Create: `src/ui/clip/publication-monitor.tsx`
- Create: `src/ui/clip/strategy-insight-list.tsx`
- Modify: `src/ui/app-nav.tsx`
- Modify: `app/globals.css`
- Create: `test/ui/publication-monitor.test.tsx`
- Create: `test/ui/strategy-insight-list.test.tsx`

**Step 1: Write failing monitor tests**

Test:

- Lists publication, channel, video URL, status, and strategy snapshot.
- Shows 24h/72h/7d separately.
- Shows metric value, data-through date, and unavailable state.
- Separates raw metrics from evaluation.
- Shows `样本不足` instead of a score when evaluation is descriptive.
- Manual sync queues a job and does not fake immediate completion.

**Step 2: Write failing insight-list tests**

Test:

- Displays scope, evidence publications, confidence, limitations, and up to two suggested variables.
- Accept and reject actions persist.
- Accepted insight cannot be edited into a different scope.
- UI states clearly that changes apply to future new videos.

**Step 3: Implement both pages**

Use a restrained operational layout:

- Filter bar and table/list for publications.
- Detail panel for snapshots and evaluation.
- Separate review queue for insights.
- No marketing hero, decorative cards, or nested cards.

**Step 4: Run tests**

```bash
npm test -- test/ui/publication-monitor.test.tsx test/ui/strategy-insight-list.test.tsx
```

**Step 5: Commit**

```bash
git add app/clip/publications app/clip/insights src/ui/clip/publication-monitor.tsx src/ui/clip/strategy-insight-list.tsx src/ui/app-nav.tsx app/globals.css test/ui
git commit -m "feat: add publishing performance workspace"
```

---

### Task 12: Inject Accepted Insights into Future New-Video Briefs

**Files:**
- Create: `src/video/publishing/strategy-matching.ts`
- Create: `app/api/video/strategy-insights/matches/route.ts`
- Modify: `src/video/brief/types.ts`
- Modify: `src/video/brief/service.ts`
- Modify: `src/video/brief/store.ts`
- Modify: `app/api/video/briefs/route.ts`
- Modify: `src/ui/clip/brief-panel.tsx`
- Create: `test/video/strategy-matching.test.ts`
- Modify: `test/video/brief-service.test.ts`
- Modify: `test/ui/brief-panel.test.tsx`

**Step 1: Write failing matching tests**

Test:

- Only `accepted` insights are returned.
- Connection, platform, objective, content type, format, entity, and audience constraints are enforced.
- Entity-specific insight does not match another game/product/series.
- Broader channel insight can match when no entity-specific insight exists.
- Superseded/rejected insights never match.
- At most a small ranked set is returned.
- A match contains evidence and confidence, not only recommendation text.

**Step 2: Run tests and verify RED**

```bash
npm test -- test/video/strategy-matching.test.ts
```

**Step 3: Implement matching service and API**

Input:

```text
videoPortraitId
connectionId
platform
objective
format
```

Return accepted, scope-compatible insights ranked by specificity, confidence, recency, and evidence count.

**Step 4: Write failing Brief tests**

Test:

- Brief suggestion response exposes matching insights before confirmation.
- Matching insights are checked by default but can be deselected.
- Brief creation sends explicit `strategyInsightIds`.
- Service revalidates every requested insight.
- Brief stores `appliedStrategyInsightIds` and a frozen summary.
- Applied insight adjusts only the declared variables.
- User-provided fields win over historical suggestions.
- No insight causes current deterministic defaults to remain unchanged.
- Creating a brief never changes the evaluated old publication.

**Step 5: Implement Brief integration**

Add:

```ts
appliedStrategyInsightIds: string[];
strategyLearningSummary?: string;
```

Do not concatenate raw insight text blindly. Map accepted variables to supported Brief fields, preserve user overrides, and display exactly what will change.

**Step 6: Run tests**

```bash
npm test -- test/video/strategy-matching.test.ts test/video/brief-service.test.ts test/ui/brief-panel.test.tsx
npm exec tsc -- --noEmit
```

**Step 7: Commit**

```bash
git add src/video/publishing/strategy-matching.ts app/api/video/strategy-insights/matches src/video/brief app/api/video/briefs src/ui/clip/brief-panel.tsx test/video test/ui/brief-panel.test.tsx
git commit -m "feat: apply approved insights to future briefs"
```

---

### Task 13: End-to-End Recovery, Security, and Operational Verification

**Files:**
- Create: `test/video/youtube-publishing-e2e.test.ts`
- Create: `docs/videoops-youtube-operations.md`
- Modify: `README.md`

**Step 1: Write an end-to-end test**

With fake Google endpoints and a temporary SQLite database:

1. Authorize a channel.
2. Create a publication from an existing output plan and render artifact.
3. Run worker once and interrupt during upload.
4. Recreate database/service objects.
5. Resume and complete the same upload.
6. Mark provider processing complete.
7. Capture 24h, 72h, and 7d snapshots.
8. Produce an evaluable result when cohort size is sufficient.
9. Generate and accept an insight.
10. Create a different new video's Brief with the accepted insight.
11. Verify the old publication and output plan remain unchanged.

**Step 2: Add security regression tests**

Search all serialized API responses and captured logs for:

```text
refresh_token
access_token
client_secret
resumable session URL
authorization code
```

The test must fail if any secret is present.

**Step 3: Run targeted suites**

```bash
npm test -- test/video/publishing-crypto.test.ts test/video/publishing-database.test.ts test/video/youtube-oauth.test.ts test/video/youtube-upload.test.ts test/video/publishing-job-queue.test.ts test/video/publishing-worker.test.ts test/video/youtube-analytics.test.ts test/video/performance-service.test.ts test/video/publishing-evaluation.test.ts test/video/strategy-insights.test.ts test/video/strategy-matching.test.ts test/video/youtube-publishing-e2e.test.ts
```

Expected: PASS.

**Step 4: Run UI and route suites**

```bash
npm test -- test/app/youtube-oauth-routes.test.ts test/app/video-publications-routes.test.ts test/app/video-publication-performance-route.test.ts test/app/video-strategy-insights-routes.test.ts test/ui/youtube-channel-selector.test.tsx test/ui/youtube-publish-control.test.tsx test/ui/publication-monitor.test.tsx test/ui/strategy-insight-list.test.tsx test/ui/brief-panel.test.tsx test/ui/video-editor.test.tsx
```

Expected: PASS.

**Step 5: Run repository verification**

```bash
npm exec tsc -- --noEmit
npm test
npm run build
git diff --check
```

Expected: all commands pass. If existing unrelated tests fail, document exact failures and prove all new/affected suites pass.

**Step 6: Write operations documentation**

Document:

- Google Cloud API enablement.
- OAuth redirect URI.
- Required scopes and verification implications.
- Encryption key generation and rotation procedure.
- Running Web and Worker processes.
- Reauthorization.
- Retry and dead-letter inspection.
- Manual metric sync.
- Backup/restore for the publishing SQLite database.
- Revoking a channel without deleting historical performance records.

**Step 7: Commit**

```bash
git add test/video/youtube-publishing-e2e.test.ts docs/videoops-youtube-operations.md README.md
git commit -m "test: verify youtube publishing feedback loop"
```

---

## Final Acceptance

- OAuth survives Web/Worker restarts and never exposes credentials.
- A confirmed final render can be published exactly once to the selected YouTube channel.
- Upload progress and YouTube processing status are real and persistent.
- 24h, 72h, and 7d snapshots preserve missing values and provider coverage.
- Evaluation is deterministic, objective-aware, and baseline-scoped.
- Insights are evidence-bound and require explicit acceptance.
- Accepted insights are visible and optional when creating a future new-video Brief.
- Previously published videos are never automatically regenerated or republished.

