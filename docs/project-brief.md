# Timeledger: the brief for Claude Code

> Read this whole file before doing anything. It is the brief of the project: who I am, what we build, how you work,
> in which order, and what two earlier projects taught us. If something said later in our conversation contradicts
> this file, the later word wins. Start with section 10, "How to start".

---

## 1. Context: who I am, and why this project is an experiment

- I am **Szino** (GitHub: `SziNo`), a junior DevOps engineer. **Talk to me in Hungarian.** Everything in the
  repository (code, comments, docs, commit messages, pull requests) is in **English**, in plain, simple language.
- I built my own EKS platform, `eks-platform-template` (https://github.com/SziNo/eks-platform-template), and two
  projects on it: `helpdesk-cloud-native` (my own app, by hand) and `feedback-insights-cloud-native`, whose app
  (`SziNo/feedback-insights`) **Claude Code built from a brief like this one**. That worked: this is the second round.
- **You build the application** (this repository). **Putting it on the platform** (Terraform, Kubernetes manifests,
  the deploy, the live test) **is done later by me, in a chat**, in a separate repository made from the template.
  Design the app so that step is easy (section 6). Everything DevOps (the gateway, the CSP, rate limits, Dependabot,
  the deploy) belongs to the platform, not here.
- The bar is high: clean structure, tests that mean something, security by default, docs a reviewer can follow. I
  review every phase before it is merged. Where you had to guess or choose, say so.
- The app does not have to be a perfect product: **its job is to show the platform**. Prefer a smaller, solid feature
  set over a wide, shallow one.

## 2. How you work

### Phases, plans, reviews

- **One phase at a time** (section 9). Before a phase: **plan mode**, a short plan (files, order, decisions with the
  rejected alternatives), and **wait for my OK**. Then build it, run every check, update the docs, open a pull request.
- **Stop after every phase.** I review the pull request and merge it myself. **Never merge, never push to `main`
  directly, never force-push.**
- Use a task list for the steps of a phase, so I can follow where you are.
- **Ask when a decision is mine** (scope, a paid service, anything hard to undo). Decide yourself where best practice
  is clear, and write the reason in the notes.
- **Small, reviewable pull requests:** one phase, or part of one if it grows big. A pull request description says
  what, why, how it was checked, and what is left.

### Checks before every pull request

| Area              | Checks                                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------- |
| backend           | the build with its static checks, the unit tests, the integration tests against a real PostgreSQL 18 (Testcontainers) |
| frontend          | lint, type check, tests, production build                                                                             |
| Docker            | the image builds, runs as UID 10001 with a read-only root filesystem, starts and stops cleanly                        |
| workflows         | `actionlint`, `uvx zizmor` clean                                                                                      |
| Markdown and YAML | `npx --yes prettier@3 --check`                                                                                        |

- **Never pipe a check's output without `set -o pipefail`** (or without saving the exit code first). `| tail` hid a
  failing test run three times in the previous project: the pipe's exit code is the last command's.
- **Commit only after an explicit "all green"**: every check run, each exit code seen and stated as 0. A check that
  could not run is reported as "not run" with the reason, never as "passed".

### Documentation (in every pull request)

- `docs/project-notes.md`: what was built, why (decisions with the rejected alternatives), how it works (short code
  excerpts), the results (test counts, sizes, timings). Every phase ends with `### The code, with its comments`.
- `docs/project-questions.md`: check questions for me about the phase, answers under `<details>`.
- `docs/claude-code-log.md`: short and honest: what you did alone, where you were unsure, what I corrected, what
  went wrong.
- `README.md` and `apps/*/README.md` kept up to date. A count (tests, endpoints) is updated in the same pull request,
  or not written at all.

### Security (the repository is public)

- Never in git: `.env`, keys, credentials, tokens, real data. Only `*.example` files.
- No real account IDs, ARNs, e-mail addresses or names in code or docs. Use `123456789012`, `my-user`,
  `admin@example.com`, `203.0.113.10`, companies like "Example Ltd".
- Never read or print local credentials (`~/.aws`, `~/.config/gh`, tokens in the environment). No calls to real AWS
  services from this repository.
- GitHub Actions: `permissions: {}` at the top, least privilege per job, actions pinned to a full commit SHA (the
  version in a comment), `persist-credentials: false`, no `pull_request_target` with a checkout of the PR, no
  self-hosted runners.
- Dependencies pinned through the build tool's lock or a version catalog, and `package-lock.json`.

### Cost

Nothing in this repository creates paid cloud resources. Locally everything runs in Docker (PostgreSQL, Keycloak).

---

## 3. What we build

**Timeledger** (the name is decided: the repository `SziNo/timeledger`): **time tracking for teams, as a multi-tenant SaaS.**
Several companies ("tenants") use the same deployment. Their people log the hours they spend on projects; at the end
of the week they submit a timesheet, a manager approves or rejects it, and the reports show where the time went.

The point of the project, besides the app: **one company must never see another company's data**, and that is
enforced in three places, each on its own: the identity provider issues a token with the user's tenant, the gateway
checks the token before the request reaches the app (the platform), and **the database itself refuses rows of
another tenant** (PostgreSQL row-level security), even if the app's code had a bug.

It is not a payroll system and not an HR system. It should look clean and be pleasant to use, but not be bigger than
the two earlier apps.

---

## 4. The application

### 4.1 Stack

- **Backend:** Java **25** (LTS), **Spring Boot 4**, Spring Web (MVC), Spring Security as an **OAuth2 resource server**
  (JWT), Spring Data JPA (Hibernate), **Flyway**, Micrometer with the Prometheus registry, springdoc-openapi. Build:
  Maven or Gradle: propose one in A0 with the reasons (I lean to Maven: more common in the companies I apply to).
- **Database:** **PostgreSQL 18**, locally and in tests (Testcontainers, the same major version as production).
- **Identity:** any **OpenID Connect** provider. Locally **Keycloak** in Docker with an imported realm and demo users;
  later **Amazon Cognito** on the platform. **The app must not know which one it is**: the issuer URL, the audience
  and the names of the claims come from configuration.
- **Frontend:** **Angular** (the current major version), standalone components, signals, strict TypeScript; Angular
  Material for the components (propose otherwise if you have a strong reason). The OIDC login with Authorization Code
  - PKCE through a maintained, certified library. API types generated from the backend's OpenAPI document, with a drift
    check in CI.

### 4.2 Tenants, users, roles

- **Identity** (who someone is) comes from the token: `sub`, e-mail, name, and the **tenant** (a claim; its name is
  configurable, e.g. `custom:tenant_id` on Cognito, `tenant_id` on Keycloak).
- **Authorization** (what someone may do) lives in the app's database: a **membership** of a user in a tenant with a
  role: **admin** (members, projects, settings), **manager** (approves the timesheets of the projects they lead,
  reports), **member** (logs their own time, submits their week). A valid token without a membership gets a clear 403.
- The first sign-in of a member creates their user row ("just in time"). Users are created in the identity provider by
  the operator (a CLI command or the provider's own tools), never by the app: no admin credentials of the identity
  provider in the app.
- **Operator commands** (the same image, a different command): `migrate`, `create-tenant`, `add-member` (by e-mail,
  with a role), `seed-demo` (the demo tenants and data of 4.4).

### 4.3 Features

| Area            | What                                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Time entries    | a week view: add, edit, delete entries (date, project, minutes, a short note); quick copy of last week's rows                  |
| Timesheets      | submit a week; a submitted week is read-only; a manager approves or rejects with a comment; rejected weeks can be edited again |
| Projects        | admin: create, archive, assign members and a lead manager; members see only their projects                                     |
| Reports         | hours by project, by person, by week; filters; a CSV export (escape CSV injection); a simple chart or two                      |
| Members         | admin: list, change a role, deactivate (never delete history)                                                                  |
| Audit log       | who changed what and when, for entries, timesheets, roles; visible to admins                                                   |
| Tenant settings | the first day of the week, the rounding of minutes, the time zone                                                              |

### 4.4 The data

A deterministic generator (a fixed seed) for **3 demo tenants** of different sizes (for example 8, 25 and 60 people),
a few months of realistic entries (weekdays, holidays, a few overtime weeks, some rejected timesheets). The Keycloak
realm export for local runs holds the same demo users. The generator is a command of the image (`seed-demo`) and is
also used by the tests.

### 4.5 Tenant isolation in the database (the heart of the project)

- Every table that belongs to a tenant has a `tenant_id`, and **row-level security** is on and **forced**
  (`ENABLE` + `FORCE ROW LEVEL SECURITY`): a policy lets a session see and write only the rows of
  `current_setting('app.tenant_id')`.
- The app sets that setting **per transaction** (`SET LOCAL`, or `set_config(..., true)`), from the verified token,
  through one central piece of code, never by hand in a repository. A connection taken from the pool without it sees
  **nothing**.
- **Two database roles:** the **owner** (runs Flyway, owns the tables) and the **app's role** (no ownership, no
  `BYPASSRLS`, only the rights it needs). Their credentials come from separate environment variables: the migration
  and the app never share one.
- **Tests that prove it at the SQL level**, not only through the API: a query without the setting returns no rows; a
  query with tenant A's setting cannot read, update or insert tenant B's rows; the app's role cannot switch RLS off.

### 4.6 Local development

`docker compose up` starts PostgreSQL, Keycloak (with the realm import), the backend and the frontend behind a small
local gateway, so that the browser sees one origin (`/api/...` to the backend, everything else to the frontend), the
way CloudFront will do it later. The README explains the demo users and how to sign in.

---

## 5. Where it will run, so you design for it

You do **not** write Terraform, Kubernetes manifests or deploy workflows here; but these facts shape the app:

| Later, on AWS                                                                                              | What it means for the app now                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EKS, pods on spot nodes that can disappear with a 2-minute warning                                         | stateless processes, graceful shutdown on SIGTERM, nothing kept only in memory, safe to run 2-6 copies                                                           |
| the frontend on S3 + CloudFront; CloudFront sends `/api/*` to the backend                                  | a static build; the frontend calls **relative** `/api/...` paths; the backend serves its API under `/api`                                                        |
| a **strict Content-Security-Policy** set by CloudFront for every file (`default-src 'self'` and the like)  | no inline script, nothing loaded from another origin; **find out and document exactly what Angular needs** (styles: Angular adds `<style>` elements at run time) |
| **Cognito** as the identity provider; **the gateway (Envoy) checks the JWT** before the app                | the app checks the JWT too (defence in depth); issuer, audience, claim names from configuration                                                                  |
| a **rate limit per tenant** at the gateway                                                                 | nothing in the app; the frontend shows a 429 kindly (with `Retry-After`)                                                                                         |
| RDS PostgreSQL with TLS, two database users, the passwords from Secrets Manager (env variables)            | the connection parts and the TLS mode from environment variables; the CA bundle can be given by path                                                             |
| one image, run as `api`, and as `migrate` (an Argo CD hook before every deploy), and the operator commands | **one image**, the command decides; migrations **never** at start                                                                                                |
| Argo CD (GitOps); a Horizontal Pod Autoscaler on `api`; Karpenter                                          | quick, predictable start; requests and memory known; no local state                                                                                              |
| Prometheus, Loki, Grafana                                                                                  | JSON logs on stdout, metrics in Prometheus format, stable metric and log field names                                                                             |

### 5.1 The platform contract (follow it from the first commit)

- The API on **port 8080**; the health and metrics endpoints on a **separate management port** (e.g. 8081), not under
  `/api`, so they are never reachable through CloudFront.
- **`/healthz`** (the process is alive; it must **not** touch the database) and **`/readyz`** (the database answers),
  and **`/metrics`** (Prometheus) on the management port.
- A **non-root user (UID 10001)**, a **read-only root filesystem** (only `/tmp` writable; the JVM's temp directory
  there).
- **The JVM in a container:** memory from the container's limit (`-XX:MaxRAMPercentage`), the start time measured and
  written in the notes (the platform needs it for a `startupProbe`); propose a way to make it shorter (e.g. Java's AOT
  cache, class data sharing) and measure it.
- **JSON logs** on stdout. The request log has `logger`, `method`, `path` (the template, not the raw path), `status`,
  `durationMs`, `ip`, `tenant` (the id, never a name), `requestId`. Keep these names stable and documented.
- **Metrics with route templates** as labels (`/api/projects/{id}`, never `/api/projects/42`), tested through the real
  application context (see lesson 8 in section 7).
- **Graceful shutdown:** on SIGTERM the API finishes its requests within 25 seconds.
- **Configuration only from environment variables**, validated at start with a clear error.
- **The client IP** from `X-Forwarded-For`, trusted only from private address ranges (configurable).
- **Errors** in one format (`application/problem+json`, RFC 9457), never a stack trace to the client.
- The answers to `HEAD` requests on `GET` routes: decide and document it (the last project answered 405, which made
  `curl -I` checks misleading).

---

## 6. The repository

- **This folder** becomes the repository **`SziNo/timeledger`** (decided: `timeledger`), public, made in A0.
- **Layout:** `apps/api/` (the backend; one Dockerfile), `apps/frontend/`, `docker-compose.yml`, the local gateway,
  the Keycloak realm export, `.github/workflows/`, `docs/`. The same `apps/` layout as the template, so the folders can
  later be copied into the platform repository **without changes**: nothing in `apps/` may depend on a file outside it
  (the last project's smoke test read a config from the repository root, and broke when copied).
- **`CLAUDE.md`** (made in A0): the standing rules of section 2 and the platform contract of 5.1, short, so every
  session starts with them.
- **This file** moves to `docs/project-brief.md` in A0, unchanged: the brief the project started from.
- MIT license; commits with my GitHub noreply e-mail address, set for this repository only.

---

## 7. Lessons from the two earlier projects (do not repeat them)

1. **A pipe hides exit codes.** `set -o pipefail`, or no pipe. (Feedback Insights, three times.)
2. **A process that runs before the app** (the migration) has its own identity and needs nothing that only the app
   creates: the first deploy goes into an empty environment.
3. **Two copies must survive one node disappearing:** no state in the process, safe to run twice. The live test
   killed a node under load; nobody outside noticed. Keep it that way.
4. **The tests that found real bugs ran against a real database**, not mocks.
5. **A count in a README goes stale:** update it in the same pull request, or do not write it.
6. **The request log's and the metrics' names are the dashboard's whole basis:** keep them stable and documented.
7. **Liveness never depends on the database** (an outage would restart every pod at once); readiness does.
8. **A test is only as good as its likeness to the real wiring.** The last app labelled every request "unmatched" in
   production, while its test was green: the test added routes to the app directly, the real app used routers with a
   prefix. Test the metrics, the security filters and the tenant setting through the real application context.
9. **Everything that differs between environments comes from the environment**: URLs, issuer, client ids, model ids,
   queue URLs. With GitOps the manifests are in a public repository; anything with an account id in it cannot be
   there.
10. **`apps/*/README.md`** per app (endpoints, settings, commands, how to test) saved a lot of questions later.

---

## 8. Decisions I leave to you (propose, with the rejected alternatives)

- Maven or Gradle; JPA or jOOQ (JPA is the default; jOOQ only with a strong reason).
- How the tenant setting is applied to every transaction (a connection-level hook, a Hibernate interceptor, an aspect)
  and how a test proves it cannot be skipped.
- Where the frontend keeps its tokens (never `localStorage`), and how it renews them.
- How the API is versioned, if at all.
- The image: the base (a JRE image, or a distroless one), and whether `jlink` is worth it.
- What the frontend needs from the CSP, measured in a browser, written in the notes for the platform.

---

## 9. Phases

Each phase ends with a pull request, the docs updated (notes, questions, the experiment log) and my review.

| Phase  | What                                                                                                                                                                                                                                                                                                          |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A0** | the repository: the name, `git init`, `.gitignore`, `gh repo create SziNo/timeledger --public --source .`; `CLAUDE.md`; `docs/` with the three docs; this file → `docs/project-brief.md`; a README skeleton                                                                                                       |
| **A1** | the backend skeleton: settings, JSON logs, the request log, health and metrics on the management port, problem+json errors, the Dockerfile (8080, 10001, read-only), a smoke test, the first tests; a minimal CI and the repository's ruleset                                                                 |
| **A2** | the data model, Flyway, **row-level security with the two roles**, the isolation tests at SQL level, the generator and `seed-demo`                                                                                                                                                                            |
| **A3** | sign-in: the resource server, Keycloak in compose with the realm import, the tenant from the token, memberships and roles, the 403s; tests with signed test tokens                                                                                                                                            |
| **A4** | projects, time entries, the week view's API, validation, the audit log                                                                                                                                                                                                                                        |
| **A5** | timesheets (submit, approve, reject), reports, the CSV export                                                                                                                                                                                                                                                 |
| **A6** | the frontend frame: Angular, the OIDC login, the layout, the week view                                                                                                                                                                                                                                        |
| **A7** | the frontend: approvals, reports with a chart, the admin pages (members, projects, settings), the audit log, a kind 429                                                                                                                                                                                       |
| **A8** | the full `docker compose`; the complete CI (backend with Testcontainers, frontend, image, workflow lint, the OpenAPI drift); the CSP measured in a browser                                                                                                                                                    |
| **A9** | wrap-up: the docs, and the **"Before the platform" list** in the notes: everything the platform repository must provide (Cognito and its claims, the JWT check and the rate limit at the gateway, the two database users, the CSP, the start time for the `startupProbe`, the metric names for the dashboard) |

After A9 the experiment's part is done. The platform phases (`terraform/app` with RDS PostgreSQL, Cognito and the
secrets; the Envoy SecurityPolicy and rate limit; the manifests; Argo CD; the live test) happen in the platform
repository, in a chat, by me.

---

## 10. How to start

1. Read this whole file. If something is unclear or you think it is wrong, **ask first**.
2. Check with me, one by one: the name of the app and the repository (6), the stack choices of section 8 you want to
   settle now, the features and roles (4.2, 4.3), the demo data (4.4), the phases (9). Tell me if a version or a
   library in this brief is out of date.
3. Then phase **A0**, in plan mode first.
