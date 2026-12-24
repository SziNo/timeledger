# timeledger-api

The Timeledger backend: Java 25, Spring Boot 4.2, Maven. Everything in this folder is self-contained, so it can be
copied into the platform repository without changes.

## Commands

The first argument decides what the process does (one image, several commands):

| Command         | What                                                                        | Since |
| --------------- | --------------------------------------------------------------------------- | ----- |
| `api` (default) | the web application                                                         | A1a   |
| `migrate`       | applies the database migrations as the owner role, then exits (`0` or `1`)  | A2a   |
| `seed-demo`     | writes the demo tenants into an empty database, then exits (`0`, `1`, `64`) | A2b   |
| anything else   | prints the usage and exits with code `64`                                   | A1a   |

The other operator commands (`create-tenant`, `add-member`) arrive in a later phase. Migrations never run when the API
starts.

## Ports and endpoints

| Port | Path           | What                                                           |
| ---- | -------------- | -------------------------------------------------------------- |
| 8080 | `/api/version` | the running build: `{"version": "0.1.0", "commit": "abc1234"}` |
| 8081 | `/healthz`     | liveness: the process is alive. Never touches the database.    |
| 8081 | `/readyz`      | readiness: `200` when the database answers, `503` otherwise    |
| 8081 | `/metrics`     | Prometheus metrics                                             |

- Health and metrics are only on the management port (8081), never under `/api`, so CloudFront never reaches them.
- `HEAD` on a `GET` route answers like `GET`, without a body.
- Every error is `application/problem+json` (RFC 9457) with a `requestId`, for any `Accept` header. No stack trace
  ever reaches a client.
- The process starts even while the database is down: `/healthz` is `200`, `/readyz` is `503` until the database
  answers.
- On SIGTERM the requests in flight get up to 25 seconds to finish.

## Settings

Only environment variables. A missing or invalid value stops the start with a message that names the variable.

| Variable                     | Required | Default                                   | What                                                             |
| ---------------------------- | -------- | ----------------------------------------- | ---------------------------------------------------------------- |
| `TIMELEDGER_DB_HOST`         | yes      |                                           | database host                                                    |
| `TIMELEDGER_DB_PORT`         | no       | `5432`                                    | database port                                                    |
| `TIMELEDGER_DB_NAME`         | yes      |                                           | database name                                                    |
| `TIMELEDGER_DB_USER`         | yes      |                                           | the **app's** database role (never the owner)                    |
| `TIMELEDGER_DB_PASSWORD`     | yes      |                                           | its password                                                     |
| `TIMELEDGER_DB_SSLMODE`      | no       | `verify-full`                             | `disable`, `require`, `verify-ca`, `verify-full`, ...            |
| `TIMELEDGER_DB_SSLROOTCERT`  | no       | (the driver's default)                    | path of the CA bundle, for example the RDS bundle                |
| `TIMELEDGER_DB_POOLSIZE`     | no       | `10`                                      | connections per process (1-100)                                  |
| `TIMELEDGER_TRUSTED_PROXIES` | no       | private and loopback ranges (IPv4 + IPv6) | CIDR ranges whose `X-Forwarded-For` is believed, comma separated |

`migrate` reads the same `TIMELEDGER_DB_HOST`, `_PORT`, `_NAME`, `_SSLMODE` and `_SSLROOTCERT`, plus:

| Variable                       | Required | What                                                                               |
| ------------------------------ | -------- | ---------------------------------------------------------------------------------- |
| `TIMELEDGER_DB_USER`           | yes      | the app's role, to which the migrations grant their rights (a lower-case SQL name) |
| `TIMELEDGER_DB_OWNER_USER`     | yes      | the owner role, which runs the migrations                                          |
| `TIMELEDGER_DB_OWNER_PASSWORD` | yes      | its password                                                                       |

`migrate` never needs `TIMELEDGER_DB_PASSWORD`, and `api` never needs the owner's settings: give each process only its
own. `seed-demo` is the exception: it is for local and demo databases only, and needs both (the API's settings plus
`TIMELEDGER_DB_OWNER_USER` and `TIMELEDGER_DB_OWNER_PASSWORD`).

Example of the error when settings are missing:

```text
The configuration is not valid:
  TIMELEDGER_DB_HOST: must not be blank
  TIMELEDGER_DB_NAME: must not be blank
  TIMELEDGER_DB_PASSWORD: must not be blank
  TIMELEDGER_DB_USER: must not be blank
```

## The database

PostgreSQL 18, schema `timeledger`, two roles. Details and the reasons: `docs/project-notes.md`, phase A2a.

1. **Once per database**, an administrator of the server (the RDS master user) runs `db/bootstrap.sql` with `psql`.
   It creates the owner role and the app role, the `timeledger` schema (owned by the owner), sets both roles'
   `search_path`, and closes the `public` schema and temporary tables. The names and passwords come from the
   environment, not from the command line:

   ```bash
   TIMELEDGER_DB_USER=timeledger_app TIMELEDGER_DB_PASSWORD=... \
   TIMELEDGER_DB_OWNER_USER=timeledger_owner TIMELEDGER_DB_OWNER_PASSWORD=... \
   psql -v ON_ERROR_STOP=1 -h <host> -U <admin> -d <database> -f db/bootstrap.sql
   ```

2. **On every release**, `migrate` (the same image) applies `src/main/resources/db/migration` as the owner role.
   Several copies at once are safe (Flyway's advisory lock). Migrations are expand/contract: the old version of the
   API keeps running while they run.

**Row-level security** is enabled and forced on every table, so neither the app nor the owner sees a row unless
`app.tenant_id` is set for the transaction. Only `TenantAwareJpaTransactionManager` sets it, from
`TenantContext.runAs(tenantId, ...)`. **A data migration** (an `UPDATE` over existing rows) therefore runs per tenant
through `runAs`, not as a plain Flyway SQL file, which would change 0 rows without an error.

## The demo data

`seed-demo [--anchor-week=YYYY-MM-DD]` writes three invented companies and one quarter (13 weeks) of their time. The
anchor is the Monday of the "current" week; the default is this week in Budapest.

| Tenant                     | Domain                    | People | Admins | Managers | Members | Projects | Rounding |
| -------------------------- | ------------------------- | ------ | ------ | -------- | ------- | -------- | -------- |
| Lindqvale Ltd              | `lindqvale.example.com`   | 8      | 2      | 1        | 5       | 4        | 15 min   |
| Brackenmoor Consulting Ltd | `brackenmoor.example.com` | 25     | 2      | 4        | 19      | 8        | 5 min    |
| Quorrel Engineering Ltd    | `quorrel.example.com`     | 60     | 3      | 8        | 49      | 14       | 6 min    |

- **Deterministic:** the same anchor week gives the same data, byte for byte (the log prints its checksum). The
  tenants' ids depend only on the seed, so a second run with any anchor finds them and stops with exit code `1`.
- **Through the product's own path:** the tenant rows are written as the owner role, everything else as the app role
  inside `TenantContext.runAs`, so the demo data passes row-level security.
- **The weeks:** working days only, without the Hungarian public holidays (24 December is off as a demo
  simplification; bridging Saturdays are left out). Some leave days and overtime weeks. Older weeks are approved, some
  after a rejection; a few recent ones are rejected and still open; last week is submitted; the current week is a
  draft, Monday to Wednesday.

## Logs

JSON, one object per line, on stdout. These names are stable: dashboards and alerts are built on them.

| Field        | In                         | What                                                                        |
| ------------ | -------------------------- | --------------------------------------------------------------------------- |
| `timestamp`  | every log                  | ISO-8601, UTC                                                               |
| `level`      | every log                  | `INFO`, `WARN`, `ERROR`, ...                                                |
| `logger`     | every log                  | the logger's name; the request log is `timeledger.request`                  |
| `message`    | every log                  | the text; the request log's is `request`                                    |
| `requestId`  | every log during a request | from `X-Request-Id` if well formed, else a new UUID; echoed in the response |
| `stackTrace` | errors                     | only in the log, never in an answer                                         |
| `method`     | request log                | the HTTP method                                                             |
| `path`       | request log                | the **route template** (`/api/projects/{id}`), or `UNMATCHED`               |
| `status`     | request log                | the HTTP status                                                             |
| `durationMs` | request log                | the time to answer                                                          |
| `ip`         | request log                | the client's address (see `TIMELEDGER_TRUSTED_PROXIES`)                     |
| `tenant`     | request log                | the tenant's id, never its name (empty until phase A3)                      |

The health and metrics requests on the management port are not in the request log.

## Metrics

The standard Spring Boot and Micrometer metrics, in Prometheus format, with the label `application="timeledger-api"`.
The requests are `http_server_requests_seconds_*`; their `uri` label is the route template
(`uri="/api/projects/{id}"`), never the raw path. A request that matches no route has `uri="NOT_FOUND"` or
`uri="UNKNOWN"` (Micrometer's names).

## The image

```bash
docker buildx build --platform linux/amd64 --load --build-arg GIT_COMMIT=$(git rev-parse --short HEAD) \
  -t timeledger-api apps/api
apps/api/scripts/smoke-test.sh timeledger-api                  # the platform contract, see below
apps/api/scripts/measure-startup.sh timeledger-api 0.5 768m 5  # start time and memory
```

- A `jlink` runtime (Temurin 25.0.5.1, only the modules the app uses) on `gcr.io/distroless/base-debian13`, with a
  Java AOT cache made at build time. Base images are pinned by digest; Dependabot updates them.
- Runs as `10001:10001`; works with a read-only root filesystem and a writable `/tmp`. No shell in the image.
- `ENTRYPOINT` is the JVM with the AOT cache; `CMD` is `api`. Another command: `docker run timeledger-api <command>`.
- **The JVM options are all in `JDK_JAVA_OPTIONS`** (SerialGC, `MaxRAMPercentage=75`, JVM warnings to stderr). The
  AOT training run at build time uses the same variable, so the cache matches the real run. To change an option,
  replace the whole variable (start from the image's value: `docker image inspect`).
- The API formats nothing with a locale: dates are ISO-8601, numbers are plain JSON numbers, and the frontend
  formats them for the user. That is why the runtime has no `jdk.localedata` module. Code that needs a locale must
  use `Locale.ROOT`.

Suggested pod resources (from the measurements in `docs/project-notes.md`, phase A1b): requests `cpu: 500m`,
`memory: 768Mi`; limits `memory: 768Mi`, no CPU limit. `startupProbe` on `/healthz` (port 8081) with
`periodSeconds: 2`, `failureThreshold: 15` (30 s).

### The smoke test

`scripts/smoke-test.sh <image> [expected-commit]` runs the image like the platform would and checks: UID 10001,
read-only root filesystem, the AOT cache really used (`-XX:AOTMode=on`, so the JVM refuses to start otherwise), a TLS
connection to PostgreSQL 18.7 with `sslmode=verify-full` against a CA made for the run (and a refused connection with
a CA that did not sign the server), the database set up with `db/bootstrap.sql` and `migrate` (twice: the second
run has nothing to do), the API as the app role, the ports and endpoints, `HEAD`, problem+json, JSON-only stdout, a stop within
25 s with exit code 143, and exit code 64 for an unknown command. Needs docker, curl, openssl and jq.

## Build and test

Needs JDK 25 (Temurin, see `.sdkmanrc` in the repository root), Docker (for Testcontainers) and `unzip` (the Maven
wrapper checks the checksum of the Maven `.zip`; without `unzip` it would fetch the `.tar.gz`, and the check fails).
Maven comes through the wrapper.

```bash
./mvnw verify          # format check, enforcer, javac -Werror + Error Prone, unit and integration tests
./mvnw spotless:apply  # fix the formatting
./mvnw test            # unit tests only (*Test), no Docker needed
```

- Unit tests are `*Test`; integration tests are `*IT` and run against PostgreSQL 18.7 in Testcontainers (pinned by
  digest in `src/test/java/.../support/TestDatabase.java`).
- The integration tests use real HTTP on the real ports, through the real filters.
- The tenant isolation tests (`RowLevelSecurityIT`, plain JDBC, and `TenantTransactionIT`, the real application
  context) run on a database set up like the platform's: `db/bootstrap.sql`, then the migrations as the owner role.
- Routes used only by the tests live in `src/test` (`TestRoutesController`) and are never in the jar.

## Run locally

```bash
docker run -d --name timeledger-db -e POSTGRES_PASSWORD=dev -p 5432:5432 postgres:18.7
docker cp db/bootstrap.sql timeledger-db:/tmp/bootstrap.sql
docker exec -e TIMELEDGER_DB_USER=timeledger_app -e TIMELEDGER_DB_PASSWORD=dev-app \
  -e TIMELEDGER_DB_OWNER_USER=timeledger_owner -e TIMELEDGER_DB_OWNER_PASSWORD=dev-owner \
  timeledger-db psql -v ON_ERROR_STOP=1 -U postgres -d postgres -f /tmp/bootstrap.sql

export TIMELEDGER_DB_HOST=localhost TIMELEDGER_DB_NAME=postgres TIMELEDGER_DB_SSLMODE=disable
TIMELEDGER_DB_USER=timeledger_app TIMELEDGER_DB_OWNER_USER=timeledger_owner TIMELEDGER_DB_OWNER_PASSWORD=dev-owner \
  ./mvnw -q spring-boot:run -Dspring-boot.run.arguments=migrate
TIMELEDGER_DB_USER=timeledger_app TIMELEDGER_DB_PASSWORD=dev-app TIMELEDGER_DB_OWNER_USER=timeledger_owner \
  TIMELEDGER_DB_OWNER_PASSWORD=dev-owner ./mvnw -q spring-boot:run -Dspring-boot.run.arguments=seed-demo
TIMELEDGER_DB_USER=timeledger_app TIMELEDGER_DB_PASSWORD=dev-app ./mvnw spring-boot:run
curl -s localhost:8080/api/version
curl -s -o /dev/null -w '%{http_code}\n' localhost:8081/readyz
```

The passwords here are for a local throw-away database only. Phase A3 adds a `docker compose` setup.
