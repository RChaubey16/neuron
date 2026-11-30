<img src="apps/web/app/icon.svg" width="56" height="56" alt="Neuron logo">

# Neuron

A notification system: an email API with a queue-backed worker and a dashboard. SMS comes in phase 2.

The plan, decisions and build order are in [`docs/neuron-phase-1-plan.md`](docs/neuron-phase-1-plan.md), and where the build stands is in [`PROGRESS.md`](PROGRESS.md).

Running in production at https://api.neuron.ruturaj.xyz (API) and https://neuron.ruturaj.xyz (dashboard).

## Repo layout

| Path                 | What it is                                                         |
| -------------------- | ------------------------------------------------------------------ |
| `apps/api`           | HTTP API (NestJS)                                                  |
| `apps/web`           | Dashboard (Next.js)                                                |
| `packages/core`      | Types and constants shared by the API, worker and dashboard        |
| `packages/db`        | Prisma schema, migrations and client, shared by the API and worker |
| `packages/templates` | Email templates (React Email), used by the API and dashboard       |
| `apps/worker`        | Queue worker (NestJS): sends queued emails and records the result  |
| `tests/e2e`          | End-to-end tests: the built API and worker, driven over HTTP       |

pnpm workspaces link the packages; Turborepo runs tasks across them in dependency order.

## Architecture

```mermaid
flowchart LR
  client["Your app<br/>(API key)"] -- "POST /v1/emails<br/>GET /v1/emails/:id" --> api
  browser["Browser"] -- "pages" --> web["Dashboard<br/>Next.js"]
  browser -. "Google sign-in" .-> api
  web -- "session cookie,<br/>server to server" --> api["API<br/>NestJS"]
  api -- "messages, events, keys,<br/>idempotency keys" --> pg[("Postgres")]
  api -- "send jobs,<br/>rate-limit counters" --> redis[("Redis")]
  redis -- "jobs (BullMQ)" --> worker["Worker<br/>NestJS"]
  worker -- "status and events" --> pg
  worker -- "Resend API in production,<br/>SMTP (Mailpit) locally" --> provider["Email provider"]
  provider --> inbox["Recipient's inbox"]
```

- **API (`apps/api`):** authenticates API keys and dashboard sessions, checks and stores each email (rendering it first when it uses a template), and queues a job for it. It answers `202` as soon as the email is stored and queued, without waiting for it to send. It also applies the rate limits, and runs the Google sign-in.
- **Postgres** is the source of truth: users, API keys (only their hashes), messages with their status, each message's timeline of events, and `Idempotency-Key` records.
- **Redis** holds the BullMQ queues and the rate-limit counters. A job carries only a message ID; the worker loads everything else from Postgres.
- **Worker (`apps/worker`):** takes jobs from the queue, claims the message, sends it through the configured provider, and records the outcome. A failed attempt is retried with backoff unless the error is permanent. An hourly maintenance job deletes expired `Idempotency-Key` records.
- **Dashboard (`apps/web`):** its server calls the API with your session, so the browser only talks to the dashboard, apart from signing in.
- **Shared packages:** the types, queue contract and template variables (`packages/core`), the database (`packages/db`) and the templates (`packages/templates`) are shared, so the apps can't disagree about them.

### An email's life

```mermaid
sequenceDiagram
  autonumber
  participant C as Your app
  participant A as API
  participant P as Postgres
  participant R as Redis
  participant W as Worker
  participant E as Email provider

  C->>A: POST /v1/emails (API key, optional Idempotency-Key)
  A->>A: check the key, rate limits and body, and render the template
  A->>P: store the message (queued) and its "queued" event
  A->>R: add a send job (5 attempts, exponential backoff)
  A-->>C: 202 {id, status: "queued"}
  R->>W: the job
  W->>P: claim the message (sending, attempt + 1)
  W->>E: send
  alt accepted
    W->>P: status sent, "sent" event
  else temporary error, attempts left
    W->>P: stays sending, "attempt_failed" event
    W->>R: retry after 1, 2, 4, then 8 minutes
  else permanent error, or no attempts left
    W->>P: status failed, "failed" event
  end
  C->>A: GET /v1/emails/:id
  A-->>C: status, attempts and timeline
```

The message is stored before its job is queued, so a job never points at a message that doesn't exist. If Redis can't take the job, the API marks the message `failed` and answers `503`, and a retry is safe. Delivery is at least once: if a worker stops after the provider accepted an email but before recording it, the job runs again. Resend's idempotency key (the message ID) stops a second send; with SMTP the email could go out twice.

## Local setup

Requirements: Node 24 or newer, pnpm 12, Docker.

```sh
pnpm install
cp .env.example .env   # then fill in the Google and session values (see below)
pnpm infra:up          # Postgres, Redis and Mailpit; waits until all are healthy
pnpm --filter @neuron/db db:deploy   # apply database migrations
pnpm dev               # API on :4000, dashboard on :3000, and the worker
```

| Service   | Default address                                       |
| --------- | ----------------------------------------------------- |
| API       | http://localhost:4000 (health: `GET /health`)         |
| Worker    | health: http://localhost:4001/health                  |
| Dashboard | http://localhost:3000                                 |
| Postgres  | `localhost:5432`, user/password/db `neuron`           |
| Redis     | `localhost:6379`                                      |
| Mailpit   | SMTP `localhost:1025`, inbox at http://localhost:8025 |

Stop the infrastructure with `pnpm infra:down` (data is kept in Docker volumes).

### Google sign-in

The dashboard signs in with Google, and the API won't start until these are set in `.env`:

1. In Google Cloud Console, go to **APIs & Services > Credentials > Create credentials > OAuth client ID**, type **Web application**.
2. Add `http://localhost:4000/auth/google/callback` as an **Authorized redirect URI**.
3. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
4. Set `SESSION_SECRET` (`openssl rand -base64 48`) and `ALLOWED_EMAILS` (your Google email).

Then open http://localhost:4000/auth/google to sign in.

### Database changes

Edit `packages/db/prisma/schema.prisma`, then create and apply a migration:

```sh
pnpm --filter @neuron/db db:migrate --name describe_the_change
```

## Sending an email

Create an API key in the dashboard (or `POST /api-keys` while signed in), then:

```sh
curl -X POST http://localhost:4000/v1/emails \
  -H "Authorization: Bearer nrn_..." \
  -H "Content-Type: application/json" \
  -d '{"to": "someone@example.com", "subject": "Hello", "html": "<p>Hello!</p>", "text": "Hello!"}'
```

The response is `202 Accepted` with `{"id": "...", "status": "queued"}`: the email is stored and queued, and the worker sends it. Locally it lands in Mailpit (http://localhost:8025, or your `MAILPIT_UI_PORT`).

A message moves from `queued` to `sending` to `sent`, or to `failed` with the reason in `lastError`.

### Retries

The worker makes up to 5 attempts per email, waiting about 1, 2, 4 and then 8 minutes between them (with up to 20% jitter), so the last attempt is about 15 minutes after the first. Between attempts the message stays `sending` and `lastError` holds the latest error. It becomes `failed` when the attempts run out, or straight away for a permanent error:

- **SMTP:** a 5xx reply (e.g. `550 No such user`). 4xx replies, connection errors, timeouts and failed logins are retried.
- **Resend:** 400, 404, 405 and 422 (the request itself is invalid), and 409 `invalid_idempotent_request`. Network errors, timeouts, 401, 403, 429, other 409s and 5xx are retried.

A failed message's job stays in BullMQ's failed set for 7 days; the message stays `failed` in Postgres. Every attempt is recorded as one event, so a message's timeline shows each retry (see below). The policy is in `packages/core` (`EMAIL_SEND_ATTEMPTS`, `EMAIL_RETRY_BACKOFF`).

| Field     | Rules                                      |
| --------- | ------------------------------------------ |
| `to`      | One email address                          |
| `subject` | 1–998 characters, no line breaks           |
| `html`    | Required, up to 512 KiB                    |
| `text`    | Optional plain-text version, up to 256 KiB |

The sender is always `EMAIL_FROM`. Unknown fields (including `from`) are rejected with `400`. If the queue is unavailable the API answers `503` and the email is not sent; retrying is safe.

### Templates

Instead of `subject` and `html`, send a `templateId` and its `variables`. The API checks the variables, builds the email from a [React Email](https://react.email) template in `packages/templates`, and stores the result, so the message holds exactly what is sent:

```sh
curl -X POST http://localhost:4000/v1/emails \
  -H "Authorization: Bearer nrn_..." \
  -H "Content-Type: application/json" \
  -d '{"to": "ada@example.com", "templateId": "verification-code", "variables": {"productName": "Acme", "code": "482913", "expiresInMinutes": 10}}'
```

| `templateId`        | Variables (required in bold)                                             | Subject                              |
| ------------------- | ------------------------------------------------------------------------ | ------------------------------------ |
| `welcome`           | **`productName`**, **`name`**, `actionUrl`                               | Welcome to {productName}             |
| `password-reset`    | **`productName`**, **`resetUrl`**, `name`, `expiresInMinutes`            | Reset your {productName} password    |
| `verification-code` | **`productName`**, **`code`**, `expiresInMinutes`                        | Your {productName} verification code |
| `notification`      | **`productName`**, **`heading`**, **`body`**, `actionUrl`, `actionLabel` | {heading}                            |

- **Text** variables are trimmed and length-checked (`name` and `productName` up to 100 characters, `heading` 200, `body` 5,000, `actionLabel` 50). A blank line in `body` starts a new paragraph.
- **URLs** (`actionUrl`, `resetUrl`) must be `http` or `https`, up to 2,048 characters.
- **`code`** is 4 to 12 letters or digits. It's left out of the subject, so it doesn't show on lock screens.
- **`expiresInMinutes`** is a whole number from 1 to 10,080 (7 days), written in words in the email ("1 hour").
- Every variable is escaped, so text can't add HTML to the email.
- `subject` is optional with a template and replaces the template's. `html` and `text` can't be sent with a template: it builds both.
- Unknown templates, unknown or missing variables and values of the wrong kind are rejected with `400`, listing every problem. A rejected request doesn't count towards the daily email limit.

The variables' types and checks live in `packages/core` (`TEMPLATE_VARIABLES`, `checkTemplateVariables`), shared with the dashboard.

### Safe retries with `Idempotency-Key`

Send an `Idempotency-Key` header (1–255 printable ASCII characters with no spaces, such as a UUID) to make a request safe to retry after a timeout or network error:

```sh
curl -X POST http://localhost:4000/v1/emails \
  -H "Authorization: Bearer nrn_..." \
  -H "Idempotency-Key: 0194f7a2-5b3c-7d4e-8f90-123456789abc" \
  -H "Content-Type: application/json" \
  -d '{"to": "someone@example.com", "subject": "Hello", "html": "<p>Hello!</p>"}'
```

- The same key with the same body, within 24 hours, gets the first response back (the same message ID) with `Idempotent-Replayed: true`, and no second email is sent. This holds for requests that arrive at the same time too.
- The same key with a different body is rejected with `422`.
- Keys are separate per API key. After 24 hours a key can be used again.
- If the first request got a `503`, the key isn't kept, so retrying with it sends the email.

## Checking an email's status

```sh
curl http://localhost:4000/v1/emails/<id> -H "Authorization: Bearer nrn_..."
```

Returns `id`, `status`, `from`, `to`, `subject`, `attempts`, `providerMessageId`, `lastError`, `createdAt`, `sentAt` (not the body) and `events`, the message's timeline, oldest first. Each event has a `type`, the `attempt` it's about (0 before any attempt), an `error` for failures, and `createdAt`:

| Type             | When                                                                               |
| ---------------- | ---------------------------------------------------------------------------------- |
| `queued`         | The API accepted the message                                                       |
| `attempt_failed` | An attempt failed and will be retried                                              |
| `sent`           | The provider accepted the email                                                    |
| `failed`         | The message won't be sent: attempts ran out, a permanent error, or queueing failed |

Messages accepted before step 7 have no events. Any of the user's API keys can read the user's messages. Another user's message, or an unknown ID, is `404`; an ID that isn't a UUID is `400`.

## Dashboard

Sign in with Google at http://localhost:3000 (https://neuron.ruturaj.xyz in production). The navigation is in a sidebar on the left (a menu button opens it on small screens), with the theme switch (System, Light or Dark, remembered in a cookie) and your account at the bottom. Times are shown in IST.

- **Messages:** every email your keys sent, newest first, filtered by status and paged. Each message shows its details, its timeline of attempts with their errors, and the email itself in a sandboxed frame (scripts and forms are blocked, so any HTML is safe to view).
- **API keys:** create a key (the full key is shown once, with a copy button), see when each was last used, and revoke one in two steps.
- **Templates:** each template's variables, an example request, and a preview rendered with example variables.

The dashboard's server calls the API and forwards your session cookie, so the browser never calls the API directly except to sign in. The API gives it two routes of its own, both signed-in only: `GET /messages` (`?status=`, `?limit=` up to 100, and `?before=<id>` from `nextCursor` for the next page) and `GET /messages/:id`. Requests that change something with a session (`POST /api-keys`, `DELETE /api-keys/:id`) also need the `X-Neuron-Dashboard: 1` header, which protects them from cross-site requests.

## Rate limits

| Limit                   | Default         | Counts                                                                           |
| ----------------------- | --------------- | -------------------------------------------------------------------------------- |
| Requests per API key    | 60 per minute   | Every request with a valid key, over a sliding minute                            |
| Emails per user         | 500 per UTC day | New emails across all of a user's keys. Replays and refused requests don't count |
| Requests per IP         | 300 per minute  | Every request except `GET /health`, signed in or not                             |
| Invalid API keys per IP | 20 per minute   | Requests whose key is malformed, unknown or revoked. A missing key doesn't count |

Over a limit, the API answers `429 Too Many Requests` with `Retry-After` (seconds to wait). Responses also carry `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` (seconds until a request frees up): for the API key's limit on `/v1` routes, and for the IP's limit elsewhere. A 429 carries the headers of the limit that refused it.

- An IP over the invalid-key limit is refused even with a valid key, until its failures are a minute old.
- The daily email limit starts again at 00:00 UTC, when Resend's daily quota resets. Set `RATE_LIMIT_EMAILS_PER_DAY` to your Resend plan's daily limit. A replay of an `Idempotency-Key` is still answered once the limit is reached, since it sends nothing new.
- The limits are counted in Redis. If Redis can't be reached, requests are let through rather than refused.

Each limit is set by an environment variable (`RATE_LIMIT_API_KEY_PER_MINUTE`, `RATE_LIMIT_EMAILS_PER_DAY`, `RATE_LIMIT_IP_PER_MINUTE`, `RATE_LIMIT_FAILED_AUTH_PER_MINUTE`); see `.env.example`. Behind a proxy, set `TRUST_PROXY_HOPS` so the per-IP limits see the client's IP, not the proxy's.

## Tests

Every package has its own tests, written with each feature, and one end-to-end suite covers the whole system. `pnpm check` runs all of them, and CI runs `pnpm check` on every pull request, against the same Postgres, Redis and Mailpit as `pnpm infra:up`.

| Package              | What the tests cover                                                                                                                                                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api`           | Every route through the real HTTP pipeline, against a real Postgres and Redis: sign-in, API keys, sending, templates, idempotency, rate limits, the message log, CSRF                                                      |
| `apps/worker`        | Sending through the real queue to Mailpit and to fake providers: retries, backoff, permanent errors, events, the cleanup job, shutdown and health                                                                          |
| `packages/core`      | Template variable checks and message status rules                                                                                                                                                                          |
| `packages/templates` | Rendering every template: subjects, optional parts, escaping                                                                                                                                                               |
| `apps/web`           | The dashboard's API client, settings, formatting and components                                                                                                                                                            |
| `tests/e2e`          | The built API and worker as separate processes, sharing a database and queue, delivering over real SMTP to a fake server: sending, templates, a bounced email, idempotency, rate-limit headers, and the dashboard's routes |

The end-to-end suite needs a build first (`pnpm build`; `pnpm check` builds it). It uses its own database (`neuron_e2e_test`), Redis database (3) and free ports, so it runs alongside the other suites.

`pnpm test:coverage` reports test coverage for each package (in `coverage/`).

## Deploying

Production runs on a VPS with Coolify: one Docker image per app (`apps/*/Dockerfile`, built from the repo root with `turbo prune`), described in [`docker-compose.prod.yml`](docker-compose.prod.yml), with Coolify-managed Postgres and Redis and Resend sending the email. The step-by-step setup is in [`docs/deploy.md`](docs/deploy.md).

To build and run an image locally:

```sh
docker build -f apps/api/Dockerfile -t neuron-api .   # or apps/worker, apps/web
```

## Scripts

Run from the repo root:

| Script               | Does                                                                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`           | Runs every app in watch mode                                                                                                      |
| `pnpm build`         | Builds every package                                                                                                              |
| `pnpm lint`          | ESLint                                                                                                                            |
| `pnpm typecheck`     | TypeScript, no output                                                                                                             |
| `pnpm test`          | Vitest. API and worker tests need `pnpm infra:up`: they use their own test databases, and the worker's send real email to Mailpit |
| `pnpm test:coverage` | Every package's tests, with a coverage report                                                                                     |
| `pnpm format`        | Prettier, writes changes                                                                                                          |
| `pnpm check`         | Format check, lint, typecheck and tests: run before committing                                                                    |
