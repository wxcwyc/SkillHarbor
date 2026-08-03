# YouTube Channel Operations Design

## Goal

Centralize YouTube authorization and per-channel publishing defaults in the publishing operations workspace. The clip publishing flow should only select an eligible authorized channel, apply that channel's defaults, and allow one-publication overrides.

## Information Architecture

Add a `Channel accounts` view at `/clip/publications/channels` alongside `Data monitoring` and `Strategy insights`.

The channel view owns:

- starting and completing YouTube authorization;
- listing authorization status, scopes, and last validation time;
- reauthorization, validation refresh, and removal;
- editing the channel's default privacy and scheduling mode.

The clip publishing view no longer starts OAuth directly. When no eligible channel exists, it links to the channel operations view. When multiple eligible channels exist, the user selects one before publishing.

## Channel Defaults

Each YouTube connection stores:

- `defaultPrivacyStatus`: `private`, `unlisted`, or `public`;
- `defaultScheduleMode`: `immediate` or `future`.

Existing rows default to `private` and `immediate`. A future scheduling default does not store a stale timestamp. The user must select the concrete date and time for each publication.

Selecting a channel in the clip flow copies its defaults into the current publication form. Changes in that form affect only the submitted publication and do not update the channel defaults.

## OAuth Navigation

The OAuth start request includes a controlled return target for the channel operations page. The target is stored with the OAuth state, not accepted directly from the callback query, so the provider callback cannot become an open redirect.

After successful authorization, the callback redirects to:

`/clip/publications/channels?youtube=connected`

The channel page consumes the success marker, refreshes the connection list, and shows a concise success status.

## API And Persistence

Extend `youtube_connections` with columns for the two defaults. Extend connection summaries with those values.

Add connection mutation operations:

- `PATCH /api/youtube/connections/:connectionId` validates and saves defaults;
- `POST /api/youtube/connections/:connectionId/refresh` refreshes the token and validation status;
- existing `DELETE` continues to revoke and remove the authorization.

Only active connections with a refresh token and the required upload scopes are eligible in the clip publishing selector.

## UI Direction

Use a restrained operations-console layout:

- a compact workspace header and three navigation tabs;
- a scannable account list with status and policy controls;
- inline save feedback and explicit destructive confirmation;
- a two-section clip publishing layout separating account selection from this-publication settings;
- publication progress adjacent to the submit action.

The layout remains responsive without nesting page sections inside decorative cards.

## Error Handling

- Authorization, refresh, save, and removal have independent busy states.
- API errors preserve the current form and show an operation-specific message.
- A selected channel becoming ineligible clears the selection and disables submission.
- Invalid future scheduling requires a concrete future timestamp before submission.

## Verification

Cover database migration and normalization, connection API validation, OAuth return navigation, channel management interactions, default application and one-publication overrides, empty/ineligible channel states, type checking, and focused UI regression tests.
