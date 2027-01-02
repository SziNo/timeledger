# Project notes

What was built, why, how it works, and the results, phase by phase. The brief is
[`project-brief.md`](project-brief.md); where these notes and the brief differ, these notes are the later word.

## Decisions made before A0

Before the repository existed, Szino and Claude Code went through section 10 of the brief ("How to start") one topic
at a time. These are the results. Each one names the rejected alternatives.

### Name and versions

- The app is **Timeledger**, the repository `SziNo/timeledger`, public.
- The brief was checked against the versions available in December 2026:
  - **Java 25**: still the latest LTS. Kept.
  - **Spring Boot 4.2.x** instead of "Spring Boot 4": 4.2.0 came out in November 2026, and 4.0 leaves open-source
    support soon.
  - **Angular 22**: the latest major. Angular now ships one major a year; 23 is due in June 2027.
  - **PostgreSQL 18**, although **PostgreSQL 19** came out in November 2026. The tests must use the same major
    version as production, and a new major usually reaches RDS some months after its release. Moving to 19 is on the
    "Before the platform" list, to be checked against RDS then.
- **JDK 25 (Temurin)** is installed locally with SDKMAN. Maven is not installed globally: the Maven wrapper (`mvnw`)
  runs it. CI uses `setup-java` with the same version; the image is built in a multi-stage Docker build.

### Users, tenants and roles (brief 4.2)

- **One user belongs to one tenant.** The token carries one tenant claim. Known limitation: a person who works for
  two companies needs two accounts.
- **Roles nest:** admin can do all a manager can, a manager all a member can. Everyone logs their own time and submits
  their own week.
- **Linking an `add-member` membership to a person.** The operator adds a member by e-mail before the person has ever
  signed in. At the first sign-in the membership is linked to the token's `sub`:
  - the e-mail comparison ignores case;
  - the link is made only once, while the membership's `sub` is empty, and is never overwritten;
  - if the token says `email_verified=false`, the answer is a clear problem+json error, and no user is created
    silently. Otherwise someone could take over a membership with an unverified e-mail address.
  - The demo users in the local Keycloak realm have `emailVerified: true`.
- **Who approves a week.** A timesheet is a whole week of one person, often across several projects led by different
  managers. Three options were compared:
  1. each project lead approves their part, and the week is approved when all parts are (exact, but complex);
  2. **each member has one approver, who decides on the whole week (chosen)**;
  3. any lead of a project in the week may approve the whole week (vague about responsibility).

  The rules of option 2, each with a test:
  - the approver is a manager or an admin of the same tenant;
  - nobody approves their own week (a manager's week is decided by someone else);
  - an admin can always approve (the fallback);
  - if the approver's membership ends, the field is cleared and the week goes to the admins;
  - the approver sees the whole week, including the rows of projects they do not lead, because they decide on the
    whole week.

- **A sole admin's week.** In a tenant with one admin who is also the only manager, nobody can approve that admin's
  week. This stays a **known limitation**, and the UI says so. The UI also warns when an admin saves a change after
  which someone has no possible approver. Every demo tenant has at least two admins or managers. Rejected: letting
  the sole admin approve their own week (a loophole); not asking admins to submit (inconsistent reports).
- **Who sees which report:** a member sees their own hours; a manager sees the projects they lead and the weeks of the
  people they approve; an admin sees everything. One central service applies the scope, with a test per role.

### Features (brief 4.3)

- **Rounding of minutes** happens when an entry is saved, and the rounded value is stored, so what a member sees is
  what is approved. If a tenant changes the rule later, old weeks (and above all approved weeks) are never
  recalculated.
- **The first day of the week** can be changed only until the tenant's first submitted timesheet; after that the field
  is locked and the UI explains why. Rejected: storing the first day on each timesheet and allowing weeks of mixed
  shape (too many edge cases). The **time zone** and the **rounding** can be changed any time: an entry's date is a
  plain `date` with no time, so the time zone only decides which day is "today".
- **Time entry rules:** 1 to 1440 minutes; at most 24 hours in total per day; a date in the future only up to the end
  of the current week; a note of at most 500 characters. "Today" and "the future" follow the tenant's time zone.
  Entries of a submitted or approved week are read-only, unless the week was rejected. Every invalid input gets a
  problem+json answer with errors per field.
- **The 24-hour limit under concurrency.** Two saves at the same moment could each pass the check and together go over
  24 hours. So the week's timesheet row is locked before the check: the first entry of a week creates a `draft`
  timesheet with `INSERT ... ON CONFLICT DO NOTHING`, then every save takes `SELECT ... FOR UPDATE` on it. A test
  runs two saves in parallel and proves they cannot exceed the limit together.
- **A member taken off a project, or an archived project:** the old entries stay visible, but no new entries can be
  made. "Copy last week's rows" skips those projects (the UI says which ones) and never overwrites existing entries.
- **A deactivated member** gets a clear 403 at sign-in; their history stays. Their submitted weeks can still be
  decided by their approver.
- **The audit log is append-only, enforced by the database:** the app role has only `SELECT` and `INSERT` on the audit
  table, no `UPDATE`, `DELETE` or `TRUNCATE`. A test tries all three. The id is an `IDENTITY` column, which needs no
  grant on its sequence (checked on PostgreSQL 18; a `bigserial` column would need `USAGE`).
- **CSV injection:** a text cell (a name, a project, a note) that starts with `=`, `+`, `-`, `@`, a tab or a carriage
  return gets a leading `'`. Numbers and dates are never changed, otherwise a negative number would break. Quoting
  follows RFC 4180, the file starts with a UTF-8 BOM so Excel opens it correctly. The tests cover both kinds of cell.

### The demo data (brief 4.4)

- **Determinism.** `seed-demo --anchor-week=<a Monday>` builds the data around an anchor week; the default is the
  current week. The same seed and the same anchor give a byte-identical result: one seeded `Random`, every loop over a
  sorted collection (never a `HashMap`'s order), and the audit timestamps computed from the anchor, never from
  `now()`. The tests use a fixed anchor and compare a checksum. Rejected: a fixed date range (the demo would look old
  after a few months).
- **Three tenants, 13 weeks** (one quarter, about 12,000 entries):

  | Tenant                     | Domain                    | People | Admins | Managers | Members |
  | -------------------------- | ------------------------- | ------ | ------ | -------- | ------- |
  | Lindqvale Ltd              | `lindqvale.example.com`   | 8      | 2      | 1        | 5       |
  | Brackenmoor Consulting Ltd | `brackenmoor.example.com` | 25     | 2      | 4        | 19      |
  | Quorrel Engineering Ltd    | `quorrel.example.com`     | 60     | 3      | 8        | 49      |

  The company names are invented and checked to resemble no known brand (a web search before A2). "Northwind" was
  rejected: it is the name of Microsoft's sample database. People's names are invented from fixed lists. The tenant
  UUIDs come from the seed.

- **Holidays are the Hungarian public holidays**: 1 January, 15 March, Good Friday, Easter Monday, 1 May, Whit Monday,
  20 August, 23 October, 1 November, 25 and 26 December (Easter and Whitsun computed). **24 December is a day off in
  the generator as a demo simplification, not a legal claim.** The Saturdays that are made working days to bridge a
  holiday are left out: a **known simplification**. There are some overtime weeks and some days of leave.
- **The weeks' states:** most older weeks approved; some rejected, then resubmitted and approved; a few rejected and
  still open; last week submitted and waiting; the current week a draft. The generator writes the matching audit rows.
- **The Keycloak realm is generated** by the same generator (in A3), committed, and a test compares the file with the
  generator's output, so the two cannot drift apart. All demo users share one documented demo password; the README
  names an admin, a manager and a member per tenant. The demo password and the realm import exist only in the local
  compose. The `tenant_id` attribute in Keycloak's user profile can be viewed by the user but **edited only by an
  admin**; otherwise a user could change their own tenant in the account console. A test tries to change it through
  the account API and must fail.
- **`seed-demo` writes only into an empty database**; if the demo tenants exist it stops with a clear error. Locally
  the reset is `docker compose down -v`. Rejected: a `--replace` switch (it would need deletes, which clash with the
  append-only audit log and the split of the database roles).
- **Which role writes.** The tenant rows are written on the operator path (details in A2a); everything else is written
  by the app role through `TenantContext.runAs(tenantId)`, so the seed itself goes through row-level security.

### Stack decisions (brief section 8)

- **Maven with the Maven wrapper.** Maven is more common in the companies Szino applies to, and a `pom.xml` is easy to
  review. Maven has no lock file, so: the Spring Boot BOM at a fixed version, every plugin version written out, and
  the `maven-enforcer-plugin` with `requireJavaVersion`, a ban on version ranges and SNAPSHOT dependencies, and
  `dependencyConvergence`. Rejected: Gradle (a version catalog and dependency locking are stronger, but the Kotlin DSL
  needs more explanation in a review).
- **JPA (Hibernate) for create, read, update, delete; `JdbcClient` with plain SQL for the reports' aggregates**, in the
  same transaction, so row-level security applies to both. A test proves that a `JdbcClient` report runs in the same
  transaction and sees no rows of another tenant. Rejected: jOOQ (its code generation needs a database at build time:
  one more moving part for little gain).
- **Setting the tenant: a custom `JpaTransactionManager`.** In `doBegin()`, right after the transaction starts, on the
  same connection:

  ```sql
  select set_config('app.tenant_id', ?, true)
  ```

  The value comes from a `TenantContext`, which a security filter fills from the verified JWT and clears in a
  `finally` block. Every database access runs in a transaction, so this is the one place. If anything skips it, the
  setting is missing and the policies see **no rows**: a mistake fails closed, not open. The `true` makes the setting
  last only until the end of the transaction, so a connection back in the pool carries nothing.

  - **The trap of the empty string.** Once a session has had `app.tenant_id` set, after the transaction it reads as
    `''`, not `NULL`, and `''::uuid` throws an error. So the policies use
    `NULLIF(current_setting('app.tenant_id', true), '')::uuid`, with both `USING` and `WITH CHECK` (reads, and also
    inserts and updates). A test with a one-connection pool runs a tenant's request, then a query outside a
    transaction: 0 rows, no error.
  - `spring.jpa.open-in-view=false`.
  - Further tests through the real application context: inside a request `current_setting` equals the token's tenant;
    with a one-connection pool a request of tenant A then one of tenant B do not leak; an ArchUnit rule allows
    `set_config` and `app.tenant_id` in one class only.
  - The app's database role is not the owner, not a superuser and has no `BYPASSRLS`; a test reads this from
    `pg_roles`. Flyway runs with the owner role, only in the `migrate` command.
  - The operator commands use the same code through `TenantContext.runAs(tenantId)`.
  - Rejected: a hook when a connection is taken from the pool (the setting would live for the whole session, and if
    the reset failed, it would leak to another tenant's request); a Hibernate interceptor (it does not see the
    `JdbcClient` queries); an aspect on `@Transactional` (skipped by a forgotten annotation or a call inside the same
    class).

- **Tokens in the frontend: in memory, renewed with rotating refresh tokens.** The library is `angular-auth-oidc-client`
  (OpenID certified), with a custom storage that keeps the tokens in memory: no `localStorage`, no `sessionStorage`.
  A short access token (about 5 minutes). At sign-out the refresh token is revoked. The identity provider goes into the
  CSP's `connect-src`. The cost: a page reload loses the tokens and makes a quick redirect to the identity provider,
  which still has a session, so no password is asked. Rejected: `sessionStorage` (survives a reload, but an XSS reads
  it just as well); silent renewal in an iframe (unreliable since browsers block third-party cookies, and it needs
  `frame-src`). **Open point: a backend-for-frontend** (tokens kept by a server component, the browser holds only an
  `httpOnly` cookie) is the most secure next step; it was not chosen because it adds state to the backend and changes
  the "static frontend, JWT at the gateway" design. Whether Cognito supports refresh token rotation is on the "Before
  the platform" list.
- **No API versioning:** the API lives under `/api`, with one client in the same repository and an OpenAPI drift check
  in CI. The frontend (S3) and the backend (EKS) deploy separately, so the rule is **expand/contract**: every change is
  backward compatible with the version still running. The same rule holds for **database migrations**, because
  `migrate` runs while the old pods still serve. Rejected: `/api/v1` (only decoration with one client; it can be added
  later if ever needed).
- **The image: a multi-stage build, the final choice measured in A1.** Four variants are measured for size and start
  time: `eclipse-temurin:25-jre` and a `jlink` runtime on a distroless base, each with and without Java 25's AOT cache.
  - The AOT cache's training run happens during the build, without a database: `-Dspring.context.exit=onRefresh`,
    Flyway off, `hibernate.boot.allow_jdbc_metadata_access=false`, and therefore the dialect and the database version
    given explicitly (for example `jakarta.persistence.database-product-version=18`).
  - The cache is valid only with the same JDK and the same class path.
  - Read-only root filesystem: `/tmp` is writable (an `emptyDir` on the platform). A distroless image has no shell, so
    the probes are HTTP and the operator commands are the image's arguments.
- **The CSP** is measured in a browser in A8. Expected: Angular adds `<style>` elements at run time, and a static S3
  site cannot add a new nonce per request, so probably `style-src 'self' 'unsafe-inline'`; for scripts, Angular's
  `autoCsp` computes hashes.
- **`HEAD` requests** on `GET` routes: Spring MVC answers them like `GET` without a body. This is kept, documented and
  tested, so `curl -I` checks tell the truth.

### Phases (brief section 9, adjusted)

| Phase | What                                                                                                            |
| ----- | --------------------------------------------------------------------------------------------------------------- |
| A0    | the repository, `CLAUDE.md`, the docs, the protection of `main`                                                 |
| A1    | backend skeleton, Dockerfile and the image measurements, minimal CI, required checks in the ruleset, Dependabot |
| A2a   | data model, Flyway, row-level security, the two roles, the isolation tests (in CI with Testcontainers)          |
| A2b   | the generator and `seed-demo`                                                                                   |
| A3    | sign-in, Keycloak in compose, the generated realm, tenant from the token, memberships, roles, 403s              |
| A4a   | projects, **members and tenant settings**, the audit log's API, validation, optimistic locking                  |
| A4b   | time entries, the week view's API, rounding on save, the 24-hour limit, copy last week                          |
| A5a   | submitting, withdrawing, approving and rejecting weeks                                                          |
| A5b   | the reports (per project, person, week; by state) and the CSV export                                            |
| A6a   | the frontend frame, the OIDC login, the menu, **OpenAPI type generation and the drift check**, npm Dependabot   |
| A6b   | the week view; the Maven Wrapper's download cached in CI                                                        |
| A7a   | approvals, reports with a chart and the CSV download, a kind 429; npm refuses a wrong Node                      |
| A7b   | the admin pages (members, projects, settings), the audit log                                                    |
| A8    | the full `docker compose`, the rest of CI, the CSP measured in a browser; browser tests on a fresh database     |
| A9    | wrap-up and the "Before the platform" list                                                                      |

- The backend of the members and tenant settings pages had no phase in the brief; it is in A4, before the frontend
  pages of A7 need it.
- A2 is split in two, so each pull request stays reviewable.
- `apps/compose.yaml` came in A3 (Szino's decision), not A8: the sign-in needs Keycloak. A8 adds the frontend to it.
- CI grows with every phase: each phase adds its own checks. The isolation tests, the heart of the project, run in CI
  from A2a.
- **Dependabot:** this repository is public on its own, so it has its own Dependabot (A1: `maven`, `github-actions`,
  `docker`; A6: `npm`); in the platform repository only `apps/` is copied, and the platform's `dependabot.yml` takes
  over.

### "Before the platform" list, started

Collected here as it grew; **the final list is `docs/before-the-platform.md` (A9)**, the input for the platform
repository. The items below are the record of A0; the final file has them all, grouped.

- PostgreSQL 19: check whether RDS offers it, then move the tests and the compose file together.
- Cognito: does it rotate refresh tokens?
- Cognito: the custom tenant attribute must not be writable by the app client.
- **Cognito: the tenant, `email` and `email_verified` must be in the access token** (A3). The API reads only the access
  token. Cognito puts custom attributes and `email_verified` only into the ID token unless a **Pre Token Generation
  trigger, event version 2** adds them to the access token. Version 2 needs the **Essentials** feature plan (not
  Lite). **Check the price before choosing it:** Essentials is billed per monthly active user, with 10,000 direct
  sign-in users a month free per account or organization (50 for federated users), as AWS's pricing page says on
  2026-12-24; the per-user price after that must be read from the page then. Also set `TIMELEDGER_AUTH_CLIENT_CLAIM`
  to `client_id` (Cognito's access tokens have no `azp`).
  - Rejected alternative: **find the tenant in the database by the token's `sub`.** `members` is behind row-level
    security, and FORCE binds the owner too, so a lookup without a tenant set sees 0 rows. It would need a hole outside
    row-level security (a `SECURITY DEFINER` function, a role with `BYPASSRLS`, or a table without row-level security)
    exactly on the path that decides the tenant. The tenant claim from the provider keeps that path inside the rules.
- Keycloak's `start-dev` in `apps/compose.yaml` is for local use only (in-memory data, HTTP, demo passwords).
- The image's resources, probes and TLS settings: see "A1b: the image", "Before the platform" additions.

## A0: the repository

### What was built

- A git repository with `main` holding one empty commit; everything else arrived through the A0 pull request.
- The brief moved to `docs/project-brief.md` byte for byte, then two formatting faults fixed in a separate commit:
  - in section 4.1 Prettier had turned "Authorization Code + PKCE" into a list item ("Code - PKCE"), because the `+`
    stood at the start of a line;
  - in section 9 one table row had extra padding, so the brief did not pass `prettier --check`.

  The brief is **not** in `.prettierignore`: it stays checked like every other Markdown file.

- `CLAUDE.md`: the standing rules, short, so every session starts with them.
- `.gitignore`, `.gitattributes`, `.editorconfig`, `LICENSE` (MIT), the `README.md` skeleton, and these three docs.
- On GitHub: the public repository, a ruleset on `main`, squash merge only, secret scanning with push protection, and
  Dependabot alerts and security updates.

### Why

- **An empty first commit on `main`.** The repository needs a `main` before a pull request can target it. With only an
  empty commit there, all of A0 is reviewed as a pull request, and nothing reaches `main` directly. Rejected: a first
  commit with all the files (then A0 could not be reviewed).
- **The ruleset already in A0**, right after the first push, so `main` is never unprotected: a pull request is
  required, force pushes and deletion are blocked. The required checks join the ruleset in A1, when CI exists.
- **Squash merge only** keeps `main` one commit per phase. The squash message keeps the list of the branch's commit
  messages, so the note about the brief's fix survives.
- **`.gitignore` with Terraform and kubeconfig patterns**, although neither belongs here: cheap insurance in a public
  repository.

### How it was checked

- `npx --yes prettier@3 --check` on all Markdown and YAML files.
- `gitleaks` over the whole git history, and a search for e-mail addresses (other than the noreply address and
  `example.com`), 12-digit numbers, ARNs, private IP addresses and token-like strings.
- After the setup on GitHub, the security settings were read back through the API.

### Results

The exact exit codes and outputs are in the A0 pull request description.

### The code, with its comments

The brief's fix, before and after (the `+` at a line start is a list marker in Markdown, so Prettier rewrote it):

```text
before (lines 110-112 of the brief):
  Material for the components (propose otherwise if you have a strong reason). The OIDC login with Authorization Code
  - PKCE through a maintained, certified library. API types generated from the backend's OpenAPI document, with a drift
    check in CI.

after: "+ PKCE" no longer starts a line
  Material for the components (propose otherwise if you have a strong reason). The OIDC login with
  Authorization Code + PKCE through a maintained, certified library. API types generated from the backend's OpenAPI
  document, with a drift check in CI.
```

The part of `.gitignore` that protects the public repository:

```gitignore
# Secrets and local settings: only *.example files go into git
.env
.env.*
!*.example
*.pem
*.key

# Infrastructure state (cheap insurance: no Terraform or kubeconfig belongs here)
*.tfvars
*.tfstate
*.tfstate.*
kubeconfig
```

## A1a: the backend skeleton

### What was built

- `apps/api/`: a Spring Boot 4.2.1 application on Java 25, built with the Maven wrapper (Maven 3.9.16). Package
  `io.github.szino.timeledger`.
- `.sdkmanrc` in the repository root (moved to `apps/api/` in A9; `java=25.0.5.1+2-tem`): the same JDK on the developer's machine (`sdk env`) and
  in CI (`setup-java` reads the file).
- One image, several commands: the first argument decides; `api` is the default, anything unknown prints the usage and
  exits with `64`.
- Settings only from `TIMELEDGER_*` environment variables, checked at start, with an error that names the variables.
- The database connection of the app's role. The process starts while the database is down.
- The management port 8081 with `/healthz`, `/readyz` and `/metrics`; nothing of it on 8080.
- JSON logs with our own field names, and one request log line per request.
- The client's address from `X-Forwarded-For`, believed only from trusted proxies.
- Every error as `application/problem+json`, with the request's id.
- `GET /api/version`, the only real route so far.
- Graceful shutdown within 25 seconds.
- CI (`.github/workflows/ci.yml`) with the jobs `backend` and `lint`, and Dependabot for `maven` and
  `github-actions`. The `docker` ecosystem comes in A1b with the Dockerfile.

### Why: the decisions

- **Java 25 support of the build tools.** Error Prone and google-java-format were taken only if they really support Java 25. Proof, not a release note: `Jdk25SyntaxTest` uses syntax that is final only since Java 25 (`import module`,
  JEP 511; a statement before `super()`, JEP 513) and unnamed variables (`_`). javac with `-Werror`, Error Prone 2.54.0
  and google-java-format 2.0.0 all read it in every build. Error Prone needs the `--add-exports` and `--add-opens`
  lines in `apps/api/.mvn/jvm.config`, because it runs inside javac. On the first build Error Prone found a real
  issue (an array inside a record, which compares by reference), so it is not only switched on, it works.
- **Plugin versions.** The Spring Boot parent pins the versions of the plugins it manages; versions are written out for
  the rest (Error Prone, Spotless, google-java-format, `maven-site-plugin`). The enforcer's `requirePluginVersions` rule
  proves that no plugin is left without a fixed version: it failed once, on `maven-site-plugin`, which the parent does
  not manage. Besides: `requireJavaVersion`, `requireMavenVersion`, `requireReleaseDeps`, `banDynamicVersions`,
  `dependencyConvergence`.
- **The Maven wrapper is script-only** (`distributionType=only-script`): there is no `maven-wrapper.jar` in the
  repository at all. `mvnw` downloads Maven and checks it against `distributionSha256Sum` before use. **Deviation
  from the plan:** `wrapperSha256Sum` is the checksum of the wrapper jar; without a jar there is nothing for it to
  check, so it is not set. Rejected: a wrapper with a jar (a binary in a public repository is harder to review).
- **Environment variable names.** Spring turns `timeledger.trusted-proxies` into `TIMELEDGER_TRUSTEDPROXIES` (it drops
  the dash), not `TIMELEDGER_TRUSTED_PROXIES`. To keep the planned name, the setting is a nested record
  (`timeledger.trusted.proxies`). `EnvironmentVariablesTest` binds every documented name through a real system
  environment property source, so a wrong name fails a test.
- **Start without the database.** The pool does not connect at start (`initializationFailTimeout = -1`), and Hibernate
  does not read the database's metadata (`allow_jdbc_metadata_access: false`, the dialect and version given). A short
  connection timeout (3 s) keeps `/readyz` quick when the database is gone. This is also what the AOT training run of
  A1b needs.
- **`sslmode` defaults to `verify-full`**: secure unless a developer turns it off for a local database.
- **The log format is our own formatter**, plugged into Spring Boot's structured logging. Rejected: the built-in
  `logstash` format (it names the field `logger_name`), ECS (`log.logger`), and `logstash-logback-encoder` (one more
  dependency and an XML configuration).
- **The request log filter** runs before everything else except the client address filter, so it also logs requests
  that later filters (Spring Security in A3) refuse. It reads the route template **after** `chain.doFilter`, in the
  `finally` block: the DispatcherServlet sets it only when it picks the handler. The logger's name is
  `timeledger.request`, not the class name, so moving the class does not break a dashboard.
- **No static resources** (`spring.web.resources.add-mappings: false`): otherwise every unknown path would match the
  `/**` resource handler, and the log and metrics would show `/**` instead of a 404.
- **The client address.** If the direct peer is not a trusted proxy, `X-Forwarded-For` is ignored completely. If it is,
  the list is read from the right, and the first address that is not a trusted proxy is the client. Addresses are
  parsed with `InetAddress.ofLiteral`, which never asks DNS. Rejected: Tomcat's `RemoteIpValve` (regular expressions
  instead of CIDR ranges) and Spring's `ForwardedHeaderFilter` (believes every header).
- **Errors.** `ResponseEntityExceptionHandler` covers Spring's standard errors; one more handler turns anything else into
  a plain 500, with the details only in the log. A custom `/error` controller answers the errors that never reach a
  controller, for any `Accept` header.
- **`HEAD`**: Spring MVC answers `HEAD` on every `GET` route, same headers, no body. Kept and tested.
- **Metrics of unmatched requests**: the request log writes `UNMATCHED`; Micrometer's `uri` label is `NOT_FOUND` (for a 404) or `UNKNOWN`. Both names are Micrometer's or ours and documented in `apps/api/README.md`.

### How it works

The route template, read after the request was handled:

```java
} finally {
  // Read only now: the DispatcherServlet sets the pattern when it picks the handler.
  Object pattern = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
  LOG.atInfo()
      .setMessage("request")
      .addKeyValue("method", request.getMethod())
      .addKeyValue("path", pattern instanceof String template ? template : UNMATCHED)
      ...
```

The client address:

```java
if (peerAddress.isEmpty() || !trustedProxies.contains(peerAddress.get())) {
  // The direct peer is not our proxy: its X-Forwarded-For is not worth anything.
  return peer;
}
...
for (String hop : hops.reversed()) { // from the right
  ...
  client = address.get().getHostAddress();
  if (!trustedProxies.contains(address.get())) {
    return client;
  }
}
```

Liveness and readiness on the management port (`application.yaml`):

```yaml
liveness:
  # The process is alive. Never the database: an outage would restart every pod at once.
  include: livenessState
  additional-path: "management:/healthz"
readiness:
  include: readinessState, db
  additional-path: "management:/readyz"
```

### Results

- `./mvnw verify`: exit 0. **20 unit tests and 15 integration tests**, all passing. The integration tests run against
  PostgreSQL 18.7 (Testcontainers, pinned by digest) over real HTTP.
- Two tests were checked by breaking the code on purpose: with `server.shutdown: immediate` the graceful shutdown test
  fails (the request in flight gets no answer); with the route template read from a wrong attribute the request log
  test fails. Both changes were undone.
- The jar started locally against PostgreSQL 18.7: `Started TimeledgerApplication in 2.189 seconds (process running
for 3.681)` on a laptop under WSL 2. The image's start time is measured in A1b.
- After SIGTERM the process exits with code 143 (128 + 15, the normal code for a JVM stopped by SIGTERM).
- CI: see the pull request.

### The code, with its comments

`TimeledgerProperties` (excerpt): every setting, checked at start.

```java
/**
 * Every setting of the application. Each one comes from an environment variable: {@code
 * timeledger.db.host} is {@code TIMELEDGER_DB_HOST}. The values are checked at start; a missing one
 * stops the start with the name of the variable (see {@link MissingSettingsFailureAnalyzer}).
 */
@Validated
@ConfigurationProperties("timeledger")
public record TimeledgerProperties(
    // @DefaultValue: with no TIMELEDGER_DB_* variable at all, an empty Db is still made, so the
    // check below names each missing variable instead of only "db must not be null".
    @Valid @NotNull @DefaultValue Db db,
    @Valid @NotNull @DefaultValue Trusted trusted) {
```

`DataSourceConfig`: the pool that does not need the database to start.

```java
/**
 * The pool does not connect at start ({@code initializationFailTimeout = -1}): the process
 * starts even while the database is down. {@code /healthz} then answers 200 and {@code /readyz}
 * 503, so an outage of the database never stops or restarts the pods.
 */
config.setInitializationFailTimeout(-1);
// A short wait, so /readyz answers quickly when the database is gone.
config.setConnectionTimeout(3_000);
```

## A1b: the image

### What was built

- `apps/api/Dockerfile`: a multi-stage build for `linux/amd64`. A `jlink` runtime made from Temurin 25.0.5.1 runs on
  `gcr.io/distroless/base-debian13`, with a Java AOT cache created at build time. Every base image is pinned by
  digest.
- `apps/api/scripts/smoke-test.sh`: runs the image the way the platform will and checks the platform contract.
- `apps/api/scripts/measure-startup.sh`: measures the start time and memory with a pod's resources.
- CI: a new `image` job (build, then the smoke test) and `shellcheck` in the `lint` job. Dependabot: the `docker`
  ecosystem for the base images.
- Two fixes found by the measurements: `spring.jpa.hibernate.ddl-auto: none`, and the removal of the
  `hibernate.dialect` setting (Hibernate warned that it is not needed).

### The measurements

Measured on a laptop: 16 logical CPUs, 15 GiB RAM, WSL 2, Docker 29.8. Every container ran with the pod's expected
resources: `--memory=768m` and `--cpus=1` (the usual case) or `--cpus=0.5` (the CPU request: what a pod gets on a busy
node). Each value: 5 runs, the median and the worst. "healthz" is the time from `docker run` until `/healthz` answers 200. "Working set" is `memory.current` minus inactive file cache from the container's cgroup, which is what Kubernetes
compares with the memory limit. It was read right after the start, and as the highest value during 30 s of
ApacheBench load (16 parallel clients on `/api/version`).

The variants:

| Variant | Runtime                                              | AOT cache |
| ------- | ---------------------------------------------------- | --------- |
| A       | `eclipse-temurin:25.0.5.1_2-jre-noble`               | no        |
| B       | `eclipse-temurin:25.0.5.1_2-jre-noble`               | yes       |
| C       | `jlink` runtime on `gcr.io/distroless/base-debian13` | no        |
| D       | `jlink` runtime on `gcr.io/distroless/base-debian13` | yes       |

Each was built twice: with `-XX:+UseSerialGC` and with `-XX:+UseG1GC` (the same flag in the training run and at run
time). The variants differ from the final Dockerfile only in the runtime stage (A and B: `FROM` the Temurin JRE
instead of the `jre` and distroless stages), the GC flag in `JDK_JAVA_OPTIONS`, and, for A and C, no `aot` stage and
no `-XX:AOTCache` in the `ENTRYPOINT`.

| Variant  | CPUs | healthz ms (median / worst) | Spring "Started in" ms | Working set MiB (start / load) | Size MB |
| -------- | ---- | --------------------------- | ---------------------- | ------------------------------ | ------- |
| A Serial | 1    | 8490 / 8963                 | 7486 / 7997            | 209 / 236                      | 540     |
| A G1     | 1    | 9066 / 9360                 | 8005 / 8186            | 229 / 263                      | 540     |
| B Serial | 1    | 4987 / 5237                 | 3919 / 4199            | 189 / 207                      | 659     |
| B G1     | 1    | 5457 / 5584                 | 4305 / 4503            | 228 / 265                      | 659     |
| C Serial | 1    | 8769 / 8923                 | 7605 / 7789            | 203 / 229                      | 283     |
| C G1     | 1    | 8695 / 8976                 | 7606 / 7867            | 233 / 269                      | 283     |
| D Serial | 1    | 4962 / 5426                 | 3917 / 4324            | 190 / 201                      | 402     |
| D G1     | 1    | 5205 / 5347                 | 3998 / 4205            | 209 / 227                      | 402     |
| A Serial | 0.5  | 19878 / 20410               | 17603 / 18492          | 207 / 228                      | 540     |
| A G1     | 0.5  | 19631 / 20985               | 17381 / 18355          | 216 / 277                      | 540     |
| B Serial | 0.5  | 8972 / 9477                 | 7293 / 7707            | 170 / 200                      | 659     |
| B G1     | 0.5  | 9532 / 9911                 | 7606 / 7908            | 185 / 217                      | 659     |
| C Serial | 0.5  | 15699 / 16650               | 13689 / 14817          | 218 / 238                      | 283     |
| C G1     | 0.5  | 16424 / 17771               | 14376 / 15885          | 220 / 237                      | 283     |
| D Serial | 0.5  | 9153 / 9197                 | 7401 / 7408            | 171 / 196                      | 402     |
| D G1     | 0.5  | 9088 / 9779                 | 7295 / 7906            | 187 / 221                      | 402     |

The sizes are uncompressed (`docker image inspect`); the AOT cache itself is about 97 MB. The load's throughput
varied between 100 and 900 requests per second from run to run, with no pattern by variant: it is not a comparison of
speed, only a way to make the app work while its memory is read.

The final image (D with SerialGC, after the two fixes), measured again afterwards:

| Database                              | CPUs | healthz ms (median / worst) | Working set MiB (start / load) |
| ------------------------------------- | ---- | --------------------------- | ------------------------------ |
| running                               | 1    | 5216 / 5683                 | 174 / 199                      |
| running                               | 0.5  | 12520 / 13747 (10 runs)     | 166 / 180                      |
| unreachable (the host does not exist) | 1    | 4774 / 5189                 | 174 / 198                      |
| unreachable (the host does not exist) | 0.5  | 11282 / 12559               | 166 / 176                      |

**The numbers drift between sessions.** The same D Serial image measured 9153 ms (median, 0.5 CPU) in the first
session and 10826 ms an hour later, on the same machine. That is why the probe is sized from the worst value of all
the runs of the final image, with a margin of two.

### Why: the decisions

- **D (jlink + distroless + AOT cache) wins.** At 0.5 CPU it starts in about half the time of the variants without the
  cache. It is 257 MB smaller than B, which is just as fast. And it has no shell and no package manager.
  - Without the cache, the jlink runtime (C) is faster than the Temurin JRE (A) at 0.5 CPU. A smaller module image
    may be the reason; this was not investigated, because the cache makes the difference small.
  - Rejected: `gcr.io/distroless/java25-debian13`. It carries Debian's own OpenJDK build, not the Temurin build the
    tests and CI use.
- **SerialGC, set explicitly.** For D, the medians of Serial and G1 are within 0.3 s of each other at both CPU points,
  and Serial's worst case at 0.5 CPU is 0.6 s better. Serial uses 20–60 MiB less memory under load.
  It is also what the JVM picks by itself with less than 2 CPUs. G1 pays off with more CPUs and larger heaps; if
  the CPU request ever goes to 2 or more, measure again.
- **One `ENV JDK_JAVA_OPTIONS` for every JVM option**, read by both the training run and the real run. The first
  version had the options in the `ENTRYPOINT`, and that has two problems. `JDK_JAVA_OPTIONS` is put _before_ the
  command line, so an operator could not change any option set there. And a second GC flag next to the one in the
  `ENTRYPOINT` stops the JVM with "conflicting collector combinations".
- **What the GC has to do with the AOT cache: a correction.** The plan, and Claude Code during the work, said that a
  cache made with one GC cannot be used with another. On this JDK (25.0.5.1) that is **not** true, measured:
  - with the SerialGC cache, `-XX:+UseG1GC -XX:AOTMode=on` starts. The log says `Using AOT-linked classes: true`, and
    the archived heap is "mapped" with a relocation instead of "loaded";
  - the start time with G1 is the same as with Serial;
  - the earlier "Unable to use AOT cache" was caused by a **different class path** (`java -version`, without
    `-jar /app/app.jar`), not by the GC.

  The GC flag stays explicit anyway: it was measured, it keeps the training run and the real run alike, and it does
  not depend on the machine. **What does make the cache unusable**, as tested or as the JVM logs it: another JDK, another
  class path, and different `UseCompressedOops`, `UseCompressedClassPointers` or `UseCompactObjectHeaders` settings.
  With the default `AOTMode=auto` the app then still starts, only with a warning on stderr, at the speed of variant
  C: about twice as slow at 0.5 CPU.

- **The training run** starts the app once during the build, without a database (`-Dspring.context.exit=onRefresh`,
  dummy `TIMELEDGER_DB_*` values). The pool does not connect, so it needs nothing from outside. It runs in a stage built
  `FROM` the final runtime, so the JVM is the same; distroless has no shell, so `RUN` uses the exec form.
- **`spring.jpa.hibernate.ddl-auto: none`** (found by the measurements). Without the database, the start was 2.5 s
  slower: Hibernate's default `ddl-auto` asks the pool for a connection to see whether the database is embedded, and
  that waited for the 3-second connection timeout. A new test (`NoDatabaseAtStartIT`) counts the requests for a
  connection until the app is ready; it was seen failing (1 request) without the setting. Writing `none` out is also
  right for its own sake: Flyway owns the schema. A first guess, `spring.sql.init.mode: never`, made no difference,
  as the test showed, so it was left out.
- **TLS.** The smoke test's PostgreSQL accepts only TLS (`hostssl` in `pg_hba.conf`), with a certificate signed by a CA
  made for each run. The app connects with `sslmode=verify-full`. A second container, with a CA that did not sign the
  server, must stay at `/readyz` 503: it does, so verification really happens. In Java 25 all of TLS, the elliptic
  curves included, is in `java.base`: the `jdk.crypto.ec` module of older JDKs is gone, and none is missing.
- **No `jdk.localedata`.** The API formats nothing with a locale (ISO-8601 dates, plain numbers; the frontend formats
  for the user), and code that needs a locale uses `Locale.ROOT`. Phase A5's CSV export follows this rule, with a test
  that the output does not depend on the default locale.
- **`unzip` in the build stage.** Without `unzip`, `mvnw` quietly downloads the Maven `.tar.gz` instead of the `.zip`,
  and the `.zip`'s checksum fails (safely: the build stops). `mvnw` accepts only a `.zip` URL, so the fix is `unzip` in
  the JDK image.
- **The commit** comes in as `--build-arg GIT_COMMIT` (no `.git` in the build context) and becomes `git.properties`
  and the OCI label `org.opencontainers.image.revision`.
- **No `HEALTHCHECK`**: Kubernetes does not use it, and the image has no `curl`.
- **The tests are not run in the image build**: CI's `backend` job runs them. The static checks (Spotless, Error Prone,
  the enforcer) still run in the build.
- **The measurements are not in CI**: shared runners are too noisy to size a probe on.

### Memory

The highest working set under load of any variant with SerialGC and the cache was 207 MiB (B, 1 CPU); the final image
reached 199 MiB. That is 27 % of the 768 MiB limit, far below the 85 % at which the limit would go up to 1 GiB. The limit stays
at 768 MiB. Two notes: the load only reached `/api/version`, which does not touch the database, and the heap may grow
to 75 % of the limit (576 MiB) before the GC works hard. The measurement is repeated in A9, when the real endpoints
exist.

### The startupProbe

The worst start of the final image at 0.5 CPU was 13.7 s (`/healthz`); twice that is 27.5 s. Suggested:
`startupProbe` on `/healthz`, port 8081, `periodSeconds: 2`, `failureThreshold: 15` (30 s). It is on the "Before the
platform" list.

### How it works

The JVM options, in one place for the training run and the real run (`apps/api/Dockerfile`):

```dockerfile
ENV JDK_JAVA_OPTIONS="-XX:+UseSerialGC -XX:MaxRAMPercentage=75 -XX:+ExitOnOutOfMemoryError -Djava.io.tmpdir=/tmp -Duser.home=/tmp -Xlog:disable -Xlog:all=warning:stderr"

FROM app AS aot
ENV TIMELEDGER_DB_HOST=training.invalid ...
RUN ["/opt/java/openjdk/bin/java", "-XX:AOTCacheOutput=/app/app.aot", "-Dspring.context.exit=onRefresh", "-jar", "/app/app.jar"]
```

The smoke test's proof that the cache is used: it starts the image with its own options plus `-XX:AOTMode=on` (the
JVM refuses to start without a usable cache) and `-Xlog:aot=info:stderr`, and finds:

```text
[0.002s][info][aot] Opened AOT cache /app/app.aot.
[0.059s][info][aot] Using AOT-linked classes: true (static archive: has aot-linked classes)
```

Run against variant C (no cache), the smoke test fails, as it should: `Unable to use AOT cache.`

### Results

- `./mvnw -B clean verify`: exit 0, 20 unit tests and 16 integration tests (one more than A1a:
  `NoDatabaseAtStartIT.startsWithoutAskingForAConnection`).
- `scripts/smoke-test.sh`: 19 checks passed, exit 0.
- `shellcheck`, `actionlint`, `zizmor`, Prettier: see the pull request.

### "Before the platform" additions

In the final list: `docs/before-the-platform.md` (A9).

- Pod resources: requests `cpu: 500m`, `memory: 768Mi`; limits `memory: 768Mi`, no CPU limit.
- `startupProbe`: `/healthz` on 8081, `periodSeconds: 2`, `failureThreshold: 15`. Then liveness on `/healthz` and
  readiness on `/readyz`.
- `/tmp` as an `emptyDir` (the root filesystem is read-only).
- The RDS CA bundle mounted as a file, its path in `TIMELEDGER_DB_SSLROOTCERT`, with `TIMELEDGER_DB_SSLMODE=verify-full`.
- The image is built for `linux/amd64` only.
- Measure the start time again on a real node, and adjust the probe.

### The code, with its comments

The final stage of `apps/api/Dockerfile`:

```dockerfile
FROM app
ARG GIT_COMMIT=""
LABEL org.opencontainers.image.revision="${GIT_COMMIT}" ...
COPY --from=aot /app/app.aot /app/app.aot
USER 10001:10001
EXPOSE 8080 8081
# Exec form: java is PID 1 and gets SIGTERM directly (graceful shutdown).
ENTRYPOINT ["/opt/java/openjdk/bin/java", "-XX:AOTCache=/app/app.aot", "-jar", "/app/app.jar"]
CMD ["api"]
```

The smoke test's TLS check (`apps/api/scripts/smoke-test.sh`):

```bash
# Only TLS connections are allowed, so a plain connection cannot pass by accident.
printf 'local all all trust\nhostssl all all all scram-sha-256\nhost all all all reject\n' >"$certs/pg_hba.conf"
...
ssl_rows=$(docker exec "$db" psql -U postgres -tAc \
  "select count(*) filter (where s.ssl), count(*) filter (where not s.ssl)
     from pg_stat_ssl s join pg_stat_activity a using (pid)
    where a.application_name = 'PostgreSQL JDBC Driver'")
```

## A2a: the data model and tenant isolation

### What was built

- `apps/api/db/bootstrap.sql`: run once per database by the server's administrator (the RDS master user). It creates
  the two roles, the `timeledger` schema owned by the owner role, and both roles' `search_path`. It also closes the
  `public` schema, and limits connecting to the database to the two roles.
- `V1__tenants_and_time.sql`, the first Flyway migration:
  - seven tables: `tenants`, `members`, `projects`, `project_members`, `timesheets`, `time_entries`, `audit_log`;
  - row-level security enabled and forced on all of them, with one policy each;
  - the app role's rights, granted table by table.
- The `migrate` command: Flyway as the owner role, in the same image.
- `TenantContext` (a `ScopedValue`), and `TenantAwareJpaTransactionManager`, the one place that hands the tenant to
  PostgreSQL.
- The isolation tests, at two levels:
  - `RowLevelSecurityIT`: 17 tests, plain JDBC;
  - `TenantTransactionIT`: 7 tests, through the real application context;
  - also `MigrateIT`, `MigrateSettingsTest`, `TenantContextTest`, and `TenantSettingInOnePlaceTest`.
- The smoke test now sets up the database like the platform: the bootstrap, `migrate` twice, and the API as the app
  role. It has 22 checks.

### Why: the decisions

- **The bootstrap is outside Flyway.** The owner role that runs Flyway has no `CREATEROLE`, and never will. So the roles
  and the schema come from a script that the administrator runs once.
  - The names and passwords come from the environment through psql's `\getenv`, never from the command line, where
    other users of the machine could see them.
  - They are the same variables the image reads (`TIMELEDGER_DB_USER`, `TIMELEDGER_DB_OWNER_USER`, ...).
  - A missing variable stops the script with its name; this is tested.
- **A `timeledger` schema; `public` is closed.** `REVOKE ALL ON SCHEMA public FROM PUBLIC`, and both roles have
  `search_path = timeledger`, so the SQL needs no schema names.
  - The database's `CONNECT` and `TEMPORARY` are taken from `PUBLIC` and given back to the two roles as `CONNECT`
    only. As a result, the app role cannot create even a temporary table.
  - Tested: neither role can use a table in `public` that everyone was granted `SELECT` on, because the error is
    about the schema.
- **One `members` table:** the user and their membership are one row, because one user belongs to one tenant.
  `add-member` writes the row with an e-mail address and an empty `sub`; the first sign-in fills in `sub` (A3).
- **Foreign keys include `tenant_id`.** For example, `(tenant_id, project_id)` references `projects (tenant_id, id)`.
  - A row can never point to another tenant's row, even for a role that row-level security does not bind: a
    superuser, the RDS master user.
  - This is a fourth layer next to the policies, the roles and the one place in Java. The test uses the
    administrator; the owner could not even try, because the policy stops it first.
  - `time_entries` points to `(tenant_id, timesheet_id, member_id)`, so an entry always belongs to its timesheet's
    member.
- **States and roles are `text` with a `CHECK`, not a PostgreSQL `ENUM`.** Changing a `CHECK` fits expand/contract;
  removing a value from an `ENUM` does not.
- **`uuidv7()` ids** (new in PostgreSQL 18): ordered by time, so the indexes stay compact. A UUIDv7 contains the moment
  of its creation, and so do the URLs that use it: anyone who sees an id can tell when the row was made. That is
  acceptable here, because creation times of time entries and projects are not secrets. The audit log uses a
  `bigint` `IDENTITY` column, which needs no grant on its sequence.
- **The policy, and its trap.** `tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`, in both
  `USING` and `WITH CHECK`. `NULLIF` is needed because, after a transaction on the same connection, the setting
  reads `''`, and `''::uuid` is an error. Tested: with the `NULLIF` removed, the trap test fails.
- **FORCE binds the owner too: data migrations run per tenant.** Without `app.tenant_id`, the owner sees no row either.
  So a Flyway file such as `UPDATE time_entries SET ...` would change **0 rows, without an error**. A test shows
  exactly this. The rule:
  - a data migration runs per tenant, through `TenantContext.runAs`, as a Java step of an operator command;
  - or, only when it is really needed, through an explicit owner policy (for example
    `CREATE POLICY owner_migration ... TO <owner>`). Such a policy comes in its own pull request, is reviewed, and
    is removed by the next migration.
  - Schema changes (`ALTER TABLE`, `CREATE INDEX`) are not affected.
- **The app role's rights are written out table by table**, not through `ALTER DEFAULT PRIVILEGES`, so a review sees
  each one. No `TRUNCATE`, `REFERENCES` or `TRIGGER` anywhere. `DELETE` is granted only where a feature deletes:

  | Table             | App role                               | Why                                                                         |
  | ----------------- | -------------------------------------- | --------------------------------------------------------------------------- |
  | `tenants`         | `SELECT`, `UPDATE` on 4 columns        | the operator (the owner) creates tenants; the app changes only the settings |
  | `members`         | `SELECT`, `INSERT`, `UPDATE`           | deactivated, never deleted                                                  |
  | `projects`        | `SELECT`, `INSERT`, `UPDATE`           | archived, never deleted                                                     |
  | `project_members` | `SELECT`, `INSERT`, `DELETE`           | an assignment is a pair: added or removed, never changed (see below)        |
  | `timesheets`      | `SELECT`, `INSERT`, `UPDATE`           | they change state, never deleted                                            |
  | `time_entries`    | `SELECT`, `INSERT`, `UPDATE`, `DELETE` | a member deletes their entries in an open week                              |
  | `audit_log`       | `SELECT`, `INSERT`                     | append-only, enforced by the database                                       |
  - The 4 columns of `tenants` are `name`, `time_zone`, `week_start` and `rounding_minutes`. The `id` is not among
    them.
  - `project_members` may be deleted because a time entry points to the project and the member directly, not to
    the assignment. Taking someone off a project therefore leaves their history whole. Rejected: a `removed_at`
    column, which would be one more state for every query to filter.
  - A test compares the whole matrix with `information_schema`: no right more and none fewer.

- **The owner role creates the tenants** (`create-tenant` and `seed-demo`'s tenant rows, A2b), through `runAs`.
  Rejected: `INSERT` on `tenants` for the app role (a wider right that no feature of the app needs).
- **`TenantContext` uses a `ScopedValue`** (final in Java 25, JEP 506), not a `ThreadLocal`.
  - The tenant exists only inside `runAs`. It is gone afterwards, even after an exception, so there is no `finally`
    to forget.
  - Another thread (for example `@Async` work) does not inherit it, and then sees nothing: it fails closed.
  - **New rule:** `runAs` inside a running transaction is refused with an exception. The database learns the tenant
    when a transaction begins, so a new tenant there would reach the Java code but not the database. Tested, and seen
    failing without the check.
- **`migrate` uses Flyway without Spring Boot's auto-configuration.** `flyway-core` is on the class path, but
  `spring-boot-flyway` is not, so nothing can migrate when the API starts. A test checks that the API's context
  has no `Flyway` bean.
  - `migrate` starts a small Spring context of its own: no web server, no pool, no JPA. It is there only for the
    settings check and the JSON logs.
  - Its settings (`MigrateProperties`) are not found by the API: `@ConfigurationPropertiesScan` was replaced by
    `@EnableConfigurationProperties(TimeledgerProperties.class)`. A test fails if the API's context has
    `MigrateProperties`; it was seen failing with the scan put back.
  - `migrate` needs the owner's settings and the app role's **name**, never its password. The API needs neither of
    the owner's settings.
  - The app role's name is written into the SQL (`${appRole}`), so it must match `[a-z_][a-z0-9_]{0,62}`. This is
    tested with a name that tries to inject SQL.
- **`TIMELEDGER_DB_POOLSIZE`** (new setting, default 10). The leak test needs a pool with one connection. The platform
  needs it too: with 2–6 copies, the database must allow copies × pool size connections for the app role.

### Deviations from the plan

- **ArchUnit → a source scan.** The rule "`set_config` and `app.tenant_id` only in one class" is about SQL text in
  string constants. ArchUnit reads byte code and does not see them reliably. So the test reads `src/main/java`
  (`TenantSettingInOnePlaceTest`). No new dependency.
- New, not in the plan:
  - the `runAs`-in-a-transaction rule;
  - `TIMELEDGER_DB_POOLSIZE`;
  - `CONNECT`/`TEMPORARY` taken from `PUBLIC` in the bootstrap;
  - the `time_entries` → `timesheets` foreign key with the member in it;
  - a unique project name per tenant (case ignored);
  - the default tenant time zone `UTC` (`create-tenant` sets the real one).

### How it works

The one place (`TenantAwareJpaTransactionManager`):

```java
@Override
protected void doBegin(Object transaction, TransactionDefinition definition) {
  super.doBegin(transaction, definition);
  Optional<UUID> tenant = TenantContext.current();
  if (tenant.isEmpty()) {
    return; // no setting: the policies match no row
  }
  // The connection of the transaction that super.doBegin has just started.
  Connection connection = DataSourceUtils.getConnection(pool);
  try (PreparedStatement statement = connection.prepareStatement(SET_TENANT)) {
    statement.setString(1, tenant.get().toString());
    statement.execute();
  } ...
}
```

Used by the operator commands (and by the API's security filter from A3):

```java
TenantContext.runAs(tenantId, () -> transaction.executeWithoutResult(status -> ...));
```

### Results

- `./mvnw -B clean verify`: exit 0. 26 unit tests and 43 integration tests, 0 failures (A1b: 20 and 16).
- Every rule was seen failing. Each mutation below was made, its test run, and the file put back:

  | Mutation                                        | Failing test(s)                                                            |
  | ----------------------------------------------- | -------------------------------------------------------------------------- |
  | no `FORCE` on `time_entries`                    | the catalog test, "nobody sees a row without a tenant", the owner's update |
  | no `NULLIF` in a policy                         | the empty-string trap                                                      |
  | `WITH CHECK (true)` on `audit_log`              | "cannot add rows for another tenant"                                       |
  | `TRUNCATE`, or `UPDATE` on `audit_log`, granted | the matrix, and the truncate and append-only tests                         |
  | `UPDATE` on all columns of `tenants`            | the matrix                                                                 |
  | a foreign key without `tenant_id`               | the foreign key test                                                       |
  | `public` left open                              | the public schema test (after it was made stronger, see the log)           |
  | `TEMPORARY` left open                           | "cannot create anything"                                                   |
  | no `search_path` for the app role               | the `search_path` test (and every unqualified query)                       |
  | the app role with `BYPASSRLS`                   | the `pg_roles` test and all the isolation tests                            |
  | `set_config` skipped                            | both tenant tests of `TenantTransactionIT`                                 |
  | the `runAs` check removed                       | "runAs inside a running transaction is refused"                            |
  | `@ConfigurationPropertiesScan` back             | all of `TenantTransactionIT` (the API asked for the owner's settings)      |
  | a second `set_config` in another class          | the source scan                                                            |

- `scripts/smoke-test.sh`: 22 checks passed, exit 0, three runs in a row.

### "Before the platform" additions

In the final list: `docs/before-the-platform.md` (A9).

- Run `db/bootstrap.sql` once with the RDS master user, as a Terraform step or a one-off job. The two roles'
  passwords go to the secrets store; the API's pod gets only the app role's, and the `migrate` job gets only the
  owner's.
- `migrate` runs as a Job (or an Argo CD PreSync hook) before the new pods, beside the old ones.
- RDS `max_connections` ≥ copies × `TIMELEDGER_DB_POOLSIZE`, plus the `migrate` job and the administrator.

### The code, with its comments

The policy and the rights (`V1__tenants_and_time.sql`):

```sql
-- NULLIF: after a transaction that set app.tenant_id, the setting reads '' (not NULL) on that
-- connection, and ''::uuid would be an error. NULLIF turns it into NULL, which matches no row.
ALTER TABLE time_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE time_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON time_entries
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

GRANT SELECT ON tenants TO "${appRole}";
GRANT UPDATE (name, time_zone, week_start, rounding_minutes) ON tenants TO "${appRole}";
```

`TenantContext`:

```java
/** Runs {@code work} for {@code tenantId}. */
public static void runAs(UUID tenantId, Runnable work) {
  ScopedValue.where(TENANT, checked(tenantId)).run(work);
}

private static UUID checked(UUID tenantId) {
  Objects.requireNonNull(tenantId, "tenantId");
  // The database learns the tenant when a transaction begins. Inside a running transaction a
  // new tenant would reach only the Java code, not the database: refuse it.
  if (TransactionSynchronizationManager.isActualTransactionActive()) {
    throw new IllegalStateException(
        "runAs must start outside a transaction: the transaction already has its tenant");
  }
  return tenantId;
}
```

The trap of the owner, as a test (`RowLevelSecurityIT`):

```java
@Test
void aDataMigrationAsTheOwnerWithoutATenantChangesNothing() throws SQLException {
  // The trap of a future data migration: FORCE binds the owner too, so this "fixes" 0 rows,
  // silently. Data migrations run per tenant (see docs/project-notes.md, A2a).
  try (Connection owner = MigratedDatabase.asOwner(postgres);
      Statement statement = owner.createStatement()) {
    assertThat(statement.executeUpdate("update time_entries set note = 'fixed'")).isZero();
  }
}
```

## A2b: the generator and `seed-demo`

### What was built

- `demo/DemoGenerator`: three invented companies and 13 weeks of their time, as plain rows (`DemoData`), with no
  database and no clock. `HungarianHolidays` supplies the days off, with Easter computed.
- `demo/DemoWriter`: writes the rows through the product's own path.
  - The tenant rows go in as the owner role.
  - Everything else goes in as the app role inside `TenantContext.runAs`, through the app's transactions, so row-level
    security checks every row.
- The `seed-demo [--anchor-week=YYYY-MM-DD]` command, in the same image.
- Tests: `DemoGeneratorTest` (10), `HungarianHolidaysTest` (2), `SeedDemoIT` (2). The smoke test runs `seed-demo` in the
  read-only image (23 checks).
- Dependabot: `eclipse-temurin` major versions are ignored (see below).

### Why: the decisions (D1–D7 applied)

- **Determinism**, as decided in D1:
  - one `Random` with a fixed seed, used in a fixed order;
  - every loop runs over a list, and hash sets are only asked `contains`, never iterated;
  - every timestamp is computed from the anchor week in Budapest time, never from the clock. Even `created_at` is
    written explicitly, never left to `now()`.
  - The test compares a checksum of the whole data with a constant: a change to the generator must update it on
    purpose. Tested by breaking it: an unseeded value, a `HashSet`'s order, and `Instant.now()` each fail the test.
- **The database gets exactly the generator's rows.** `SeedDemoIT` reads every row back as the administrator and
  formats it the same way. The checksum is the same as the generator's, and the same as the constant. This proves the
  writer too: a lost, changed or extra row would change it.
- **The people, projects and assignments do not depend on the anchor either.** All companies' structure is made
  first, and the weeks after it, because the weeks use a number of random values that depends on the anchor (holidays,
  leave). The Keycloak realm of A3 is generated once from these people and must match every `seed-demo` run. A test
  compares two anchors; it was seen failing on the first version of the generator, which made the weeks company by
  company (found while starting A3).
- **The tenants' ids depend only on the seed, not on the anchor.** So a second run finds the demo tenants with any
  anchor and stops with exit code 1 and a clear message. Nothing is changed; the test compares the full dump before
  and after. Rejected (D6): a `--replace` switch.
- **The tenant rows are written as the owner role,** as decided in A2a. The check for existing tenants also goes
  through the owner, one tenant at a time: the owner sees a tenant row only with that tenant set.
  - The owner path sets the tenant with the same statement as the app's transactions:
    `TenantAwareJpaTransactionManager.setTenant(connection, tenantId)`. The one-place rule (and its source scan test)
    still holds.
  - `setTenant` refuses an auto-commit connection, on which the setting would end with the statement itself.
- **`seed-demo` needs both roles' passwords.** It runs the API's context (without the web server) for the app role's
  part, and opens one owner connection for the tenant rows. It is for local and demo databases only. In production
  the operator commands `create-tenant` and `add-member` (a later phase) need only what they write with.
- **The data:**
  - Roles, sizes and rounding are as in the README's table.
  - Approvers: a member's approver is a manager, a manager's is an admin, an admin's is the other admin. Every
    tenant has at least two admins, so nobody approves their own week.
  - Each person works on one to three projects. One project per tenant is archived halfway through the quarter;
    its entries stop there.
  - Days: 7.5–8.5 hours on 2–3 projects, rounded to the tenant's rule. In 8 % of the weeks the days are 9.5–10.5
    hours (overtime). Everyone has 3–6 days of leave.
  - States: the current week is a draft (Monday to Wednesday); last week is submitted. About 4 % of the 3 weeks
    before are rejected and still open; about 6 % of the older weeks were rejected, fixed the same day and then
    approved; the rest are approved.
  - The audit log has every submit, reject and approve, plus the tenant, member and project rows.
- **The amount:** for the anchor 2026-12-21 the data is 93 people, 26 projects, 1,181 timesheets, 9,839 entries and
  2,401 audit rows. The plan said "about 12,000 entries". The real number is lower because this quarter has three
  holidays (23 October, 24 and 25 December) and the current week has only three days. The test allows 9,000–15,000.
- **Invented names:** first names from a list; family names made up ("Ashcombe", "Quillane", ...); e-mail addresses on
  the `*.example.com` domains, with a number for a second person of the same name.
- **Dependabot ignores `eclipse-temurin` major versions.** It opened a pull request (#5) from 25 to 26. Java 26 is not
  an LTS release, and a new major also needs `.sdkmanrc`, CI and the measured AOT cache to move together: a
  decision, not a routine update. Minor and patch updates still come.

### Deviations from the plan

- No separate plan, as agreed (D1–D7 were decided).
- About 9,800 entries instead of "about 12,000" (see above).
- New: `TenantAwareJpaTransactionManager.setTenant` is public, so the owner path uses the one statement.
- New: the Dependabot ignore rule (Szino's call on #5 is pending).

### Results

- `./mvnw -B clean verify`: exit 0. 38 unit tests and 45 integration tests, 0 failures (A2a: 26 and 43).
- The generator's rules were seen failing. Each mutation was made, the tests run, and the file put back:

  | Mutation                                   | Failing test(s)                         |
  | ------------------------------------------ | --------------------------------------- |
  | an admin approves their own week           | the approver test, states, the checksum |
  | minutes not rounded to the tenant's rule   | the entry rules, the checksum           |
  | the archived project open all quarter      | the entry rules, the checksum           |
  | Whit Monday forgotten                      | the holiday test                        |
  | the current week "submitted"               | the states and audit tests              |
  | `Instant.now()` in one audit row           | the checksum                            |
  | the people iterated in a `HashSet`'s order | the checksum                            |

- `scripts/smoke-test.sh`: 23 checks passed, exit 0.
- The README's local steps (bootstrap, `migrate`, `seed-demo` through `spring-boot:run`) were tried on a throw-away
  database: every step exited with 0.

### The code, with its comments

Determinism in the generator (`DemoGenerator`):

```java
/**
 * Deterministic: the same seed and the same anchor week give the same {@link DemoData}, byte for
 * byte. One {@link Random} is used in a fixed order; every loop runs over a list (never over a
 * hash set's order); and every timestamp is computed from the anchor week, never from the clock.
 */

/** The ids of the demo tenants: they depend only on the seed, not on the anchor week. */
public static List<UUID> tenantIds(long seed) {
  Random random = new Random(seed);
  return COMPANIES.stream().map(company -> uuid(random)).toList();
}
```

The proof (`SeedDemoIT`):

```java
assertThat(SeedDemoCommand.run(arguments("--anchor-week=" + ANCHOR), NEVER_USED, System.err))
    .isZero();

List<String> dumped = dump();
DemoData expected = DemoGenerator.generate(DemoGenerator.SEED, ANCHOR);
assertThat(DemoData.checksum(dumped)).isEqualTo(expected.checksum());
assertThat(DemoData.checksum(dumped)).isEqualTo(DemoGeneratorTest.CHECKSUM);
```

## A3: sign-in, Keycloak, memberships and roles

### What was built

- **Sign-in on `/api`** (`security/`): a bearer access token on every request, checked against the provider's keys
  (JWKS), then the member from the database. `/api/version` stays public.
  - `AuthProperties`: `TIMELEDGER_AUTH_ISSUER`, `_JWKS_URI`, `_CLIENT_ID`, `_CLIENT_CLAIM` (default `azp`),
    `_TENANT_CLAIM` (default `tenant_id`). Registered only by the web application's security configuration, so the
    operator commands do not need them.
  - `TokenValidators`: expiry required, `exp`/`nbf` with 30 s skew, issuer, client, no ID tokens, a UUID tenant.
  - `MembershipFilter` + `Memberships`: the tenant from the token, set with `TenantContext.runAs` for the rest of the
    request; the member by `sub`; the first-sign-in link by e-mail; 403 problems.
  - Roles from the database as `ROLE_ADMIN`/`ROLE_MANAGER`/`ROLE_MEMBER`, with the hierarchy admin > manager > member
    and `@EnableMethodSecurity`.
  - `GET /api/me`.
  - The request log's `tenant` field is filled with the token's tenant id.
- **The operator commands** `create-tenant` (owner only) and `add-member` (app role only), plus `seed-demo --if-empty`.
- **The local stack** `compose.yaml` at the repository root (moved to `apps/compose.yaml` in A9): PostgreSQL, Keycloak with the generated realm, and
  bootstrap → migrate → seed → api. `apps/scripts/compose-check.sh` checks it end to end; CI runs it.
- **The realm** `apps/api/dev/keycloak/timeledger-realm.json`, generated from the demo members by `KeycloakRealm`.
- Tests: `AuthIT` (12), `ProviderOutageIT` (2), `KeyRotationIT` (2), `KeycloakIT` (2), `OperatorCommandsIT` (4),
  `KeycloakRealmTest` (1); `SeedDemoIT` and `TimeledgerApplicationTest` extended.

### Why: the decisions

Szino decided (1)–(4) before the phase:

1. **Keys from `jwk-set-uri`**, never read at start.
   - **RS256 only.** The key selector accepts RS256 and nothing else; `none` and `HS256` tokens get 401 (tested).
   - **30 s clock skew** for `exp` and `nbf`. Nimbus's own claims check is switched off (it allows 60 s), and Spring's
     `JwtTimestampValidator(30 s)` does it. A token without `exp` is refused.
   - **The provider down → 401, but `/readyz` stays 200.** An outage of the identity provider must not take every pod
     out of the load balancer. Spring would answer **500** here (it rethrows the "could not read the keys" error);
     the decoder turns that into a refused token (401) and logs a warning. Tested in `ProviderOutageIT`, which was
     seen failing with the 500 first.
   - **Key rotation:** an unknown `kid` makes Nimbus read the keys again. Tested in `KeyRotationIT`: seen failing with
     a key source that reads only once.
   - Nimbus limits the extra reads (about two per 30 s), so a flood of invented key ids cannot flood the provider. A
     token in such a flood gets 401. The first version of the test did outage, recovery and rotation in one class and
     hit that limit; the tests are now two classes.
   - Short timeouts on the key reads (2 s connect, 3 s read): a hanging provider must not hold the request threads.
2. **The tenant comes from the access token**, never from the database by `sub` (see "Before the platform" for why,
   and for Cognito).
3. **`create-tenant` as the owner**, with the new id set first (`select uuidv7()`, then
   `TenantAwareJpaTransactionManager.setTenant`), because FORCE binds the owner too. `add-member` runs as the app role
   through `TenantContext.callAs`. Each command needs only its own login (tested: `add-member` gets no owner password,
   `create-tenant` no app password).
4. **Compose** with images pinned by tag and digest, ports on `127.0.0.1` only, Keycloak `start-dev --import-realm`,
   and `depends_on` with `service_completed_successfully`.

Decided during the phase, by best practice:

- **The member, not the token, has the role.** The token says who and which tenant; the database says what they may
  do. A role in the token would need the provider to know the app's roles, and a change would wait for the next token.
- **The first-sign-in link** follows the A0 rules: e-mail compared without case, only with `email_verified: true`,
  only while `sub` is empty (`update ... where sub is null`, so a parallel first request cannot link twice), and an
  audit row `member.linked`. A link is never overwritten: a second account with the same e-mail gets 403.
- **Unknown `/api` paths are 401 without a token**, so a stranger cannot list the routes. A member gets the 404
  problem. The tests for 404 and `UNMATCHED` now use paths outside `/api`.
- **The ID token is refused** (`typ: ID` on Keycloak, `token_use: id` on Cognito): it is meant for the client, and
  accepting it would let a client send the wrong token.
- **Problems from the filters** (`Problems.write`) have the same fields as the controllers' (no `type` when it is
  `about:blank`, no charset parameter, the `requestId`). A role check in a controller (`@PreAuthorize`) is a 403
  problem, not a 500.
- **Keycloak 26.8.3, not 26.8.4.** 26.8.4 was one day old; the repository waits 7 days for updates (Dependabot's
  cooldown).
- **The realm is generated** from the demo members, so its users always match `seed-demo`. A test compares the
  committed file with the generated one. The file is in `.prettierignore` (Jackson's layout). In the realm:
  - the client `timeledger-web` is public, with the code flow and PKCE S256 only (no password grant, no implicit
    flow);
  - mappers put `tenant_id`, `email` and `email_verified` into the **access token** only;
  - the user profile makes `tenant_id` and `email` editable by an admin only, so a user cannot move into another tenant
    or claim someone else's e-mail. `KeycloakIT` tries both through the account API and expects `read-only` errors;
  - every user has the realm's default roles, as a user made in the admin console would (an import gives none). This
    makes the account-console test real;
  - every password is `demo`. Local only.
- **Compose restarts cleanly.** The bootstrap service runs `bootstrap.sql` only when the owner role does not exist,
  and `seed-demo --if-empty` exits with 0 when the demo tenants are there. Otherwise the second `docker compose up`
  would stop at the first step. The API does not wait for Keycloak (it starts without the provider, by design).
- **The compose services are hardened** like the platform's pods: read-only root filesystem, only `/tmp` writable,
  `no-new-privileges`, all capabilities dropped, 768 MiB and half a CPU for the API.
- **Dependabot also watches `apps/compose.yaml`.** The Keycloak image is pinned in one place,
  `apps/api/dev/keycloak/Dockerfile` (only a `FROM` line): `apps/compose.yaml` builds the `keycloak` service from it and
  `KeycloakIT` reads its `FROM` line, so one Dependabot update (docker, `/apps/api/dev/keycloak`) moves both. Changed
  with the first Keycloak update (#9), which had bumped only `apps/compose.yaml`. Rejected: `KeycloakIT` reading the root
  `compose.yaml` (then a file outside `apps/`, which the platform repository does not get). PostgreSQL is still pinned
  twice (`apps/compose.yaml` and `TestDatabase`).
- `TenantContext.runAs` takes a `Work<X>` that may throw a checked exception (the filter chain throws `IOException`
  and `ServletException`), instead of a `Runnable`. The same rules hold.
- `create-tenant` sets the tenant with `TenantAwareJpaTransactionManager.setTenant` on its owner connection, as
  `seed-demo` does, not with `runAs`: `runAs` binds the tenant for the app's own transactions, and the owner's
  connection is not one of them. The statement is the same one.
- New: `seed-demo --if-empty` (for compose), `apps/scripts/compose-check.sh` and its CI step, `docker compose config` in the
  lint job, the Dependabot entry for compose, and `.prettierignore`.
- New: the image's AOT training run needs `TIMELEDGER_AUTH_*` training values (the start checks them).

### How it works

One request with a token:

1. `BearerTokenAuthenticationFilter` takes the token; the decoder checks the signature (RS256, the cached keys) and
   `TokenValidators`. Any failure: 401 with `WWW-Authenticate: Bearer error="invalid_token"` and a problem body.
2. `MembershipFilter` reads the tenant claim, puts it into the request log, and runs the rest of the request inside
   `TenantContext.runAs(tenant)`. Every transaction from here on has `app.tenant_id` set: the member lookup can only
   see this tenant's members.
3. `Memberships.resolve`: by `sub`; else link by verified e-mail; else 403. Deactivated: 403.
4. The authentication is replaced by a `MemberAuthentication` with the member's role; `/api/**` needs `ROLE_MEMBER`
   (every role has it through the hierarchy).

### Results

- `./mvnw -B clean verify`: exit 0. 39 unit tests and 67 integration tests, 0 failures (A2b: 38 and 45).
- `apps/api/scripts/smoke-test.sh`: 25 checks passed, exit 0. (Corrected in A4b: first written as 26, a miscount.)
- `apps/scripts/compose-check.sh`: 12 checks passed, exit 0 (the first up, sign-in, `/api/me`, a second up, Keycloak down).
- By hand with compose: a demo admin signed in through Keycloak; `/api/me` answered 200 with their data; the request
  log had the tenant id; `docker compose down -v` took 1 s.
- `actionlint`, `uvx zizmor`, `shellcheck`, `prettier --check`, `docker compose config`: all exit 0.
- Every new rule was seen failing. Each mutation was made, its test run, and the file put back (22):

  | Mutation                                          | Failing test                            |
  | ------------------------------------------------- | --------------------------------------- |
  | clock skew 60 s / 0 s                             | the token checks (both)                 |
  | no issuer / client / ID-token / expiry check      | the token checks (each)                 |
  | the key-read error rethrown (500)                 | `ProviderOutageIT`                      |
  | a key source that reads the keys only once        | `KeyRotationIT`                         |
  | an unverified e-mail links                        | the unverified e-mail test              |
  | the link overwrites an existing `sub`             | "a link is never overwritten"           |
  | a deactivated member allowed                      | the deactivated test                    |
  | no `member.linked` audit row                      | the first sign-in test                  |
  | no role hierarchy                                 | the roles test                          |
  | no `requestId` in the filters' problems           | the 401 test                            |
  | no tenant in the request log                      | the request log test                    |
  | `--if-empty` ignored                              | `SeedDemoIT`                            |
  | any time zone / no `tenant.created` audit row     | `OperatorCommandsIT` (each)             |
  | any role may approve                              | `OperatorCommandsIT`                    |
  | users may edit `tenant_id` / `email` in the realm | `KeycloakIT` (each: 204 instead of 400) |

- **RS256 only, shown by a mutation** (Szino's idea, added after the first review): the test provider also publishes
  an EC key, and a token signed with it (ES256) is valid in every way except the algorithm. Allowing ES256 beside
  RS256 lets that token through (200 instead of 401), so the test fails. An HS256 token alone could not show this:
  it fails anyway against a key set without a shared secret.

### The code, with its comments

The provider down is a 401, not a 500 (`SecurityConfig`):

```java
return token -> {
  try {
    return decoder.decode(token);
  } catch (BadJwtException bad) {
    throw bad;
  } catch (JwtException noKeys) {
    // The keys could not be read: the provider is down, or a burst of unknown key ids hit
    // Nimbus's limit. Spring would answer 500; the request gets 401 instead, and the pod stays
    // ready, so an outage of the provider does not take every pod out of the load balancer.
    LOG.warn("Could not read the identity provider's keys: {}", noKeys.getMessage());
    throw new BadJwtException("The token cannot be checked now.", noKeys);
  }
};
```

The link at the first sign-in (`Memberships`):

```java
/** Links only a member without a {@code sub}: a link is made once and never overwritten. */
private Optional<Row> link(String sub, String email) {
  return jdbc.sql(
          """
          update members set sub = :sub
           where lower(email) = lower(:email) and sub is null
          returning id, tenant_id, email, display_name, role, active""")
```

The tenant for the rest of the request (`MembershipFilter`):

```java
// The validators have checked that the claim is a UUID.
UUID tenant = UUID.fromString(token.getToken().getClaimAsString(tenantClaim));
request.setAttribute(RequestLogFilter.TENANT_ATTRIBUTE, tenant.toString());
```

## A4a: the admin's API (projects, members, tenant settings, the audit log)

A4 is split in two (Szino's decision): A4a is the admin side, A4b the time entries and the week view.

### What was built

- `GET`/`PUT /api/tenant`: the settings. Every member reads them; an admin changes them.
- `GET`/`PUT /api/members[/{id}]`: list a tenant's members, change the name, role, approver and active flag.
- `GET`/`POST`/`PUT /api/projects[/{id}]` and `PUT`/`DELETE /api/projects/{id}/members/{memberId}`: projects and who
  works on them.
- `GET /api/audit`: the audit log, newest first, a page at a time.
- `V2__versions.sql`: a `version` column on `tenants`, `members` and `projects`.
- The first JPA entities (`Tenant`, `MemberRow`, `ProjectRow`) and an `AuditLog` writer.
- Problems: `400` with `errors: [{field, message}]`; `409` with a type per rule (`ApiProblem`).
- Tests: `AdminApiIT` (11); `RowLevelSecurityIT` and `MigrateIT` updated for V2.

### Why: the decisions

Szino decided before the phase:

- **Optimistic locking with a `version` column, 409 on a conflict.** A `PUT` names the version it was made on.
  - Two checks, because they catch different things:
    - **the client's version against the row's**, before the change: an edit made on an old page;
    - **JPA's `@Version` in the `UPDATE`** (`... where version = ?`): two edits that read the same version at the same
      moment. That `OptimisticLockingFailureException` is the same 409 `stale` problem.
  - Tested with ten parallel edits on one version: exactly one 200 and nine 409. Without `@Version`, all ten got 200
    (lost updates), so the test fails.
  - In A4b the 24-hour limit still locks the week's timesheet row (`FOR UPDATE`), independent of the versions.
- **Two pull requests** (A4a, A4b).

Decided by best practice (the rules come from the A0 decisions):

- **JPA for the rows an admin edits** (they need `@Version`), `JdbcClient` for lists, joins, the audit log and
  set-based updates. Every query runs in the app's transactions, so row-level security applies to both. Rejected:
  only JPA (the audit list and "clear the lead of every project" are plain SQL); only JDBC (versioning by hand in every
  `UPDATE`).
- **`PUT` with the whole editable state, not `PATCH`.** With `PATCH`, a missing `approverId` and `"approverId": null`
  would mean different things. A `PUT` is simple to check and to audit.
- **The version in the body, not in `If-Match`.** The frontend reads it with the row anyway, and CloudFront needs no
  extra header rules. Rejected: `ETag` and `If-Match` (more plumbing for the same check).
- **`400` for invalid input, `409` for a broken rule.** `400` has `errors` per field; a `409` has a type the frontend
  can act on: `stale`, `last-admin`, `week-start-locked`, `duplicate-name` (with the field), `project-archived`.
- **Another tenant's row is `404`**, as if it did not exist. Row-level security hides it, and a `403` would confirm
  that the id exists.
- **The tenant keeps an active admin.** Demoting or deactivating the last one is `409 last-admin`. Without it nobody
  could change the settings or the roles any more. It is counted inside the transaction.
- **Who can no longer approve stops approving.** A manager demoted to member, or anyone deactivated, is cleared as
  approver from their people (their weeks go to the admins, as decided in A0) and as lead from their projects. Each
  clear has an audit row and raises the version of the row it changed.
- **The first day of the week is locked** once the tenant has a timesheet that is not a draft (A0 decision). The
  other settings can change any time. `GET /api/tenant` says `weekStartLocked`, so the UI can explain it.
- **Projects:** the name is unique without regard to case (the V1 index; checked first for a clear 409). The lead is
  an active admin or manager. Nobody new on an archived project. Adding twice or removing twice changes nothing
  and writes one audit row, so a retried request is harmless.
- **Who sees which projects:** an admin sees all; everyone else the ones they work on or lead.
- **The audit log is paged by id** (`before`), not by offset: a page stays right while new rows arrive, and a deep
  page costs the same as the first. At most 100 rows a page.
- **The audit details** are `{"field": [before, after]}`, as text.
- **Only an admin changes members.** The members' e-mail addresses and `sub` are not editable: they link the member
  to the person. New members still come from `add-member`; an admin page for it is in A7.
- **A role change is in force at the next request.** The token has no role; the role is read from the database on
  every request (A3).

### Deviations from the plan

- Rounding on save (Szino's rule: to the nearest unit, at least one unit, half way up) belongs to the entries, so it
  is in A4b, not here.
- New: `TenantRules` holds the time-zone and rounding rules for both the API and `create-tenant`.
- `MigrateIT` now expects as many applied migrations as there are files, not exactly one.
- The parameter check of `/api/audit` uses Spring MVC's own method validation: with `@Validated` on the class, a
  limit over 100 was a 500 (found by the test).

### Results

- `./mvnw -B clean verify`: exit 0. 39 unit tests and 78 integration tests, 0 failures (A3: 39 and 67).
- `apps/api/scripts/smoke-test.sh` on a fresh image (it runs `migrate`, so V2 too): 25 checks passed. (Corrected in
  A4b: first written as 26, a miscount.)
- `apps/scripts/compose-check.sh`: 12 checks passed.
- Every new rule was seen failing (18 mutations, each test run, the file put back):

  | Mutation                                                  | Failing test                           |
  | --------------------------------------------------------- | -------------------------------------- |
  | V2's grant on `tenants.version` (before the test changed) | the rights matrix                      |
  | no `@Version` on the tenant                               | ten parallel edits: 10 × 200           |
  | an old version accepted                                   | the settings test (stale)              |
  | the last admin may step down                              | "the tenant keeps an active admin"     |
  | own approver / a plain member as approver                 | the approver test (each)               |
  | a demoted manager keeps approving and leading             | the demotion test                      |
  | the first day of the week not locked                      | the lock test                          |
  | any time zone                                             | the validation test                    |
  | a duplicate project name                                  | the projects test (500 instead of 409) |
  | a plain member as lead                                    | the projects test                      |
  | someone added to an archived project                      | the assignments test                   |
  | an assignment audited twice                               | the assignments test                   |
  | members see every project                                 | the assignments test                   |
  | an audit page over 100 / the paging off by one            | the audit test (each)                  |
  | managers may change members                               | the members test                       |
  | no `member.updated` audit row                             | the members test                       |

### The code, with its comments

The two version checks (`TenantSettings`, `Tenant`, `ProblemDetailsAdvice`):

```java
Tenant tenant = current(admin);
if (tenant.version() != change.version()) {
  throw ApiProblem.stale();
}
...
tenant.change(change.name(), change.timeZone(), change.weekStart(), change.roundingMinutes());
tenants.saveAndFlush(tenant); // update ... where id = ? and version = ?

/**
 * Two edits of the same row at the same moment: the version check in the database refused the
 * second (the client's version was right when it was read). The same answer as a stale version.
 */
@ExceptionHandler(OptimisticLockingFailureException.class)
```

The last admin (`Members`):

```java
boolean wasActiveAdmin = row.active() && row.role().equals("admin");
boolean staysActiveAdmin = change.active() && change.role().equals("admin");
if (wasActiveAdmin && !staysActiveAdmin && members.countByRoleAndActiveTrue("admin") <= 1) {
  throw ApiProblem.conflict(
      LAST_ADMIN, "The tenant must keep at least one active admin.", "role", "last admin");
}
```

## A4b: time entries and the week view's API

### What was built

- `GET /api/weeks/{weekStart}`: a member's own week: its state (`draft`, `submitted`, `approved`, `rejected`), the
  entries, the minutes per day and in all, and the projects they can log time on.
- `POST /api/entries`, `PUT /api/entries/{id}`, `DELETE /api/entries/{id}?version=`: their own entries.
- `POST /api/weeks/{weekStart}/copy-previous`: copy last week's rows.
- `Rounding`: the tenant's rounding rule.
- `V3__entry_versions.sql`: a `version` on `time_entries`.
- Tests: `RoundingTest` (18 cases), `WeeksApiIT` (9).

### Why: the decisions

Szino decided:

- **Rounding (A4):** to the nearest unit, half way up, at least one unit. With 15-minute units: 7 → 15, 22 → 15,
  23 → 30. It is whole-number arithmetic, so half way is exact:

  ```java
  // Twice the minutes against twice the unit, in whole numbers: half way rounds up exactly.
  int units = (2 * minutes + unit) / (2 * unit);
  return Math.max(1, units) * unit;
  ```

  The rounded value is stored (A0), so what a member sees is what is approved. Rejected: rounding with `double` and
  `Math.round` (right here, but a reader has to think about floating point to trust it).

- **Optimistic locking on entries too** (A4): `PUT` and `DELETE` name the version; `409 stale` otherwise. A `DELETE`
  has no body, so the version is a query parameter.
- **The 24-hour limit locks the week's timesheet row** (`FOR UPDATE`), independent of the versions (A4). A save
  makes the row if it is missing (`insert ... on conflict do nothing`), locks it, sums the day, and then writes. Two
  saves of one member in one week wait for each other, so they cannot pass 24 hours together. Rejected: a database
  constraint (a sum over rows is not a `CHECK`); `SERIALIZABLE` for these transactions (retries in the app for one
  rule).
- **Copying last week (A4b):** the project and the minutes, never the note; it never overwrites an existing entry
  and skips archived projects. The answer lists what was created and what was skipped, with a reason: `exists`,
  `project-unavailable` (archived, or the member left it), `future`, `day-full`.

Decided by best practice, from the A0 rules:

- **A date may be up to the end of the current week**, in the tenant's time zone ("now" comes from a `Clock` bean,
  so the tests fix it at Wednesday 16 December 2026). Rejected: the end of today (a member could not fill in a
  planned day off in advance).
- **Only the member's own entries.** Another member's entry is `404`, as if it did not exist; another tenant's is
  hidden by row-level security anyway. Managers and admins read others' weeks in A5 (approvals and reports).
- **A submitted or approved week is read-only** (`409 week-locked`), a rejected one can be changed again (A0).
  `GET` says `editable`, so the UI can grey it out.
- **An entry stays in its week.** A change may move it to another day of the same week, not to another week: that
  would change two timesheets in one call.
- **Time goes only on a project the member is on and that is not archived.** Not on the project is `400` (the
  field is wrong); archived is `409 project-archived` (the project's state). The same rule decides which projects the
  week offers.
- **An entry on an archived project or a project the member left can still be deleted**, so a mistake can be
  undone. A change must name an open project.
- **Every entry change has an audit row** (`entry.created`, `entry.updated` with the fields that changed,
  `entry.deleted`, `week.copied` with the counts). A change that changes nothing writes nothing.

### Deviations from the plan

- None in scope. New: `TimeConfig` (the `Clock` bean).
- The smoke test has 25 checks, not 26 as written in A3 and A4a: a miscount, corrected there.

### Results

- `./mvnw -B clean verify`: exit 0. 57 unit tests (39 + the 18 rounding cases) and 87 integration tests (78 + 9),
  0 failures.
- `WeeksApiIT` three times in a row: green each time.
- `apps/api/scripts/smoke-test.sh` on a fresh image (with V3): 25 checks passed. `apps/scripts/compose-check.sh`: 12
  checks passed.
- Every new rule was seen failing (18 mutations, each test run, the file put back):

  | Mutation                                          | Failing test                                     |
  | ------------------------------------------------- | ------------------------------------------------ |
  | rounding down instead of half way up              | `RoundingTest`                                   |
  | no minimum of one unit                            | `RoundingTest`                                   |
  | no `FOR UPDATE` (three runs)                      | ten saves at once: more than 8 of 10 got through |
  | no 24-hour check                                  | the 24-hour test                                 |
  | dates after this week allowed                     | the date and project test                        |
  | any project / an archived project                 | the date and project test (each)                 |
  | a submitted week editable / a rejected one locked | the read-only test (each)                        |
  | an old version accepted                           | the change and delete test                       |
  | another member's entry found                      | the change and delete test                       |
  | an entry moved to another week                    | the change and delete test                       |
  | the note copied / existing rows copied over       | the copy test (each)                             |
  | archived projects copied                          | the copy test                                    |
  | days after this week copied                       | the copy into next week test                     |
  | archived projects offered in the week             | the empty week test                              |
  | every member's entries in the week                | the rounding test                                |

  The archived-projects mutation first survived: the test had no archived project. The case was added, then caught.

### The code, with its comments

The 24-hour limit (`Weeks`):

```java
/**
 * Makes the week's timesheet if it is not there yet, then locks it until the end of the
 * transaction. Every save of this member in this week waits here for the one before it.
 */
private Sheet lockWeek(Member member, LocalDate weekStart) {
  jdbc.sql("""
      insert into timesheets (tenant_id, member_id, week_start)
      values (:tenant, :member, :week) on conflict do nothing""") ...
  Sheet sheet = jdbc.sql("""
      select id, status from timesheets
       where member_id = :member and week_start = :week for update""") ...
```

Copying, never overwriting (`Weeks.copyPrevious`):

```java
if (!open.contains(source.projectId())) {
  reason = "project-unavailable";
} else if (date.isAfter(lastDay)) {
  reason = "future";
} else if (!taken.add(source.projectId() + "@" + date)) {
  reason = "exists";
} else if (totals.getOrDefault(date, 0) + minutes > DAY) {
  reason = "day-full";
}
```

## A5a: submitting, withdrawing and deciding on weeks

A5 is split in two (Szino's decision): A5a the life of a week, A5b the reports and the CSV export.

### What was built

- `POST /api/weeks/{weekStart}/submit` and `.../withdraw`: a member's own week.
- `GET /api/approvals`: the submitted weeks the caller may decide on.
- `GET /api/timesheets/{id}`: a whole week with its entries, for its member, their approver and the admins.
- `POST /api/timesheets/{id}/approve` and `.../reject`.
- `V4__timesheet_versions.sql`: a `version` on `timesheets`.
- `WeekCalendar`: the tenant's week rules (first day, rounding, "today"), now shared by `Weeks` and `Timesheets`.
- Tests: `TimesheetsIT` (9).

### Why: the decisions

The A0 rules: one approver decides on the whole week; nobody decides on their own week; an admin can always decide
(the fallback); a submitted or approved week is read-only; a rejected one can be changed and submitted again.

Szino decided before the phase:

- **A member can withdraw a submitted week** back to draft, with an audit row, but only while nobody has decided. An
  approved or a rejected week cannot be withdrawn (tested). Rejected: no withdrawal (a typo would need a rejection
  from someone else).
- **An approval is final.** Reopening by an admin (with a reason and an audit row) is on the README's "Open points".
  Rejected for now: reopening (reports that were already sent would change).
- **Two pull requests** (A5a, A5b).

Decided by best practice:

- **Every change of a week is one conditional `UPDATE`**, and every change raises the version:

  ```sql
  update timesheets
     set status = :status, decided_by = :me, decided_at = :now,
         comment = :comment, version = version + 1
   where id = :id and version = :version
  returning id, week_start, status, version
  ```

  No row means the week changed since the approver read it. That covers two cases with one rule: two decisions at
  the same moment, and a week withdrawn, changed and submitted again while the approver was looking at the old one
  (the decision would be about something else). Both are `409 stale`. Rejected: `SELECT ... FOR UPDATE` and then
  the checks (also right, but one more round trip, and the version is still needed for the second case).

- **Submitting and withdrawing need no version**: they are the member's own actions, guarded by the state
  (`where status in ('draft', 'rejected')`, `where status = 'submitted'`). Their `UPDATE` takes the row lock, so it
  waits for an entry save in progress (which holds `FOR UPDATE` on the same row, A4b). No entry slips into a
  submitted week.
- **Only a week that has started can be submitted** (the current week too: people submit on Friday). An **empty week
  can be submitted**: a week of leave is a finished week too.
- **No approver, no submit** (`409 no-approver`): if the member has no active approver and there is no other active
  admin, nobody could ever decide. This is the A0 known limitation (the only admin's week), now with a clear answer.
- **A rejection needs a comment** (1 to 1000 characters), an approval may have one. Submitting again clears the old
  decision on the row; the audit log keeps it.
- **Who sees a week:** its member, their approver, the admins. Everyone else gets `404`, as for a row of another
  tenant. **Who decides:** the approver or any admin, never the member (`403`). Plain members cannot call the
  decision endpoints at all (`403`, role check).
- **A deactivated member's submitted week can still be decided** (A0). Their approver is not cleared by it.

### Deviations from the plan

- None in scope. New: `WeekCalendar` (moved out of `Weeks`, no change in behaviour: the A4b tests are unchanged and
  green).

### Results

- `./mvnw -B clean verify`: exit 0. 57 unit tests and 96 integration tests (87 + 9), 0 failures.
- `TimesheetsIT` three times in a row: green each time.
- `apps/api/scripts/smoke-test.sh` on a fresh image (with V4): 25 checks passed. `apps/scripts/compose-check.sh`: 12
  checks passed.
- Every new rule was seen failing (16 mutations, each test run, the file put back):

  | Mutation                                                     | Failing test                   |
  | ------------------------------------------------------------ | ------------------------------ |
  | an approved or rejected week withdrawn                       | "a decided week cannot be…"    |
  | a future week submitted                                      | "only a started week…"         |
  | no "someone can decide" check / the only admin counts        | "a week needs someone…" (each) |
  | a week submitted twice                                       | the submit and withdraw test   |
  | submitting again keeps the old decision                      | the decision test              |
  | every manager sees every week waiting                        | the decision test              |
  | the caller's own week in their queue                         | the own week test              |
  | everyone reads every week                                    | the decision test              |
  | a member decides on their own week                           | the own week test              |
  | a decided week decided again                                 | the decision test              |
  | no version in the decision `UPDATE`                          | the version test               |
  | no version and no state in the `UPDATE`, ten changes at once | the ten changes test (twice)   |
  | a rejection without a comment                                | the decision test              |
  | members read the queue / members decide                      | the decision test (each)       |

- **The ten-changes test first proved nothing.** With the guard removed it stayed green three times out of three:
  the requests did not overlap in the short time between reading the week and writing it. Now the test holds the
  row's lock itself, waits until `pg_stat_activity` shows all ten requests waiting for it, and lets go. So all ten
  have read "submitted" before any writes: without the guard, nine approvals succeed, and the test fails every time.

### The code, with its comments

Who may see and who may decide (`Timesheets`):

```java
/** The week, or a 404 if the caller may not see it (as if it did not exist). */
private Row visible(Member caller, UUID id) {
  ...
  if (!caller.id().equals(row.memberId()) && !isAdmin(caller) && !isApprover(caller, row)) {
    throw ApiProblem.notFound("The week");
  }
  return row;
}

private static boolean mayDecide(Member caller, Row row) {
  return !caller.id().equals(row.memberId()) && (isAdmin(caller) || isApprover(caller, row));
}
```

The race made certain (`TimesheetsIT`):

```java
// The test's own connection holds the row; ten requests read "submitted" and then wait.
lock.executeQuery();                // select id from timesheets where id = ? for update
... nine approvals and one withdrawal are sent ...
awaitWaiting(watcher, 10);          // pg_stat_activity: ten waiting for a lock
holder.commit();                    // now they write, one after the other
assertThat(statuses).filteredOn(s -> s == 200).hasSize(1);
```

## A5b: reports and the CSV export

### What was built

- `GET /api/reports`: minutes by project, person or week, in all and per state.
- `GET /api/reports/entries.csv`: every entry in scope, one CSV line each, as a download.
- `ReportScope`: whose time a caller sees, in one place for both.
- `Csv`: the cell rules (guard, quoting, numbers, hours, line ends).
- First commit: the A4b parallel 24-hour test holds the lock itself (`LockWaits`, shared with A5a's test).
- Tests: `CsvTest` (12), `ReportsIT` (8).

### Why: the decisions

From A0: the scope per role, with a test per role; the CSV injection guard, RFC 4180, the UTF-8 byte order mark; no
locale in the API.

Szino decided before the phase:

- **Every logged minute counts**, whatever the state of its week. A `status` filter (one or more states) leaves
  states out, and every total is also split by state, so "approved only" is one filter or one column away. Rejected:
  only approved time (a manager could not see this week's work until it is approved).
- **A `minutes` column as a whole number** next to `hours` (two decimals, a dot): whole numbers add up the same in
  every locale, also in a Hungarian Excel, where a dot is not a decimal sign. The README says how to open the file
  there (Data → From Text/CSV).

Decided by best practice (proposed in A5a, accepted):

- **A report covers at most 366 days** (a whole year, also a leap year). A longer period is `400` on `to`. It keeps
  one request's work bounded; a longer analysis is several requests.
- **The CSV has one line per entry**, not totals: a spreadsheet can group it any way, and the totals are in the JSON
  report anyway.
- **Hours with a dot**, made with `BigDecimal` (no locale and no binary fractions): 20 minutes is `0.33`, 90 is
  `1.50`.

And:

- **The scope is SQL text per role, never built from input**, appended to every report query:

  ```java
  case "manager" ->
      """
      (e.member_id = :me
       or e.project_id in (select id from projects where lead_id = :me)
       or e.member_id in (select id from members where approver_id = :me))""";
  ```

  Filters narrow inside the scope: a member asking for someone else's time gets an empty report, not an error.

- **The CSV is written while the rows are read** (`RowCallbackHandler` into the response writer), in one read-only
  transaction; nothing holds the whole file in memory. The input is checked before the first byte, so a bad request
  is still a `400` problem, not half a file.
- **A manager also sees their own time** (A0 said "the projects they lead and the weeks of the people they
  approve"); everyone sees their own.

### Deviations from the plan

- None in scope.

### Results

- `./mvnw -B clean verify`: exit 0. 69 unit tests (57 + 12) and 104 integration tests (96 + 8), 0 failures.
- `apps/api/scripts/smoke-test.sh` on a fresh image: 25 checks passed. `apps/scripts/compose-check.sh`: 12 checks passed.
- Every new rule was seen failing (17 mutations, each test run, the file put back):

  | Mutation                                                    | Failing test                      |
  | ----------------------------------------------------------- | --------------------------------- |
  | a manager without their led projects / approvees / own time | the manager test (each)           |
  | a member sees everyone                                      | the member test                   |
  | the state filter or the project filter ignored              | the filter tests (each)           |
  | no year limit / the limit off by one day                    | the input test (each)             |
  | `to` before `from` / an unknown state allowed               | the input test (each)             |
  | the total per state not counted                             | the admin test                    |
  | no injection guard / no quoting                             | `CsvTest` and the CSV test (each) |
  | hours in the default locale (`String.format`)               | `CsvTest` (with `hu-HU`, `de-DE`) |
  | no byte order mark                                          | the CSV test                      |
  | LF instead of CRLF                                          | `CsvTest`                         |
  | a negative number guarded like text                         | `CsvTest`                         |

- The A4b race test, now holding the lock: green three times; without `FOR UPDATE` it failed three times out of three.

### The code, with its comments

The guard (`Csv`):

```java
/** A cell typed by a person (a name, a project, a note): guarded, then quoted if needed. */
static String text(String value) {
  String guarded = needsGuard(value) ? "'" + value : value;
  return quote(guarded);
}

/** Minutes as hours with a dot and two decimals: 90 → 1.50. */
static String hours(int minutes) {
  return BigDecimal.valueOf(minutes)
      .divide(BigDecimal.valueOf(60), 2, RoundingMode.HALF_UP)
      .toPlainString();
}
```

A line of the export, as the test expects it:

```text
2026-12-08,2026-12-07,Mia,Alpha,submitted,60,1.00,"'=HYPERLINK(""http://example.com"")"
```

## A6a: the frontend frame, the sign-in and the API types

A6 is split in two (Szino's decision): A6a the frame, the sign-in and the API types; A6b the week view.

### What was built

- `apps/frontend`: Angular 22.3 (standalone, signals, zoneless), Angular Material, ESLint, Vitest, a production build
  with `autoCsp`.
- The sign-in with `angular-auth-oidc-client` 22: code flow with PKCE, the tokens in memory, renewed with rotating
  refresh tokens, revoked at sign-out; the issuer and client from `/config.json`.
- A frame: the user and their tenant, a menu by role, placeholder pages for A6b and A7.
- The backend's OpenAPI document (`apps/api/openapi.json`, springdoc 3.3.1) and the frontend's types from it
  (`openapi-typescript` 7.13), with a drift check on both sides.
- The local realm: refresh token rotation (`revokeRefreshToken`, `refreshTokenMaxReuse: 0`).
- CI: the jobs `frontend` and `frontend-e2e`. Dependabot: npm for `apps/frontend` and `apps/frontend/tools/openapi`.
- Tests: `MemoryStorage` (4), the interceptor (4), the menu (2), two browser tests, `OpenApiDocumentIT` (2), a
  `404` for the document in `ApiIT`, the reuse of a refresh token in `KeycloakIT`.

### Why: the decisions

Decided in A0 (kept here for the reader): tokens in memory with rotating refresh tokens (not `sessionStorage`, not
an iframe), the backend-for-frontend as an open point, no API versioning, Angular 22 with Material, Playwright and the
CSP measurement in A8.

Szino decided before the phase:

- **The OpenAPI document comes from springdoc, is committed, and is not served.** A test (`OpenApiDocumentIT`) makes
  it and compares it with the file; `-Dtimeledger.openapi.write=true` writes it. The running API returns `404` for
  `/v3/api-docs`. Rejected: a spec written by hand (two places to keep in step); serving it on the management port
  (an endpoint nobody on the platform needs). springdoc 3.3.x is built on Spring Boot 4.2, so no workaround was needed.
- **`openapi-typescript`: types only**, the calls stay Angular `HttpClient` calls with Angular's interceptors.
  Rejected: `openapi-generator` (Java, a lot of generated code to review), `ng-openapi-gen` (smaller community).
- **An English interface with `Intl` formats.** The first day of the week from the tenant's setting and "today" in
  the tenant's time zone, with a test in another time zone: those are used by the week view, so they come in A6b.
- **For A6a:** a browser test that both storages are empty after signing in; refresh token rotation in the realm with a
  test that a used refresh token is refused; the token only to the own origin, with a unit test; `autoCsp` in the
  production build.

Found while building, decided by best practice:

- **What survives the sign-in redirect.** The library keeps all its data as one JSON value. Leaving the page for the
  identity provider empties the memory, and the answer could not be checked any more. `MemoryStorage` keeps four
  values in `sessionStorage` for that one page load (the state, the nonce, the PKCE code verifier and the provider's
  public endpoints) and removes them when the tokens arrive. Rejected: everything in `sessionStorage` (the library's
  default; the tokens would be there); a sign-in in a popup (blocked by browsers, worse on phones).
  This is the one exception to the "no browser storage" rule, and why it is allowed: during the redirect only these
  four short-lived values (state, nonce, PKCE verifier, endpoints) live in `sessionStorage`, never a token, and they
  are removed as soon as the tokens arrive.
- **The sign-in is checked before the first navigation** (`provideAppInitializer` with `checkAuth()`). Found by the
  browser test: with `checkAuth()` in the component, the route guard ran first, saw nobody signed in and sent the
  browser back to Keycloak, in a loop.
- **The token interceptor is our own**, with one rule: the same origin and a path under `/api/`. The URL is parsed with
  `new URL`, so `https://timeledger.example.com.evil.example.com/api`, `//evil.example.com/api`, another port and
  another scheme are all "not ours". Rejected: the library's interceptor (it matches configured URL prefixes, so a
  wrong prefix would send the token elsewhere).
- **Configuration at run time from `/config.json`**, so one build serves every environment (S3 + CloudFront has no
  server to fill in variables). Rejected: Angular's `environment.ts` files (one build per environment).
- **OpenAPI schema names and required fields.** springdoc names a schema after the simple class name, so `Members.View`
  and `TenantSettings.View` became one schema, without an error. A nested record is now named with its outer class,
  and two classes with one name stop the document. The JSpecify `@Nullable` sits on the type, where the generator does
  not look: `OpenApiConfig` marks every record field required, except the `@Nullable` ones, which may be `null`. So
  the generated types say `comment: string | null` and `id: string`, not `id?: string`.
- **The type generator in a package of its own** (`apps/frontend/tools/openapi`): `openapi-typescript` 7.13 (the latest,
  February 2026) accepts only TypeScript 5, the app uses TypeScript 6. Rejected: `--legacy-peer-deps` for the whole
  app (it switches the peer check off for everything); an npm `override` (npm resolves peers against the root, it did
  not work).
- **Two browser tests come now, Playwright from A8 is moved forward** for them (Szino asked for the storage test in
  A6a). They need only Keycloak (`docker compose up keycloak`), not the API.
- **Exact npm versions** (`save-exact`), and the lock file. Angular majors are ignored by Dependabot: a new major is an
  `ng update`, not a bump.
- **The bundle warning budget is 700 kB** (Material and the OIDC library: 522 kB, 115 kB compressed); the error stays
  at 1 MB.

### Deviations from the plan

- Playwright moved forward from A8 for the two sign-in tests.
- The tenant's week rules in the browser (first day, "today") go with the week view to A6b.

### Results

- Backend: `./mvnw -B clean verify` exit 0, 69 unit and 108 integration tests (104 + `OpenApiDocumentIT` 2, the
  `ApiIT` 404, the `KeycloakIT` refresh). Smoke test 25 passed, `apps/scripts/compose-check.sh` 12 passed.
- Frontend, from `npm ci`: lint, type check, 10 unit tests, the drift check, the production build with its CSP, two
  browser tests (twice in a row): all exit 0.
- Seen failing:
  - the refresh token test, before the realm change: a used refresh token got `200`;
  - 15 mutations:

  | Mutation                                             | Failing check                |
  | ---------------------------------------------------- | ---------------------------- |
  | the document served (`enabled: true`)                | `ApiIT`                      |
  | a stale committed document                           | `OpenApiDocumentIT`          |
  | simple schema names / no required fields             | `OpenApiDocumentIT` (each)   |
  | test routes in the document                          | `OpenApiDocumentIT` (*)      |
  | the token to any origin's `/api/` / to every request | the interceptor test (each)  |
  | everything to `sessionStorage`                       | the `MemoryStorage` test (*) |
  | the sign-in values kept after the sign-in            | `MemoryStorage` and browser  |
  | the library's `sessionStorage` storage               | the browser test             |
  | no sign-in check before the first navigation         | the browser test (the loop)  |
  | members see "Approvals"                              | the menu test                |
  | no `autoCsp`                                         | the build's CSP check        |
  | edited API types                                     | `npm run api:check`          |

  (*) First survived: the route test accepted any `/api/` path, and the storage test's input had no value that must
  stay in memory. Both tests were made stricter, then caught it.

### The code, with its comments

The token's only way out (`api-token.interceptor.ts`):

```ts
/** Whether {@code url} goes to this origin's /api/ (relative URLs are this origin). */
export function isOwnApi(url: string, origin: string): boolean {
  let target: URL;
  try {
    target = new URL(url, origin);
  } catch {
    return false;
  }
  return target.origin === origin && target.pathname.startsWith("/api/");
}
```

What survives the redirect, and for how long (`memory-storage.ts`):

```ts
const signedIn = data !== null && data['authzData'] !== undefined && data['authzData'] !== '';
...
if (signedIn || Object.keys(redirect).length === 0) {
  sessionStorage.removeItem(MemoryStorage.PREFIX + key);
} else {
  sessionStorage.setItem(MemoryStorage.PREFIX + key, JSON.stringify(redirect));
}
```

## A6b: the week view

### What was built

- `/week` and `/week/:weekStart`: the member's week, day by day: the entries, the day and week totals, the week's
  state and the reviewer's comment; add, change and delete an entry; copy the previous week; submit and withdraw.
- `src/app/week/calendar.ts`: "today" in the tenant's time zone, the week from the tenant's first day, date arithmetic
  on `YYYY-MM-DD` strings in UTC, `Intl` formats with one locale.
- `src/app/week/duration.ts`: `1:30`, `1.5`, `1,5`, `90m` to minutes, and minutes to `7:30`.
- `TenantService` (`GET /api/tenant`, readable by every member), `WeekApi`, problem texts from `problem+json`.
- A browser test against the whole local stack: a member adds an entry (`0:20`, rounded by the API to `0:15`), the total
  grows, the entry is deleted.
- **CI:** the Maven Wrapper's Maven is cached (see below).

### Why: the decisions

Decided for A6 (Szino): an English interface with `Intl` formats; the first day of the week from the tenant setting, not
the browser locale; "today" and "the future" in the tenant's time zone; a unit test with a browser in another time
zone.

Found while building, decided by best practice:

- **Dates are strings, not `Date` objects.** A `Date` is an instant, and every getter reads it in the browser's time
  zone, so a date could move by a day. Dates stay `YYYY-MM-DD`; arithmetic uses `setUTCDate` and formats use
  `timeZone: 'UTC'`. Rejected: a date library (`date-fns-tz`, Luxon: about 20–70 kB for three functions that `Intl`
  already has); the `Temporal` API (not in every browser the users have yet).
- **"Another time zone" in a unit test:** the tests run in Node, which reads `TZ` again when it changes. The spec sets
  it to Kiritimati (UTC+14, the browser already on the next day), and to Budapest (summer time) and Los Angeles (west
  of UTC) for one test each; the first assertion of each checks that the time zone took effect, so the test cannot
  pass by accident. Rejected: a `TZ=` in the npm script (a plain `ng test` would then prove nothing, silently).
- **One interface locale, `en-GB`**: day-month order and a 24-hour clock for European users, and English words.
  Rejected: the browser's locale (an English page with Hungarian day names); `en-US` (month first).
- **No week after the current one:** the API refuses entries after the end of this week, so "Next" stops there.
- **Who may change what stays the API's decision.** The page hides the buttons that would fail (`editable`, the state),
  and the API checks it again. A `409` of type `stale` reloads the week; any other refusal shows the API's detail and
  its field messages.
- **The entry form opens in the day's row**, not below the table: on a laptop screen the form at the end was out of
  sight (seen on a screenshot of the running app).
- **Every page is loaded on demand** (`loadComponent`). With the Material form fields the first load grew to 777 kB,
  over the 700 kB warning budget. Now it is 605 kB; the week page is its own chunk of 176 kB. The budget stays.
  Rejected: raising the budget again. With autoCsp, `'strict-dynamic'` should let a chunk that a trusted script loads
  run. Not measured yet: the browser tests use `ng serve`, a development build without the CSP. A8 measures the
  production build in a browser.
- **The browser tests now need the whole stack** (`docker compose up`), as the week test needs the API with the demo
  data. In CI, the `frontend-e2e` job builds the API image first (with the cached Maven), and compose uses it.

**The Maven Wrapper's download is cached in CI** (Szino's request). It failed twice in CI: once as a `429` (#12),
once as a failed `wget` (#14). Both times only a rerun helped. Now `~/.m2/wrapper` is kept with `actions/cache`,
keyed by the hash of `maven-wrapper.properties`, so one wrapper version is downloaded once, not in every job. In the
`backend` job `mvnw` uses it directly.

The Docker build already had a BuildKit cache mount on `/root/.m2`, and the wrapper's Maven lands there too:
`MAVEN_USER_HOME` is `$HOME/.m2` by default. But a fresh GitHub runner starts with an empty BuildKit cache, so that
mount helps only on a developer's machine. So the `image` and `frontend-e2e` jobs pass the cached copy into the build
with `--build-context mvnw-dists=$HOME/.m2/wrapper/dists`. The Dockerfile has an empty `mvnw-dists` stage of that
name, so a local `docker build` without the flag downloads as before.

Tested on a fresh builder with the network off for that step:

- with the copy, `mvnw` started Maven 3.10.3;
- without it, `mvnw` tried to download and failed.

Rejected: a layer cache in GitHub's cache (`cache-to type=gha`): it needs another action and exports every layer. Not
taken now: caching `~/.m2/repository` too. The `429` of #12 came from the wrapper download; the dependencies have not
failed so far.

### Deviations from the plan

- The browser tests need the whole local stack now, not only Keycloak.
- The CI cache of the Maven Wrapper (Szino's request during the phase).

### Results

- Frontend: lint, type check, 31 unit tests, the drift check, the production build with its CSP (first load 605 kB),
  3 browser tests against the local stack: all exit 0.
- Seen failing: 15 mutations, each caught by a unit test:

  | Mutation                                                 | Failing test            |
  | -------------------------------------------------------- | ----------------------- |
  | "today" from the browser clock / without the tenant zone | `calendar.spec` (each)  |
  | the week always starts on Monday                         | `calendar.spec`, page   |
  | days counted on the local clock                          | `calendar.spec` (*)     |
  | dates formatted in the browser's zone                    | `calendar.spec` (*)     |
  | "Next" allowed in the current week                       | `week-page.spec`        |
  | no week normalisation of a mid-week date                 | `week-page.spec`        |
  | edit buttons in a locked week                            | `week-page.spec`        |
  | "Submit" offered for a submitted week                    | `week-page.spec`        |
  | no reload after `stale` / `stale` not recognised         | `week-page.spec` (each) |
  | more than 24 hours accepted / the decimal comma not read | `duration.spec` (each)  |
  | the note not trimmed / the version not sent              | `week-page.spec` (each) |

  (*) Kiritimati has no summer time and is east of UTC, so these two first survived. The Budapest and Los Angeles cases
  were added for them. A first "browser clock" mutation (a date at noon) gave the right day by chance; it was rewritten
  to really use the browser's date.

### The code, with its comments

"Today" in the tenant's time zone (`calendar.ts`):

```ts
/** The date in {@code timeZone} at the instant {@code now}. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  ...
}

/** {@code days} later (or earlier): counted in UTC, so no daylight saving change moves it. */
export function addDays(date: string, days: number): string {
  const utc = toUtc(date);
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}
```

The cached Maven in the image build (`Dockerfile`):

```dockerfile
# Empty here: mvnw downloads Maven itself. CI passes its cached copy instead
# (--build-context mvnw-dists=~/.m2/wrapper/dists), ...
FROM scratch AS mvnw-dists
...
RUN --mount=type=cache,target=/root/.m2 \
    --mount=type=bind,from=mvnw-dists,target=/mvnw-dists \
    mkdir -p /root/.m2/wrapper/dists \
 && cp -a --update=none /mvnw-dists/. /root/.m2/wrapper/dists/ \
 && ./mvnw --batch-mode --quiet dependency:go-offline
```

## A7a, first commit: the Node version is enforced

A non-interactive shell (Claude Code's) has no nvm loaded and found the system's `/usr/bin/node` 20 before Node 24. In
A6b, `ng test` and `ng lint` then failed with exit code `3` (the Angular CLI refuses Node 20). Nothing had told npm that
Node 20 is wrong: with `"engines": {"node": ">=24"}`, `npm ci` on Node 20 only warned (314 `EBADENGINE` warnings,
exit code `0`).

- `engines` is `^24.15.0` (Angular 22's minimum on the 24 line) in `apps/frontend` and `apps/frontend/tools/openapi`.
- `engine-strict=true` in both `.npmrc` files: `npm ci` on Node 20 now stops at once (`EBADENGINE`, exit code `1`).
  Seen both ways: Node 20 exit `1`, Node 24 exit `0`.
- The version stays in one file, `apps/frontend/.nvmrc` (`24.22.1`), which CI's `setup-node` reads too. Rejected: a
  second `.nvmrc` in the repository root (two places to keep in step; nothing in the root runs Node).
- `CLAUDE.md` says to load nvm before every frontend command (`source "$HOME/.nvm/nvm.sh" && nvm use`).

## A7a: approvals, reports and a kind 429

### What was built

- `/approvals` and `/approvals/:id`: the weeks waiting for the approver; one week by day with its total, submit and
  decision times in the tenant's time zone; approve (optional comment) or reject (a comment is needed), with the version
  that was read.
- `/reports`: the period (default: this month so far, in the tenant's time zone), per project, person or week, a state
  filter; a stacked bar chart by state; a table with the totals per state; the CSV download.
- A kind 429: `parseRetryAfter`, `RateLimit` (a countdown signal), `rateLimitInterceptor`, a banner in the frame.
- `clock.ts` (`NOW`) and `http/problem.ts` (`problemText`, `isStale`) shared by the pages.
- Unit tests 31 → 55; browser tests 3 → 5 (the approvals and reports pages against the local stack).

### Why: the decisions

The A7 split is my decision (Szino: decide alone unless it is hard to undo or costly): A7a holds the pages that
managers and members use; A7b holds the admin pages and the audit log. Each is one reviewable pull request.

- **The chart is SVG drawn by the page.** It has stacked horizontal bars, the longest row at full width, and a legend
  with the state names, so colour is never the only sign. The table next to it holds the numbers. Rejected:
  - Chart.js (about 200 kB; draws on a canvas, which a screen reader cannot read);
  - ngx-charts (D3, its own inline styles; A8 has to make the CSP work with Material's styles already).
- **The CSV comes through `HttpClient` as a blob**, then a temporary `<a download>`. A plain link would carry no token
  (the token is only in memory, by design). The file name comes from `Content-Disposition`, and only a plain name is
  taken (`[\w.-]+`), never a path.
- **The 429 counts down; nothing is retried by itself.** The limit is per tenant at the gateway, so an automatic retry
  from every open tab would keep the tenant over it. The wait comes from `Retry-After`:
  - seconds or an HTTP date;
  - 30 seconds when the header is missing or unreadable;
  - at most 10 minutes;
  - a shorter wait never replaces a longer one.

  An HTTP date must have letters: `Date.parse('-5')` reads a year. A unit test found this.

- **The report period is checked in the page first** (end after start, at most 366 days, at least one state), so a
  wrong period gets a clear sentence before any request. The API checks the same again.
- **All states checked sends no `status` parameter**: that is the API's default, and the URL stays short.
- **Approvals follow the API:** the decision buttons show only with `canDecide` on a submitted week. A `409` (stale, or
  decided by someone else) reloads the week and the list.
- **The browser test of approvals decides nothing.** A decision would use up the demo data's submitted weeks, and the
  test could not run twice. The request of a decision is a unit test; its rules are the API's integration tests
  (`TimesheetsIT`).
- The native date inputs show the browser's own date format; the page reads and sends `YYYY-MM-DD`.

### Deviations from the plan

- A7 is split in two (A7a, A7b).
- The first commit makes npm refuse a wrong Node (see the section above), asked for by Szino after A6b.

### Results

- Frontend: lint, type check, 55 unit tests, the drift check, the production build with its CSP, 5 browser tests
  against the local stack: all exit 0. Backend, image, smoke test and compose check as in the pull request.
- Seen failing: 18 mutations, each caught by a unit test:

  | Mutation                                                     | Failing test               |
  | ------------------------------------------------------------ | -------------------------- |
  | `Retry-After` ignored / no upper bound / a shorter wait wins | `rate-limit.spec` (each)   |
  | a year read as an HTTP date                                  | `rate-limit.spec`          |
  | the 429 sentence taken from the body                         | `rate-limit.spec`          |
  | no banner                                                    | `app.spec`                 |
  | a blank approval comment sent / rejecting without a reason   | `approvals-page.spec`      |
  | `canDecide` ignored / no reload after a conflict             | `approvals-page.spec`      |
  | the decision time in the browser's zone                      | `approvals-page.spec` (\*) |
  | the report month from the browser's zone                     | `reports-page.spec`        |
  | every state sent / the chosen states ignored                 | `reports-page.spec`        |
  | no 366-day check / a path taken as the file name             | `reports-page.spec`        |
  | bars scaled by the total, not the longest row                | `reports-page.spec` (\*)   |
  | weeks shown as a date, not as their days                     | `reports-page.spec`        |

  (\*) First survived:
  - the approvals test ran in the machine's own time zone, which was the tenant's (Budapest); it now runs in
    Kiritimati;
  - the chart test compared two bars, and a ratio is the same at any scale; it now also checks that the longest bar
    fills the width.

  One mutation did not compile at first (my mistake); it was rewritten and then caught.

## A7b: the admin pages and the audit log

### What was built

- `/admin` with four tabs (`mat-tab-nav-bar`, each tab its own lazy route):
  - **Members:** edit the name, role, approver and active;
  - **Projects:** create, edit (name, lead, archived), the people on each, add and remove;
  - **Settings:** name, time zone, first day of the week, rounding;
  - **Audit log:** newest first, "Older entries" with the API's cursor.
- `AdminApi`, `formatInstant` (moved to `calendar.ts`, shared with the approvals page), `TenantService.set`.
- The placeholder page is gone: every route has its page.
- Unit tests 55 → 76; browser tests 5 → 6 (an admin goes through the four tabs, changing nothing).

### Why: the decisions

- **One admin page with tabs, each tab a route** (`/admin/members`, ...): a tab can be linked and reloaded, and the
  browser's Back works. Rejected: tabs without routes (`mat-tab-group`): a reload always opens the first tab.
- **The rules stay in the API.** The page offers only what can work: approvers and leads are active admins and
  managers, never the member themselves; the people offered for a project are active and not on it yet; an archived
  project offers no "Add". The API checks it all again (`AdminApiIT`). A refusal shows the
  API's detail and its field messages, and the form stays open to fix it. Only a `stale` answer closes it and reads
  the list again.
- **The first day of the week is shown locked** when the API says `weekStartLocked`. The form still sends it
  (`getRawValue`), because the API needs the whole settings.
- **Saved settings are used at once** (`TenantService.set`): the week view and the reports follow the new time zone
  without a reload.
- **Time zones from the browser** (`Intl.supportedValuesOf('timeZone')`, the IANA names the API checks). The current
  one is kept in the list even if a browser lacks it.
- **Audit details are shown as one line of JSON text**, never as HTML: the details hold names that people typed.
- **The admin browser test changes nothing:** the tenant settings are shared by every test, and a fresh database comes
  in A8.

### Decided for A8 (Szino)

- The browser tests run on a fresh database: before each run the stack goes `down -v` and up with the demo seed.
- With that, a real decision (approve) is tested in the browser, and it can be repeated.
- **Every test that changes data uses its own demo user**, so the tests can run in parallel and none depends on the
  order of another. Rejected: `workers: 1`, which would only hide such a dependency.

### Deviations from the plan

- No deviation from A7's scope; the admin browser test is read-only until A8.

### Results

- Frontend: lint, type check, 76 unit tests, the drift check, the production build with its CSP, 6 browser tests
  against the local stack: all exit 0. Backend, image, smoke test and compose check as in the pull request.
- Seen failing: 19 mutations, each caught by a unit test:

  | Mutation                                                                  | Failing test         |
  | ------------------------------------------------------------------------- | -------------------- |
  | a member may approve themselves / plain members offered as approver       | `members-page.spec`  |
  | the version not sent / the name not trimmed                               | `members-page.spec`  |
  | no reload after `stale` / the form closed on any refusal                  | `members-page.spec`  |
  | plain members offered as lead                                             | `projects-page.spec` |
  | people already on the project, or deactivated, offered                    | `projects-page.spec` |
  | people added to an archived project / removing with `PUT` / no version    | `projects-page.spec` |
  | the first day editable when locked / the locked value not sent            | `settings-page.spec` |
  | the saved settings not used / the current time zone dropped               | `settings-page.spec` |
  | the audit cursor not passed / the details as markup / the browser's clock | `audit-page.spec`    |

  One mutation did not compile at first (it used a pipe that was not imported); it was rewritten and then caught.

## A8: the web edge, the security headers measured in a browser, browser tests on a fresh database

### What was built

- **`apps/frontend/security-headers.json`: the one place for the security headers.** Two outputs are made from it by
  `scripts/security-headers.mjs` (5 tests, `npm run test:scripts`):
  - `security-headers.conf`: the nginx lines of the local edge;
  - `headers.json`: name and value of each header, for the CloudFront response headers policy of the platform phase.
- **The local web edge:** `apps/frontend/Dockerfile` (the production build, then `nginxinc/nginx-unprivileged`, both
  pinned by digest) and `edge/nginx.conf`. It serves the static files and sends `/api/` to the API, as CloudFront's
  path routing will. In `apps/compose.yaml` as `web` on `127.0.0.1:8000`, UID 10001, read-only root filesystem.
- **Roboto from this origin** (`@fontsource/roboto` 5.3.1, latin 300/400/500) instead of Google Fonts; the unused
  Material Symbols link is gone.
- **The production build writes no inline script and no inline style:**
  - `autoCsp` is off (Szino's decision, below);
  - `inlineCritical: false`, `fonts: false`;
  - a test checks the built `index.html` (`npm run test:build`, in CI after the build).
- **The demo realm** also allows the edge's origin (`http://localhost:8000`).
- **Browser tests:**
  - they run against the edge;
  - each fails on any CSP violation (`e2e/fixtures.ts`);
  - they run on a fresh database (`apps/scripts/e2e.sh`, the same in CI);
  - every data-changing test has its own demo user;
  - two new tests: a real approval, and admin changes.
- **A bug the new approval test found:** after a decision the "approved" message vanished at once. `/approvals` and
  `/approvals/:id` are now one route (`approvalsMatcher`), so the page stays and keeps its message.
- **CI:**
  - the frontend job runs the generator on the build;
  - `frontend-e2e` runs `apps/scripts/e2e.sh`;
  - `compose-check.sh` starts only the API's stack;
  - Dependabot watches the edge's base images.

### The headers, as the local edge sends them

```text
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
  style-src-attr 'none'; font-src 'self'; img-src 'self'; connect-src 'self' http://localhost:8180;
  object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
Strict-Transport-Security: max-age=63072000; includeSubDomains
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: accelerometer=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(),
  microphone=(), midi=(), payment=(), publickey-credentials-get=(), usb=()
```

### Why: the decisions

- **The headers come from the edge, not from a `<meta>` tag.** A policy in `<meta>` cannot carry `frame-ancestors`
  (the browser ignores it there), and HSTS and the other headers exist only as headers. With autoCsp off, the build
  has no `<meta>` policy either, so there is one policy, not two that the browser would combine.
- **One file, two outputs.** Rejected: the headers written by hand into `nginx.conf` now and into Terraform later; two
  copies drift apart, and the local measurement would no longer prove anything about production.
- **`script-src 'self'`, and autoCsp off (Szino's decision after the first version of this pull request).**
  - The first version kept autoCsp, as asked, and hashed its inline loader. It worked (the hash was the same as
    autoCsp's), but the loader names `main-<hash>.js`, so its hash, and with it the policy, changed with every build.
    On CloudFront the policy would then have to change with every deployment, in a careful order.
  - With autoCsp off, `index.html` loads the app with `<script src="main-….js" type="module">` and has no inline
    script: `script-src 'self'` is as strict, and the policy is the same for every build.
  - **The guard:** a test fails if the built `index.html` has an inline `<script>` (`scripts/built-index.check.mjs`,
    `npm run test:build`, in CI after the build). The generator refuses one too. So a later inline script fails in
    CI, not in production. Beasties' critical CSS wrote one, so `inlineCritical` is off.
- **`style-src 'self' 'unsafe-inline'`: measured, not assumed.** With `style-src 'self'`, every browser test ran with
  a stricter policy:
  - 166 violations, all `style-src-elem`, all inline `<style>` elements, on every page;
  - 28 different `<style>` elements, written at run time: 15 by Angular Material (128 kB), 2 by the CDK, 10 by our
    components (11 kB) and one empty;
  - without them the app works, but nothing is laid out: the menu, the tables and the buttons are plain browser
    HTML, one under the other (seen on a screenshot of every page);
  - `style-src-attr` had **no** violation: Angular sets styles through the CSSOM, which a policy does not block.
    So `style-src-attr 'none'` is added: inline `style="..."` attributes stay blocked.

  Rejected:
  - **a nonce:** a new nonce per response, which a static S3 site behind CloudFront cannot give;
  - **hashes of the `<style>` elements:** their text holds component ids made at run time, and which of them appear
    depends on the page. Any one missed (a dialog, an error state) would break the look in production only;
  - **our styles moved into the global stylesheet:** Material's 15 elements would stay.

  The risk accepted: injected CSS can change the look and, with attribute selectors, leak some page text to an
  allowed origin. It cannot run code: `script-src` stays strict. Angular escapes every value it puts into the page,
  and the app writes no HTML of its own (the audit details are text, A7b).

- **Fonts from this origin:** `font-src 'self'` is enough, and no visitor's IP address goes to a third party.
- **`connect-src 'self'` and the identity provider's origin, from `config.json`.** The same file the app reads at
  start, so the policy follows the environment. The generator refuses a non-HTTPS provider outside `localhost`.
- **The rest:**
  - `default-src 'self'`, `img-src 'self'`;
  - `form-action 'self'` (the app posts no form; Keycloak's login form is on Keycloak's page, under Keycloak's
    policy);
  - `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`.
- **The other headers:**
  - **HSTS** for two years with `includeSubDomains`. It has no effect on `http://localhost` but is in the file. No
    `preload`: it is hard to undo, so it is a decision for when the domain is known;
  - **`no-referrer`:** nothing in the app needs a `Referer`;
  - **`Permissions-Policy`** denies the powerful features, none of which the app uses;
  - **no `X-Frame-Options`:** `frame-ancestors` replaces it in current browsers.
- **The same headers on `/api/` answers.** The edge hides the API's own copies (Spring Security sends some), so each
  header appears once.
- **Violations collected in every page the test opens,** across navigations and on Keycloak's pages too
  (`exposeBinding` and an init script). A test with any violation fails. Keycloak's pages had none.
- **A fresh database for every run: `apps/scripts/e2e.sh`, used by CI as well.**
  - Rejected: a Playwright global setup calling Docker. The tests run inside Playwright's image, without Docker, and
    nothing in `apps/` could use the root `compose.yaml` then (A9 moved it into `apps/`).
  - The script pins the Playwright image by digest. It stops if the image's version is not `@playwright/test`'s, so a
    Dependabot update of the package shows the image needs the same update.
- **Each data-changing test has its own demo user (Szino's decision), not `workers: 1`.** Locally they ran with 6
  workers:

  | Test                                    | User                         | Changes                        |
  | --------------------------------------- | ---------------------------- | ------------------------------ |
  | the week: add and delete an entry       | Kata Yarrowdale (Lindqvale)  | her own week                   |
  | a real approval                         | Tilda Umberlee (Lindqvale)   | Cili Thornaby's week           |
  | admin changes: settings, project, audit | Felix Ashcombe (Brackenmoor) | a tenant no other test uses    |
  | sign-in, reports, approvals, admin      | Cili, Zoltan, Rita           | nothing (read only, may share) |
  - Tilda approves only Cili Thornaby's week. An admin may decide on any week but their own, so Tilda's list also
    shows Rita's members' weeks; the approvals read test uses those, and they must stay.
  - The admin changes run in another tenant: the time zone and rounding of Lindqvale are read by every other test.

### Deviations from the plan

- **autoCsp is off**, though A8 asked for its hashes: measuring showed the policy would change with every build (see
  above; Szino's decision, `project-questions.md`, A8).
- **The browser tests wait 10 s, not 5 s, for an expectation** (`playwright.config.ts`). The stack is new for every
  run, so the API answers its first requests cold, with half a CPU, while every worker signs in at once. Two runs
  failed on this: the edge logged `499` (the browser gave up), and the API's own log showed the first 18 requests
  taking 4.1 to 5.4 s, all ending at the same moment. Measured apart:
  - cold, one request: 0.45 s; cold, six at once: 1.5 s;
  - after one warm-up sign-in, all 8 tests passed.

  It is the cold start under the parallel load, not the change. Rejected:
  - a warm-up step in `apps/scripts/e2e.sh`: it would hide the cold path and repeat the sign-in in shell;
  - fewer workers: it would also hide it.

- The Material Symbols font was linked but never used: removed rather than self-hosted.
- `compose-check.sh` now starts only the API's stack; the edge is checked by the browser tests.

### "Before the platform" additions (CloudFront)

In the final list: `docs/before-the-platform.md` (A9).

- **The response headers policy** is made from `headers.json` of the build being deployed, with "override origin" on,
  attached to both behaviours (S3 and `/api/*`).
- **Cognito has two origins:** the issuer (`https://cognito-idp.<region>.amazonaws.com`) and the hosted UI domain,
  where the token endpoint is. `connect-src` needs both; today the generator adds only the issuer's. Add the second
  from `config.json` or from the provider's discovery document.
- **Caching:** `index.html` and `config.json` with `no-cache`; the hashed files may be cached for long.
- **Unknown paths get `index.html`** (the app's routes), but never under `/api/`.
- **HSTS `preload`:** decide when the domain is known.

### Results

- Seen failing: each stricter policy below was built into the edge, and the browser tests ran on a fresh database. The
  tests failed every time, and the violations named exactly the directive:

  | Mutation                              | Violations                                            |
  | ------------------------------------- | ----------------------------------------------------- |
  | `style-src` without `'unsafe-inline'` | `style-src-elem`                                      |
  | `font-src 'none'`                     | `font-src`                                            |
  | `connect-src` without the provider    | `connect-src`                                         |
  | `img-src 'none'`                      | `img-src`                                             |
  | (not a policy) two approvals routes   | none: the approval test fails on the vanished message |

- Seen failing: an inline `<script>` added to `src/index.html` made `npm run test:build` fail (and the generator
  refused the build).

- The exit codes of every check are in the pull request.

### The code, with its comments

`scripts/security-headers.mjs`: the build may have no inline script, so one policy fits every build.

```js
/** The inline scripts of a page (a script with src= is not inline). */
export function inlineScripts(html) {
  return [...html.matchAll(INLINE_SCRIPT)]
    .filter(([, attributes = ""]) => !/\ssrc\s*=/i.test(attributes))
    .map(([, , body]) => body);
}
```

`e2e/fixtures.ts`: every test fails on a violation.

```ts
await page.exposeBinding(
  "__reportViolation",
  (_source, violation: Violation) => {
    violations.push(violation);
  },
);
await page.addInitScript(() => {
  document.addEventListener("securitypolicyviolation", (event) => {
    /* report it */
  });
});
await use(violations);
expect(violations, "Content Security Policy violations").toEqual([]);
```

`app.routes.ts`: the list and one week are one route, so the page and its message survive a decision.

```ts
export function approvalsMatcher(
  segments: UrlSegment[],
): UrlMatchResult | null {
  if (segments[0]?.path !== "approvals" || segments.length > 2) {
    return null;
  }
  return segments.length === 2
    ? { consumed: segments, posParams: { id: segments[1] } }
    : { consumed: segments };
}
```

## A9: the wrap-up

### What was built

- **`apps/` is self-contained** (Szino's decision during A9): the platform repository takes over `apps/` alone.
  - `compose.yaml` moved to `apps/compose.yaml`; `scripts/` moved to `apps/scripts/`; `.sdkmanrc` moved to `apps/api/`
    (`CLAUDE.md` already named it there).
  - Only repository-level files stay in the root: `.github`, `docs`, `README.md`, `CLAUDE.md`, `LICENSE`, the ignore and
    editor files.
  - **The check:** `.github/scripts/check-apps-self-contained.py`, a CI step of `lint`.
- **gitleaks in CI,** pinned by digest, over the whole history (it was run by hand before, once with `:latest`).
- **The Maven repository for the image builds:**
  - `backend` saves `~/.m2/repository`;
  - `image` and `frontend-e2e` restore it and pass it as the `maven-repo` build context, like the wrapper's
    `mvnw-dists`.
- **The memory measured again with real endpoints** (A1b's promise): `apps/scripts/measure-load.sh`. The sign-in it
  uses is shared with `compose-check.sh` (`apps/scripts/oidc-sign-in.sh`).
- **`docs/before-the-platform.md`:** the final list, grouped. The cold start is on it, with readiness, the
  `startupProbe` and `minReplicas`.
- The closing state of `README.md`; check questions on "worker", the `apps/` rule and the cold start.

### Why: the decisions

- **The check of `apps/`** resolves every run of `../` from the file's own folder; climbing above `apps/` fails.
  - Rejected: a list of forbidden names (`docs/`, `.github/`). Comments that point to the notes are harmless, and a list
    would miss a new name.
  - Known limit: a path relative to another folder (a script's working folder) is judged from the file's folder. Here
    those folders are always at the same depth or deeper, so it errs on the safe side.
- **All four root scripts moved,** not only the two named: `oidc-sign-in.sh` and `measure-load.sh` use the stack too.
- **Only `backend` saves the Maven repository.** Its `verify` and `dependency:go-offline` fill it fully. `image` and
  `frontend-e2e` use `actions/cache/restore`, so a partial repository can never be saved under the key.
- **The load measurement has a warm-up phase.** With half a CPU the JIT needs minutes: in one JVM, three rounds of 15 s
  gave `/api/me` 27, 84, then 153 requests a second. A single 60 s run measured mostly the warm-up (about 25 requests
  a second in all).
- **Readiness stays "can answer", not "is fast".** The cold start is answered by copies (at least two pods, `maxSurge`)
  and by no CPU limit. Rejected: a warm-up before ready, which needs a guess of "fast enough" and a token.

### Measurements

The memory, `apps/scripts/measure-load.sh 90`:

- the API as compose runs it: half a CPU, 768 MiB;
- the biggest demo tenant, an admin, a manager and a member;
- 16 connections on `me`, `tenant`, a week, a quarter's report, `approvals`, `audit` and `members`.

| What                                          | Result                                                   |
| --------------------------------------------- | -------------------------------------------------------- |
| working set after the start                   | 200 MiB                                                  |
| highest working set (warm-up and warm phases) | **288 MiB**, 38 % of 768 MiB (A1b, `/api/version`: 199)  |
| first six requests at once after a restart    | 1.0–1.1 s each (A8, fresh stack and six browsers: 5.4 s) |
| the next six                                  | 0.37–0.56 s                                              |
| warm phase, all endpoints                     | about 59 requests a second, mean 210–350 ms, no error    |

The limit stays at 768 MiB: far below the 85 % at which it would go up. ApacheBench ran on the same machine, so the
throughput is a lower bound, not a sizing number.

The Maven repository as a build context, measured on two new, empty BuildKit builders:

| Build stage             | `dependency:go-offline` | The whole stage |
| ----------------------- | ----------------------- | --------------- |
| with `maven-repo`       | 4.1 s                   | 27 s            |
| without (Maven Central) | 28.7 s                  | 51 s            |

### Deviations from the plan

- `.sdkmanrc` moved to `apps/api/`: it was in the root, though `CLAUDE.md` said `apps/api/.sdkmanrc`.
- The two extra scripts moved with the two named (above).

### Results

- Seen failing:
  - the `apps/` check, with three `../` from `apps/frontend/e2e/demo.ts` and one from `apps/compose.yaml`;
  - gitleaks, with a token-shaped string in a scratch folder.
- The exit codes of every check are in the pull request.

### The code, with its comments

`.github/scripts/check-apps-self-contained.py`:

```python
def escapes(path: str, text: str) -> list[str]:
    """The "../" runs in text that climb above apps/ from the folder of path (apps/...)."""
    depth = len(PurePosixPath(path).parent.parts) - 1  # folders below apps/
    found = []
    for match in UP.finditer(text):
        ups = match.group(0).count("..")
        if ups > depth:
            line = text.count("\n", 0, match.start()) + 1
            found.append(f"{path}:{line}: {ups} x '../' from depth {depth}")
    return found
```

`apps/api/Dockerfile`: the cached repository comes in like the wrapper's Maven.

```dockerfile
# Empty here too: Maven downloads them. CI passes the repository its backend job saved
# (--build-context maven-repo=~/.m2/repository), for the same reason as above (A9).
FROM scratch AS maven-repo
...
    --mount=type=bind,from=maven-repo,target=/maven-repo \
 && cp -a --update=none /maven-repo/. /root/.m2/repository/ \
```

## After A9: one PostgreSQL pin

The last app pull request before the platform repository.

### What and why

- **`TestDatabase` reads the PostgreSQL image (tag and digest) from `apps/compose.yaml`,** as `KeycloakIT` reads the
  Keycloak image from its Dockerfile. Until now it was pinned twice, and a Dependabot update of `apps/compose.yaml` had
  to be copied by hand. A9 moved the compose file into `apps/`, so the tests may read it.
- **The smoke test and `measure-startup.sh` read it there too:** they had a third and fourth copy, which Dependabot
  never updated.
- **`measure-startup.sh` could not start the app any more:** since A3 the identity provider's settings are
  required, and the script did not pass them, so it waited for `/healthz` until its timeout. I found this when I ran it
  for this change. It now passes invented `idp.example.com` values: the keys are read only at the first token.
- **The reader refuses** no PostgreSQL image, one without a digest, and two different ones (the `postgres` and
  `db-bootstrap` services must agree). The scripts have the same guard.
- Rejected: a YAML anchor for the two services. Dependabot updates every line of the file anyway, and the reader
  checks that they agree.
- **`CLAUDE.md` closes the repository:** further work happens in `timeledger-cloud-native`; app changes are made here
  and taken over with `git archive` of `apps/`.

### Results

- `TestDatabaseTest` (4 tests). Seen failing, with the Java test and the script guard each:
  - `db-bootstrap` given another digest;
  - the `postgres` service without its digest.
- The start, measured again with the fixed script (image of this branch, 768 MiB):

  | CPUs | Runs | healthz ms (median / worst) | Spring start ms (median / worst) | Working set MiB (start / load) |
  | ---- | ---- | --------------------------- | -------------------------------- | ------------------------------ |
  | 0.5  | 5    | 14899 / 18009               | 12549 / 14306                    | 205 / 212                      |
  | 0.5  | 2    | 14381 / 16111               | 11858 / 13390                    | 204 / 219                      |
  | 1    | 3    | 6644 / 6739                 | 5410 / 5592                      | 207 / 220                      |

  It is slower than A1b (12.5 / 13.7 s at 0.5 CPU), which measured the app before the identity provider and the
  business endpoints. By A1b's rule (twice the worst start of all runs), the `startupProbe` on the platform list grows
  from 30 s to 40 s (`failureThreshold: 20`). Rejected: keeping 30 s. 18 s leaves less than a margin of two, and the
  numbers drift between sessions (A1b).

- `apps/scripts/e2e.sh` failed once: in `admin-changes.spec.ts` the "Add a person" list stayed empty (no option within
  30 s), as if the members had not loaded. The next two runs passed (8/8). The trace was lost, because my clean-up
  removed `test-results/` after the run. This change does not touch the frontend or the API code. It is not fixed;
  it is written down so the platform repository can watch for it.
- The exit codes of every check are in the pull request.

### The code, with its comments

```java
/** The one pinned PostgreSQL image of a compose file; refuses none, an unpinned one, or two. */
static String postgresImage(String compose) {
  Matcher matcher = POSTGRES.matcher(compose);
  List<String> images = matcher.results().map(match -> match.group(1)).distinct().toList();
  if (images.size() != 1 || !PINNED.matcher(images.getFirst()).matches()) {
    throw new IllegalStateException(
        "apps/compose.yaml must name exactly one PostgreSQL image, pinned by digest: " + images);
  }
  return images.getFirst();
}
```

## After A9: a browser test that failed by the calendar (2027-01-02)

`e2e/reports.spec.ts` opened the reports page, which shows this month so far, and expected time in it. The demo data
ends on the current week's Wednesday, as if it were Wednesday evening. On Saturday 2 January 2027 that was 30
December, so January was empty and the test failed, in the platform repository's CI, with the same app code that had
passed on 31 December. The same happens on other days too, always at the start of a month.

- **Fixed in the test, not in the app:** an empty report in the first days of a month is right. The test now asks for
  the last four weeks, which always have time in them, and still checks that the page opens with this month.
- **Rejected:** other demo data (every other test relies on it as it is); a retry (it would fail again on the same day).
- The fix was made in
  [timeledger-cloud-native](https://github.com/SziNo/timeledger-cloud-native) first and passed there; this is the same
  file, so the two copies of `apps/` stay alike here.
