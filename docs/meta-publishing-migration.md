# Meta Publishing Migration: Cloudflare Worker + GitHub Actions

Status: design / migration preparation only. No production publishing behavior is changed by this document.

## Goal

Move release selection, milestone calculation, batching, retry orchestration, and recovery into Python running in GitHub Actions. Keep all Meta Graph API communication and Meta access tokens inside the Cloudflare `post` Worker.

The existing Worker is not deleted. Its scheduled handler becomes a lightweight dispatcher; its authenticated HTTP API remains the only component allowed to call Meta.

## Target responsibilities

### GitHub Actions (Python orchestration)

- Determine which release posts, stories, Instagram schedules, and Sunday merch tasks are due.
- Read release metadata from the existing `hyperproduction-promo` D1 database.
- Locate eligible story media in the existing R2 bucket.
- Process work in bounded batches, with independent per-task error handling.
- Retry transient failures with backoff; do not retry permanent Meta errors indefinitely.
- Reconcile the result of each task before retrying, to avoid duplicate posts.
- Call authenticated Worker publishing endpoints; never call Meta Graph API directly.
- Exit successfully when there is no pending work.

### Cloudflare `post` Worker

- Keep `META_ACCESS_TOKEN`, Page ID, Instagram User ID, and all Meta Graph API requests here.
- Keep existing D1, R2, and KV bindings.
- Keep the existing Instagram Cloudflare Workflow behavior unless a separate migration is explicitly approved.
- Expose small authenticated per-operation endpoints for Python to request publishing/scheduling and receive structured results.
- Keep the cron handler lightweight: check GitHub Actions for an existing queued/in-progress publisher run, then dispatch one run only when none is active.
- Do not download a whole video into an ArrayBuffer if a supported streaming or remote-fetch path can be proven safe.

## Trigger and retry contract

1. Cron runs on the existing schedule.
2. Worker checks the GitHub Actions workflow runs for this publisher workflow.
3. If a run is queued or in progress, cron exits without dispatching another.
4. Otherwise, Worker dispatches the workflow.
5. Python discovers pending work and processes it. A run with no pending work exits without publishing.
6. Every task has a stable idempotency key based on catalog code, task type, platform, and intended date/slot.
7. Only confirmed successes are marked complete. Partial success is recorded per platform.
8. Transient failures are retried in the current Actions run with bounded exponential backoff. Remaining failures stay pending for the next cron-triggered run.
9. Before retrying an operation whose response was ambiguous, Worker/Python must reconcile with Meta or persisted publish state; never blindly repeat a possibly successful publish.

GitHub Actions concurrency should also use a single concurrency group with cancellation disabled as a second line of defense. The Worker-side active-run check remains necessary to avoid building up duplicate queued runs.

## Existing system facts to preserve

- D1 database: `hyperproduction-promo`; `releases` is the source of release dates and release metadata.
- R2 story media remains in the existing `public` bucket under the existing story prefixes.
- KV `POST_HISTORY` remains the publishing-history/idempotency store during migration.
- Existing Meta secrets stay in Cloudflare.
- Existing `IG_PUBLISH` Cloudflare Workflow is already used for scheduled Instagram publishing; do not replace or duplicate it accidentally.
- The repository's existing `post_releases.py` is a release-page generator. It is unrelated and must not be repurposed or modified for this migration.
- No D1 schema changes or SQL migrations are part of this migration.

## Important Facebook Story media constraint

The current Facebook Story implementation starts a resumable upload, downloads the R2 video into Worker memory with `arrayBuffer()`, and sends the bytes to Meta's upload URL. Instagram Story publishing already uses the R2 video URL in its media container request.

Do not assume the Facebook Story upload can be converted to URL-only upload: the current `video_stories` resumable-upload flow is not the same as the Page Videos `file_url` flow. Before replacing the current transfer path, prove one of these approaches against the actual Page Story endpoint:

- Meta can fetch the R2 URL directly for this Story upload flow; or
- GitHub Actions streams the bytes to a Worker endpoint and the Worker streams them onward to Meta without buffering the full file.

The second option keeps Meta API calls in Cloudflare but still makes the Worker a streaming relay. Measure it with a real test video before removing the existing path.

## Migration stages

1. **Inventory and contract:** map every current scheduled task and existing KV key; define authenticated Worker endpoints and response schemas.
2. **Python orchestrator:** implement D1/R2 discovery, milestone logic, per-platform task state, bounded concurrency, retries, and structured logs.
3. **Worker publishing API:** split existing Meta operations into authenticated single-task endpoints while retaining current Graph API code and credentials.
4. **Actions workflow:** add manual dispatch for controlled testing; add concurrency protection and secret/config validation.
5. **Dry-run parity:** compare Python's pending-task decisions with the existing Worker decisions without publishing.
6. **Controlled live test:** test one release and one platform at a time; verify Meta results and KV idempotency.
7. **Cutover:** switch the Worker cron from `due()` to the Actions dispatcher only after parity and live tests pass.
8. **Cleanup:** remove obsolete orchestration code only after the Actions workflow is proven stable. Keep the Worker as the Meta API service and cron dispatcher.

## Secrets (names to finalize during implementation)

- Cloudflare Worker: GitHub API token with only the repository Actions permissions needed to inspect runs and dispatch the workflow; existing Meta secrets remain here.
- GitHub Actions: Worker base URL and the existing Worker admin secret for authenticated publishing requests; Cloudflare read access only if Python reads D1/R2 directly.
- Never commit secret values or expose Meta tokens to GitHub Actions.

## Non-goals

- No changes to release dates or D1 data.
- No SQL migrations.
- No changes to the existing release-page generator.
- No deletion of the deployed Worker during preparation.
- No live publishing from migration tests unless explicitly enabled for the controlled live-test stage.
