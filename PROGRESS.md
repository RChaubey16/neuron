# Progress

Where Neuron's build stands, so work can be picked up at any time. The plan and its decisions are in [`docs/neuron-phase-1-plan.md`](docs/neuron-phase-1-plan.md); the workflow rules are in [`CLAUDE.md`](CLAUDE.md).

**Last updated:** 2026-11-29
**Now:** steps 1–7 are merged and live at https://neuron.ruturaj.xyz (dashboard placeholder) and https://api.neuron.ruturaj.xyz. Steps 6 and 7 were checked in production on 2026-11-29, including retries through Resend, and email now goes out from the verified domain. CI runs on every PR and `main` is protected. Step 8 is in review ([PR #12](https://github.com/RChaubey16/neuron/pull/12)).

## Build order

| #   | Feature                                               | Status      | PR                                                                                                       |
| --- | ----------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------- |
| 1   | Monorepo, Turborepo, Docker Compose                   | Merged      | [#1](https://github.com/RChaubey16/neuron/pull/1)                                                        |
| 2   | Prisma schema, Google sign-in, API key auth           | Merged      | [#2](https://github.com/RChaubey16/neuron/pull/2)                                                        |
| 3   | `POST /v1/emails` queues messages                     | Merged      | [#3](https://github.com/RChaubey16/neuron/pull/3)                                                        |
| 4   | Worker sends through Mailpit and updates status       | Merged      | [#4](https://github.com/RChaubey16/neuron/pull/4)                                                        |
| 5   | Resend provider, Dockerfiles, first deploy to Coolify | Merged      | [#5](https://github.com/RChaubey16/neuron/pull/5), fix [#6](https://github.com/RChaubey16/neuron/pull/6) |
| 6   | `GET /v1/emails/:id` and idempotency                  | Merged      | [#9](https://github.com/RChaubey16/neuron/pull/9)                                                        |
| 7   | Retries, backoff, dead-letter state, message events   | Merged      | [#10](https://github.com/RChaubey16/neuron/pull/10)                                                      |
| 8   | Rate limiting                                         | In review   |                                                                                                          |
| 9   | React Email templates with typed variables            | Not started |                                                                                                          |
| 10  | Next.js dashboard                                     | Not started |                                                                                                          |
| 11  | README with architecture diagram, test gaps           | Not started |                                                                                                          |

Branch names and commit messages for each step are in the plan's build order. Fixes and doc updates between steps get their own `fix/…` or `docs/…` branch and PR.

## What works today

- **Monorepo:** pnpm workspaces and Turborepo. `pnpm check` runs format, lint, typecheck and tests across `apps/api`, `apps/worker`, `apps/web`, `packages/core` and `packages/db`.
- **Local stack:** Docker Compose with Postgres 19, Redis 8 and Mailpit, bound to localhost.
- **Google sign-in:** tested end to end with a real Google account. Sessions are a 7-day JWT cookie. `ALLOWED_EMAILS` is checked on every request.
- **API keys:** create, list and revoke from the dashboard API. Keys are stored as a SHA-256 hash and a display prefix. `GET /v1/me` checks a key.
- **Sending:** `POST /v1/emails` stores the message and queues a job, and answers 503 quickly if Redis is down.
- **Status:** `GET /v1/emails/:id` returns a message's status, attempts, provider ID, last error, timestamps and its timeline of events (not the body). Any of the user's API keys can read it; another user's message is a 404, like an unknown ID.
- **Retries:** up to 5 attempts per email with exponential backoff (1, 2, 4, 8 minutes, up to 20% jitter), from `EMAIL_SEND_ATTEMPTS` and `EMAIL_RETRY_BACKOFF` in `packages/core`. Between attempts the message stays `sending`; it becomes `failed` when attempts run out or the error is permanent (an SMTP 5xx, or Resend 400/404/405/422 and 409 `invalid_idempotent_request`), and its job goes to BullMQ's failed set (kept 7 days). Tested through the real queue with fast retries, and locally with the real backoff: with Mailpit stopped, attempt 1 failed and attempt 2 sent the email 59 seconds later.
- **Message events:** `message_events` records `queued` (API), one of `attempt_failed`, `sent` or `failed` per attempt (worker), and `failed` when the API can't queue a message. Status changes and their events are written in one transaction.
- **Rate limits:** per API key (60 per sliding minute), per user (500 emails per UTC day, across their keys), per IP (300 per minute, every route but `/health`) and per IP for invalid API keys (20 per minute; over it, the IP is refused even with a valid key). Counted in Redis with Lua scripts, so they hold across restarts and API instances. 429 with `Retry-After`, and `RateLimit-*` headers on every response. Replays and requests refused with 422 or 503 don't use up the daily quota. If Redis can't be reached, requests are let through. Each limit and `TRUST_PROXY_HOPS` are environment variables. Tested end to end against real Redis, and with the built API: the 61st request in a minute got 429, and the limit still held after a restart.
- **Idempotency:** an `Idempotency-Key` header on `POST /v1/emails` is remembered for 24 hours per API key (`idempotency_keys` table). The same key and body returns the first message ID with `Idempotent-Replayed: true`, including for simultaneous requests; a different body gets 422. A request that got 503 releases its key. The worker deletes expired keys hourly (a BullMQ job scheduler on the `maintenance` queue), and the API ignores them in the meantime.
- **Worker:** `apps/worker` takes jobs from the queue and sends through SMTP (Mailpit locally) or Resend, then records `sent` with the provider's ID. It skips messages that aren't `queued` or `sending`, sends emails queued while it was down as soon as it starts, and finishes in-flight jobs on SIGTERM. Tested end to end with real API → Redis → worker → Mailpit.
- **Resend:** `EMAIL_PROVIDER=resend` sends through the Resend API with the message ID as the idempotency key, a 30-second timeout, and errors that carry Resend's status and code. Tested against a fake Resend API, and in production: a real email was `sent` on the first attempt in 0.45 s and arrived. In production a retry reuses the message's idempotency key and still sends: on 2026-11-29 a message refused three times (403, domain not verified) was sent on attempt 4 once the domain was verified.
- **Docker:** one image per app (`apps/*/Dockerfile`, Node 24 Alpine, `turbo prune`, non-root, with a `HEALTHCHECK`). The API image runs `prisma migrate deploy` before starting. Tested locally: all three containers healthy, migrations applied to an empty database, an email sent through the API and worker containers to Mailpit, and a clean worker stop with jobs in flight.
- **Deploy files:** `docker-compose.prod.yml` for Coolify and the setup guide in `docs/deploy.md`.
- **Production:** deployed on Coolify with Coolify-managed Postgres and Redis. Checked on 2026-11-27: all three containers healthy after a redeploy, `api` and `worker` on the `coolify` network, Let's Encrypt certificates on both domains, `GET /health` ok, migrations applied, Google sign-in, API key auth, a real email through Resend received, and a revoked key rejected with 401. Checked again on 2026-11-29 after steps 6 and 7 deployed: the `add_idempotency_keys` and `add_message_events` migrations applied, all three containers healthy, the hourly cleanup scheduled in Redis with its runs completed, an email with an `Idempotency-Key` sent once (the replay returned the same ID with `Idempotent-Replayed: true`, a different body got 422), and `GET /v1/emails/:id` returned the timeline. Sender: `Neuron <noreply@neuron.ruturaj.xyz>` since 2026-11-29.
- **CI:** `.github/workflows/ci.yml` runs on every PR to `main` and every push to `main`. Three jobs: `pnpm check` and `pnpm build` against the Docker Compose services; a check that the Prisma migrations match `schema.prisma` (`pnpm --filter @neuron/db db:check-migrations`, which needs `SHADOW_DATABASE_URL` pointing at an empty database it can wipe); and a build of each app's Docker image, not pushed.
- **Health:** `GET /health` on the API checks Postgres and Redis; the worker's `GET /health` (port 4001, internal) also checks that the BullMQ worker is running.

## Carried forward

Things earlier steps left for later steps. Tick them off as they're handled.

- [x] **Step 4:** the worker must skip any message that isn't `queued` or `sending`. A job can exist for a message the API already marked `failed` (Redis accepted the job after the API's 5-second timeout).
- [x] **Step 4:** the worker needs `ioredis` and `@neuron/db`, as the API does. Queue name, job name and payload type are in `packages/core` (`EMAIL_QUEUE`, `SEND_EMAIL_JOB`, `SendEmailJobData`).
- [x] **Step 5:** `ResendProvider` implements `EmailProvider` in `apps/worker/src/email/`; add `resend` to `EmailProviderName` and the factory in `email.module.ts`.
- [x] **Step 5:** the worker has no HTTP server, but the plan wants a health check Coolify can use. Decide how (e.g. a tiny health endpoint, or a Docker `HEALTHCHECK` command).
- [x] **Step 5:** give the worker container a stop grace period (`stop_grace_period: 60s`), so it can finish in-flight emails after SIGTERM.
- [x] **Step 5:** use Node 24 in the Docker images. Prisma 7 warns that Node 26 isn't supported.
- [x] **Deploy:** first deploy to Coolify (2026-11-27). The API applied its migrations and all three containers are healthy, after joining the API and worker to the `coolify` network ([PR #6](https://github.com/RChaubey16/neuron/pull/6)).
- [x] **Deploy:** after PR #6, a redeploy kept `api` and `worker` on the `coolify` network. Sign-in, API key auth and a real Resend send all work in production (2026-11-27).
- [x] **Step 5:** run `prisma migrate deploy` when the API container starts.
- [x] **CI:** after PR #8 merges, protect `main` in GitHub (Settings > Branches): require a PR and the five CI checks (`Format, lint, typecheck, test, build`, `Migrations match the Prisma schema`, `Docker image (api)`, `(worker)`, `(web)`) to pass before merging. Done with `gh` on 2026-11-29, with the branch up to date, resolved comment threads, and admins included.
- [ ] **CI:** Coolify redeploys on every push to `main` (seen for PRs #9 and #10 on 2026-11-29, about 5 minutes after each merge), without waiting for CI. Switch it to a deploy webhook that CI calls only after `main` passes, and add a `GET /health` smoke check after the deploy.
- [x] **Step 7:** today a failed send marks the message `failed` at once and the job isn't retried. Step 7 keeps the message in `sending` between attempts, marks it `failed` only when retries run out or the error is permanent (e.g. SMTP 5xx), and records each attempt in `message_events`. Done in PR #10.
- [x] **Step 7:** delivery is at-least-once. If a worker dies after the provider accepted an email but before the status update, BullMQ re-runs the stalled job and the email is sent twice. With Resend this is now handled for 24 hours by the idempotency key; SMTP has no equivalent. `ResendApiError` carries `statusCode` and `code` for telling permanent errors (most 4xx) from retryable ones (429, 5xx, timeouts). Step 7 uses them to classify errors; a retry reuses the message's Resend idempotency key, so a retry after an attempt Resend actually accepted doesn't send twice. SMTP still has no equivalent, so a crash between the SMTP server accepting an email and the `sent` update can still send it twice.
- [x] **Deploy (steps 6 and 7):** after PR #10 merges and deploys, check production: the two new migrations applied, an email with an `Idempotency-Key` and its replay, `GET /v1/emails/:id` with events, and the maintenance cleanup running. Done on 2026-11-29 (see "Production" above).
- [x] **Step 7:** confirm the worker stops cleanly in production. On the redeploy of 2026-11-27 it got SIGTERM and exited within a second with code 143 (not killed at the end of the grace period), but its logs were removed with the container, so `Worker stopped (SIGTERM)` wasn't seen. Follow its logs during a redeploy (`docker logs -f <worker>` on the server), ideally with emails in flight, since retries depend on it. Confirmed on 2026-11-29: followed during the step 7 deploy, the old worker logged `Worker stopped (SIGTERM): jobs in progress finished`.
- [x] **Resend:** production's `EMAIL_FROM` was `onboarding@resend.dev`, Resend's test sender, and `neuron.ruturaj.xyz` had no Resend DNS records, so it wasn't verified (the earlier note here said it was). On 2026-11-29 the user set `EMAIL_FROM=Neuron <noreply@neuron.ruturaj.xyz>` in Coolify and verified the domain in Resend. The first production email on 2026-11-27 was most likely sent from `onboarding@resend.dev`.
- [x] **Step 8:** behind Coolify's proxy, set Express's `trust proxy` so `req.ip` is the client's address, not the proxy's, before limiting per IP. Done with `TRUST_PROXY_HOPS` (default 1 in `docker-compose.prod.yml`).
- [ ] **Deploy (step 8):** after PR #12 deploys, check in production that the per-IP limits see the client's IP, not the proxy's: after a request, `redis-cli --scan --pattern 'ratelimit:ip:*'` should show your public IP, not a `10.x` or `172.x` address. Then check that a `/v1` response carries `RateLimit-*` headers.
- [ ] **Step 9:** add `templateId` and `variables` to `POST /v1/emails` and the `messages` table.
- [ ] **Step 10:** the dashboard needs a `/sign-in` page that handles `?error=<code>` (`access_denied`, `google_error`, `invalid_state`, `invalid_request`, `email_not_verified`, `not_allowed`, `server_error`).
- [ ] **Step 10:** the web image will need the API's URL at build time (`NEXT_PUBLIC_*` values are baked in by `next build`): add a build `ARG` to `apps/web/Dockerfile` and to `docker-compose.prod.yml`.
- [ ] **Step 10:** session-cookie requests rely on `SameSite=Lax` against cross-site requests. Check whether the dashboard's write requests need CSRF protection beyond that.

## Decisions made while building

Changes or additions to the plan, and why. Each is also explained in its PR.

| Step | Decision                                                                                                                   | Why                                                                                                                              |
| ---- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 1    | TypeScript 6.0 and ESLint 9, not 7 and 10                                                                                  | typescript-eslint and `eslint-config-next`'s plugins don't support the newer versions yet                                        |
| 2    | `packages/db` holds the Prisma schema, migrations and client                                                               | Shared by the API and worker; kept out of `packages/core` so the dashboard never bundles it                                      |
| 2    | `google-auth-library` instead of Passport                                                                                  | Passport's Google strategy needs a server-side session store to check the OAuth `state`                                          |
| 2    | Prisma 7.10.1                                                                                                              | npm's `latest` tag points at an 8.0 release candidate                                                                            |
| 2    | API keys hashed with SHA-256, not bcrypt                                                                                   | Keys have 256 bits of entropy; a fast hash allows an indexed lookup per request                                                  |
| 3    | Raw HTML only until step 9; one recipient per message                                                                      | No stub for templates; one clear status per message                                                                              |
| 3    | `ioredis` added alongside BullMQ 6                                                                                         | BullMQ 6 no longer bundles a Redis client                                                                                        |
| 4    | nodemailer 10 with `@types/nodemailer` 8                                                                                   | No types ship with nodemailer 10; its changelog says it keeps the `@types` layout working                                        |
| 4    | Each app's tests get their own Postgres database and Redis DB number                                                       | Turborepo runs the API and worker test suites at the same time                                                                   |
| 4    | A message is claimed with a conditional update (`queued` or `sending` only)                                                | Skips messages already failed or sent, in the same query that counts the attempt                                                 |
| 5    | The worker's health check is a small HTTP server on internal port 4001                                                     | Coolify reads Docker health checks; an HTTP check can also report the BullMQ worker's state                                      |
| 5    | Migrations run in the API container's entrypoint, with the Prisma CLI                                                      | No separate migration service; the CLI adds about 370 MB to the API image                                                        |
| 5    | Resend's idempotency key is the message ID                                                                                 | A re-run job for an email Resend already accepted doesn't send it again (24-hour window)                                         |
| 5    | Only the configured email provider is created                                                                              | No Resend key is needed for SMTP, and no SMTP pool is opened when using Resend                                                   |
| 5    | Health checks report state; they don't restart containers                                                                  | Coolify's docs only say its proxy stops routing to unhealthy containers; crashes restart                                         |
| 5    | `api` and `worker` join Coolify's `coolify` network in the compose file                                                    | Coolify gives each app its own network; the compose file is versioned, a UI setting isn't                                        |
| CI   | CI starts its services with `docker compose up`, not GitHub service containers                                             | Service containers can't pass Redis's `noeviction` flag, and CI runs the same versions as local                                  |
| CI   | The Docker image builds run on every PR, not only when Dockerfiles change                                                  | A required check that is skipped by a path filter never reports, and blocks the merge                                            |
| 6    | `GET /v1/emails/:id` is scoped to the user, not the API key; others get 404                                                | Any of the user's keys can check a message; 404 rather than 403 so IDs can't be probed                                           |
| 6    | Simultaneous requests with one key are settled by the primary key on (`api_key_id`, `key`)                                 | The message and key are inserted in one transaction; the loser rolls back and replays the winner's message                       |
| 6    | Expired keys are ignored by the API, and deleted hourly by the worker                                                      | Cleanup timing never changes behaviour; a BullMQ job scheduler runs once across all workers                                      |
| 6    | A replay returns the original `202` body (status `queued`), plus `Idempotent-Replayed: true`                               | Replays the first response, as the plan says; the current status is what `GET` is for                                            |
| 6    | A request that gets 503 releases its `Idempotency-Key`                                                                     | The client's retry with the same key must send the email, not replay a message that failed                                       |
| 6    | The request hash covers the validated, trimmed fields in a fixed order                                                     | Field order and surrounding spaces in the JSON don't make a retry look like a new request                                        |
| 7    | 5 attempts, exponential backoff from 1 minute with 20% jitter, in `packages/core`                                          | About 15 minutes covers short provider outages; jitter spreads out retries after one; the API sets it when queueing              |
| 7    | Each attempt records exactly one event: `attempt_failed`, `sent` or `failed`                                               | The timeline reads one line per attempt; the last failure is `failed`, not `attempt_failed` plus `failed`                        |
| 7    | Providers throw a `DeliveryError` that says whether the failure is permanent; anything else is retried                     | Classification stays with the provider that knows its errors; retries are bounded, so unknown errors cost a few attempts at most |
| 7    | Resend 401 and 403, and SMTP login failures, are retried                                                                   | They're problems with Neuron's credentials or domain, not the email; a fix within the retry window still gets it sent            |
| 7    | A permanently failed message's job is failed with `UnrecoverableError`                                                     | It lands in BullMQ's failed set at once instead of using up its remaining attempts                                               |
| 7    | Messages from before step 7 get no backfilled events                                                                       | Only a handful exist (one in production); their status and timestamps are still there                                            |
| 8    | Limits are counted in Redis with Lua scripts: a sorted-set log for the per-minute limits, a counter per UTC day for emails | Atomic across API instances; the sliding log is exact, and Redis's clock keeps instances in step                                 |
| 8    | The daily email quota resets at 00:00 UTC, not 24 hours after each email                                                   | Matches Resend's daily quota, which the limit is meant to protect                                                                |
| 8    | An email is counted before it's created and given back on a replay, 422 or 503                                             | Only emails actually queued use the quota; a replay is answered even when the quota is used up                                   |
| 8    | A missing API key doesn't count towards the invalid-key limit                                                              | It can't be a guess; malformed, unknown and revoked keys do count                                                                |
| 8    | If Redis can't be reached, requests are let through                                                                        | Failing closed would turn a Redis outage into a full API outage; sending needs Redis anyway                                      |
| 8    | `/v1` responses carry the API key's `RateLimit-*` headers; other routes carry the IP's                                     | One policy per response, the one a normal client meets first                                                                     |
| 8    | The rate limiter has its own Redis connection, with a 500 ms command timeout and no offline queue                          | A slow or unreachable Redis can't hold requests up; BullMQ's connection keeps its own settings                                   |
| 8    | IPv6 clients are limited per address, not per /64                                                                          | Simple first; grouping by /64 can be added if abuse from rotating IPv6 addresses shows up                                        |

## Picking the work up again

1. Read this file, then the open PR (if any) and its comments.
2. Start the local stack and check it's healthy:
   ```sh
   git checkout main && git pull
   pnpm install
   pnpm infra:up
   pnpm --filter @neuron/db db:deploy
   pnpm check
   ```
3. Continue with the next step in the table, following the cycle in `CLAUDE.md`.

## Machine notes

- Production: Coolify 4.7.9 on the VPS (`ssh root@201.18.193.101` works from this machine). App UUID `lks9fxtgjifo3bieeugjslmm`; containers are named `api-`, `worker-` and `web-lks9fxtgjifo3bieeugjslmm-<timestamp>`. Postgres container `ajs9vapfxdgzjo9h163bavqg` (database and user `postgres`) and Redis `3leobonpttkgrvvn6qak8vjn`, both on the `coolify` network.
- Production domains: dashboard `neuron.ruturaj.xyz`, API `api.neuron.ruturaj.xyz`, Resend sending domain `neuron.ruturaj.xyz`, verified on 2026-11-29 (sender `Neuron <noreply@neuron.ruturaj.xyz>`), `COOKIE_DOMAIN=.neuron.ruturaj.xyz`. DNS records are DNS only.
- Production data so far: one user; three revoked API keys from checks ("deploy check (revoked)", "step 7 production check (revoked)" and "sender check (revoked)"); three sent messages, two of them to Resend's test address `delivered@resend.dev`.
- Coolify redeploys on every push to `main`, about 5 minutes after the merge (2026-11-29).
- Coolify deploys stop the old containers before starting the new ones, so a deploy has a short gap (about 30 seconds on 2026-11-27).
- DDEV's router uses port 8025, so the local `.env` sets `MAILPIT_UI_PORT=8027`. The Mailpit inbox is at http://localhost:8027.
- The worker's exit code after SIGTERM: 0 in local `docker stop`, 143 in production on Coolify and when run through `pnpm` locally. Both are normal; 137 would mean it was killed.
- Chrome blocks pasting into the DevTools console until you type `allow pasting` and press Enter.
- The local `.env` has real Google OAuth credentials and isn't committed. `.env.example` lists every variable.
