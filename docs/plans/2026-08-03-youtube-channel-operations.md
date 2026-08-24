# YouTube Channel Operations Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Centralize YouTube channel authorization and default publishing policies in publishing operations while keeping per-video overrides in the clip publishing flow.

**Architecture:** Extend the persisted YouTube connection with normalized publishing defaults, expose focused mutation endpoints, and add a dedicated channel operations view. The clip editor consumes connection summaries as selectable policy-bearing accounts and copies defaults into local per-publication state without mutating the connection.

**Tech Stack:** Next.js App Router, React 19, TypeScript, Node SQLite, CSS Modules, Vitest, Testing Library.

---

### Task 1: Persist Channel Publishing Defaults

**Files:**
- Modify: `src/video/publishing/types.ts`
- Modify: `src/video/publishing/database.ts`
- Modify: `src/video/publishing/youtube-oauth.ts`
- Test: `test/video/publishing-database.test.ts`
- Test: `test/video/youtube-oauth.test.ts`

**Steps:**
1. Add failing tests proving legacy connections normalize to `private` and `immediate`, and explicit values round-trip through insert/upsert/list.
2. Run the focused tests and confirm the new assertions fail.
3. Add `defaultPrivacyStatus` and `defaultScheduleMode` to connection and summary types.
4. Add idempotent SQLite columns with defaults and map them in all connection writes and reads.
5. Preserve existing defaults when OAuth reauthorization upserts an existing channel.
6. Run the focused tests and confirm they pass.

### Task 2: Add Policy Save And Validation Refresh APIs

**Files:**
- Modify: `src/video/publishing/youtube-oauth.ts`
- Modify: `app/api/youtube/connections/[connectionId]/route.ts`
- Create: `app/api/youtube/connections/[connectionId]/refresh/route.ts`
- Test: `test/app/youtube-oauth-routes.test.ts`

**Steps:**
1. Add failing route tests for valid policy updates, invalid enum values, missing connections, successful validation refresh, and provider failures.
2. Run the route tests and verify failure.
3. Add a database/service operation that updates only the two policy fields.
4. Implement `PATCH` with strict JSON validation and return the updated public summary.
5. Implement `POST /refresh` by refreshing the access token and returning the updated summary without exposing credentials.
6. Run route and OAuth tests.

### Task 3: Route OAuth Back To Publishing Operations

**Files:**
- Modify: `app/api/youtube/oauth/callback/route.ts`
- Test: `test/app/youtube-oauth-routes.test.ts`

**Steps:**
1. Change the callback test to expect `/clip/publications/channels?youtube=connected`.
2. Run the test and verify it fails against the old `/clip` redirect.
3. Update the fixed same-origin callback destination.
4. Run the route test and verify it passes.

### Task 4: Build The Channel Operations View

**Files:**
- Create: `app/clip/publications/channels/page.tsx`
- Create: `src/ui/clip/youtube-channel-operations.tsx`
- Create: `src/ui/clip/youtube-channel-operations.module.css`
- Modify: `src/ui/clip/publishing-workspace-tabs.tsx`
- Modify: `src/ui/clip/publishing-workspace.module.css`
- Test: `test/ui/youtube-channel-operations.test.tsx`
- Modify: `test/ui/publication-monitor.test.tsx`

**Steps:**
1. Add failing component tests for empty state authorization, connected return feedback, account rendering, policy save, refresh, reauthorization, deletion, and independent busy/error states.
2. Add the third workspace tab and dedicated route.
3. Implement a restrained operations list with channel identity/status, policy controls, and explicit actions.
4. Start OAuth only from this view and consume the `youtube=connected` marker after refreshing.
5. Confirm inactive channels remain visible for repair but cannot be treated as eligible publishing accounts.
6. Run channel operations and monitor tests.

### Task 5: Simplify Channel Selection In The Clip Flow

**Files:**
- Modify: `src/ui/clip/youtube-channel-selector.tsx`
- Modify: `src/ui/clip/youtube-channel-selector.module.css`
- Modify: `src/ui/clip/video-publication-panel.tsx`
- Modify: `src/ui/clip/youtube-publish-control.tsx`
- Modify: `src/ui/clip/youtube-publish-control.module.css`
- Test: `test/ui/youtube-channel-selector.test.tsx`
- Test: `test/ui/youtube-publish-control.test.tsx`

**Steps:**
1. Add failing tests proving the selector lists only eligible active accounts, links to channel operations when none exist, and supports multiple accounts.
2. Add failing tests proving channel defaults initialize this-publication settings and changing them does not call the policy API.
3. Remove OAuth, refresh, and deletion controls from the clip selector.
4. Pass the selected connection policy into the publication form and reset local defaults only when the selected connection changes.
5. Keep a concrete future timestamp mandatory when the copied default mode is `future`.
6. Run selector and publishing control tests.

### Task 6: Recompose The Clip Publishing Layout

**Files:**
- Modify: `src/ui/clip/video-publication-panel.tsx`
- Modify: `src/ui/clip/publishing-workspace.module.css`
- Modify: `src/ui/clip/youtube-publish-control.module.css`
- Test: `test/ui/video-publication-panel.test.tsx`

**Steps:**
1. Add a component test for the new section order and accessible headings.
2. Split the surface into publication copy, publishing account, this-publication settings, progress/action, and artifacts.
3. Use a responsive two-column work layout on desktop and a single scanning column on narrow screens.
4. Keep progress adjacent to submit/retry actions and avoid nested decorative cards.
5. Run the panel and publishing component tests.

### Task 7: Verification And Review

**Files:**
- Review all files changed in Tasks 1-6.

**Steps:**
1. Run focused publishing, OAuth route, and UI tests.
2. Run `npx tsc --noEmit`.
3. Run `git diff --check`.
4. Review migration compatibility, credential exposure, OAuth redirect safety, stale async UI updates, and responsive overflow.
5. Keep the existing dev server and publishing worker running; report any runtime check that could not be performed without browser automation.
