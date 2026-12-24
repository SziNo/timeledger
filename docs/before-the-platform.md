# Before the platform

The input for the platform repository: what the platform must do or decide for Timeledger, collected from phases A0 to
A9. Each item says where it came from; the reasons are in `docs/project-notes.md` under that phase.

## The handover

- **Only `apps/` goes over** (`git archive HEAD apps/`). It is self-contained: CI fails if a file under `apps/` refers
  to a path outside it (`.github/scripts/check-apps-self-contained.py`, A9).
- **Dependabot:** this repository's `.github/dependabot.yml` stays here. The platform's own must cover the same folders
  under `apps/`: Maven `apps/api`; Docker `apps/api`, `apps/api/dev/keycloak` and `apps/frontend`; Docker Compose
  `apps`; npm `apps/frontend` and `apps/frontend/tools/openapi`.
- **Pins that Dependabot does not update,** to move by hand: the Playwright image in `apps/scripts/e2e.sh` (the script
  stops if it differs from `@playwright/test`), the PostgreSQL and `httpd` images in `apps/api/scripts/` and
  `apps/scripts/measure-load.sh`; and here, outside `apps/`: actionlint and gitleaks in `ci.yml`.

## The API: image and pods

- **One image, `linux/amd64` only;** pushing it to a registry is the platform's job. The command decides: `api`,
  `migrate`, `create-tenant`, `add-member`, `seed-demo` (the platform contract).
- **Resources (A1b, measured again in A9):** requests `cpu: 500m`, `memory: 768Mi`; limit `memory: 768Mi`; **no CPU
  limit**. The highest working set under load with the real endpoints was 288 MiB (A9; A1b, with `/api/version` only: 199 MiB), 38 % of the limit: it stays at 768 MiB.
- **Security context:** `runAsUser: 10001`, `runAsNonRoot: true`, `readOnlyRootFilesystem: true`,
  `allowPrivilegeEscalation: false`, `capabilities: drop: [ALL]`; `/tmp` as an `emptyDir` (A1b).
- **Probes (A1b, sized again after A9):** `startupProbe` on `/healthz`, port 8081, `periodSeconds: 2`,
  `failureThreshold: 20` (40 s: twice the worst start at 0.5 CPU, 18.0 s of seven runs; median 14.9 s. A1b measured
  13.7 s, before the identity provider and the rest of the app); then liveness on `/healthz` and readiness on
  `/readyz`. Measure the start again on a real node and adjust.
- **The cold start (A8, A9):** a new JVM answers its first requests slowly. After a restart with half a CPU,
  six signed-in requests at once took 1.0–1.1 s (A9); on a fresh stack, with six browsers signing in at the same time,
  up to 5.4 s (A8). Under steady load the second 90 s served about 1.6 times as many requests as the first 90 s: the
  JIT compilers were still working. `/readyz` means "can answer correctly", not "fast". So:
  - **`minReplicas: 2`** (the contract allows 2 to 6): a new pod always joins warm ones, never carries the traffic
    alone;
  - **rolling update `maxSurge: 1`, `maxUnavailable: 0`:** an old pod serves until the new one is ready;
  - **no CPU limit** (above): a starting pod uses the node's spare CPU for the JIT; the local numbers, with a hard half
    CPU, are the worst case;
  - **the HPA on CPU** must not mistake the JIT's work for load: keep Kubernetes' CPU initialization period (5 minutes
    by default) and add a scale-down stabilization window, so warm pods are not removed after a short dip;
  - **a `PodDisruptionBudget`** with `minAvailable: 1`;
  - the probes stay as above. Rejected: holding readiness back until the pod is warm. It needs a guess of "fast
    enough", and real requests need a token;
  - **measure on a real node:** the latency of a new pod's first minute, with `apps/scripts/measure-load.sh` as the
    local reference.
- **Shutdown:** requests in flight get 25 s after SIGTERM (the platform contract), so
  `terminationGracePeriodSeconds: 30`.
- **Ports:** only 8080 behind the load balancer; 8081 (`/healthz`, `/readyz`, `/metrics`) stays inside the cluster.
  Metrics are labelled with route templates (a `ServiceMonitor` or a scrape annotation on 8081).
- **Logs:** JSON on stdout; the request log fields are stable: `logger`, `method`, `path` (template), `status`,
  `durationMs`, `ip`, `tenant` (id only), `requestId`.
- **Configuration** only from environment variables, checked at start (`apps/api/README.md`). On the platform:
  - `TIMELEDGER_DB_*` for RDS (below), `TIMELEDGER_DB_POOLSIZE` (default 10);
  - `TIMELEDGER_AUTH_ISSUER`, `TIMELEDGER_AUTH_JWKS_URI`, `TIMELEDGER_AUTH_CLIENT_ID`, and for Cognito
    `TIMELEDGER_AUTH_CLIENT_CLAIM=client_id` (Cognito's access tokens have no `azp`, A3);
  - `TIMELEDGER_TRUSTED_PROXIES`: the load balancer's subnets, so the client IP is read from `X-Forwarded-For` only
    when it comes from them (the default trusts every private range).

## The database (RDS)

- **PostgreSQL 18.** PostgreSQL 19 came out in November 2026: check whether RDS offers it, then change the one pin in
  `apps/compose.yaml`: the tests, the smoke test and the measurements read it from there (A0, one pin since the last
  app pull request).
- **`api/db/bootstrap.sql` once,** with the RDS master user, as a Terraform step or a one-off job: the two roles and
  the schema. The owner role's password goes only to the `migrate` job, the app role's only to the API (A2a).
- **`migrate` runs as a Job** (or an Argo CD PreSync hook) before the new pods, beside the old ones; migrations never
  run at start, and stay backward compatible (expand/contract).
- **`max_connections` ≥ copies × `TIMELEDGER_DB_POOLSIZE`,** plus the `migrate` job and an administrator (A2a).
- **TLS:** the RDS CA bundle mounted as a file, its path in `TIMELEDGER_DB_SSLROOTCERT`, with
  `TIMELEDGER_DB_SSLMODE=verify-full` (A1b).

## Identity (Cognito)

- **The tenant, `email` and `email_verified` must be in the access token** (A3). Cognito puts custom attributes and
  `email_verified` only into the ID token, unless a **Pre Token Generation trigger, event version 2** adds them. That
  needs the **Essentials** feature plan, billed per monthly active user beyond the free tier: **check the price
  before choosing it** (A3). Rejected: finding the tenant by `sub` in the database, which would need a hole in
  row-level security exactly where the tenant is decided.
- **The tenant attribute must not be writable** by the app client (A3).
- **Refresh token rotation:** check that Cognito rotates them as Keycloak does locally (A6a).
- **The app client:** callback and sign-out URLs on the real domain; code flow with PKCE, no client secret.

## The frontend (S3 and CloudFront)

- **One build for every environment;** each environment serves its own `config.json` (the issuer and the client id).
- **The response headers policy** is made from `headers.json`, which `apps/frontend/scripts/security-headers.mjs`
  writes from `security-headers.json` and the environment's `config.json` (A8). "Override origin" on; attached to
  both behaviours (S3 and `/api/*`). The policy is the same for every build: the build has no inline script, and CI
  fails if it gets one (A8).
- **`connect-src` needs both Cognito origins:** the issuer (`https://cognito-idp.<region>.amazonaws.com`) and the
  hosted UI domain, where the token endpoint is. The generator adds only the issuer's today: add the second, from
  `config.json` or from the discovery document (A8).
- **Path routing:** `/api/*` to the load balancer, everything else to S3. An unknown path outside `/api/` gets
  `index.html` (the app's routes); under `/api/` never.
- **Caching:** `index.html` and `config.json` with `no-cache`; the hashed files (`main-<hash>.js`, `chunk-*`, `media/`)
  may be cached for long.
- **HSTS** is sent without `preload`: decide about `preload` when the domain is known (it is hard to undo, A8).

## Local only: never on the platform

- `apps/compose.yaml`, Keycloak's `start-dev`, the demo realm and every password in them are local demo values.
- `seed-demo` writes invented companies: only for a demo environment, never next to real tenants.
