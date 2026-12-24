# timeledger-api

The Timeledger backend: Java 25, Spring Boot 4.2, Maven. Everything in this folder is self-contained, so it can be
copied into the platform repository without changes.

## Commands

The first argument decides what the process does (one image, several commands):

| Command         | What                                      | Since |
| --------------- | ----------------------------------------- | ----- |
| `api` (default) | the web application                       | A1a   |
| anything else   | prints the usage and exits with code `64` | A1a   |

The operator commands (`migrate`, `create-tenant`, `add-member`, `seed-demo`) arrive in later phases.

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
| `TIMELEDGER_TRUSTED_PROXIES` | no       | private and loopback ranges (IPv4 + IPv6) | CIDR ranges whose `X-Forwarded-For` is believed, comma separated |

Example of the error when settings are missing:

```text
The configuration is not valid:
  TIMELEDGER_DB_HOST: must not be blank
  TIMELEDGER_DB_NAME: must not be blank
  TIMELEDGER_DB_PASSWORD: must not be blank
  TIMELEDGER_DB_USER: must not be blank
```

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
a CA that did not sign the server), the ports and endpoints, `HEAD`, problem+json, JSON-only stdout, a stop within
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
- Routes used only by the tests live in `src/test` (`TestRoutesController`) and are never in the jar.

## Run locally

```bash
docker run -d --name timeledger-db -e POSTGRES_PASSWORD=dev -p 5432:5432 postgres:18.7
TIMELEDGER_DB_HOST=localhost TIMELEDGER_DB_NAME=postgres TIMELEDGER_DB_USER=postgres \
TIMELEDGER_DB_PASSWORD=dev TIMELEDGER_DB_SSLMODE=disable ./mvnw spring-boot:run
curl -s localhost:8080/api/version
curl -s -o /dev/null -w '%{http_code}\n' localhost:8081/readyz
```

This uses the database's superuser only because there are no tables and no roles yet; from phase A2a the app connects
with its own role.
