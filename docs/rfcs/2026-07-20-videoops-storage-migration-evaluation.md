# VideoOps Storage Migration Evaluation

## Decision

Keep the current JSON repositories for the single-process first release. Use atomic temporary-file replacement, process lock files, persistent media directories, explicit interrupted-task recovery, and backup the whole configured VideoOps data directory.

Do not migrate to MongoDB merely because the repository already depends on the MongoDB driver. The current VideoOps domain does not require MongoDB, and making it mandatory would reintroduce the authentication/availability failure that the local workflow is intended to avoid.

## Re-evaluation Triggers

Write a separate migration RFC when any of these become true:

- more than one application process writes VideoOps records;
- a store regularly exceeds 10,000 records or 50 MB;
- cross-record updates require rollback across asset, portrait, campaign, output and render records;
- background workers need durable leases and concurrent task claiming;
- operators require indexed ad-hoc JSON queries or incremental backups.

## Candidate Order

1. SQLite for one-host deployment: transactions, JSON functions, simple backup and low operational cost.
2. PostgreSQL for multi-worker or hosted deployment: row locks, JSONB indexes, mature backup and observability.
3. MongoDB only when document query patterns and existing production operations justify another service dependency.

## Migration Contract

- Preserve every public `video_asset_*`, analysis, portrait, brief, campaign, output, render and artifact ID.
- Import JSON snapshots transactionally and retain the source files as a read-only rollback backup.
- Verify record counts, foreign-key references, latest versions, stale states and artifact paths before switching writes.
- Keep media files outside the database; persist only relative or configured-root paths and integrity metadata.
- Run dual-read verification before cutover. Do not run indefinite dual writes.
