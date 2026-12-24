# CLAUDE.md

Standing rules for every session. The full brief is `docs/project-brief.md`; the decisions made since then are in
`docs/project-notes.md`. A later word from Szino wins over both.

## Language

- Talk to Szino in **Hungarian**.
- Everything in the repository (code, comments, docs, commit messages, pull requests) is in **plain, simple English**.

## How we work

- **One phase at a time.** Before a phase: a short plan (files, order, decisions with the rejected alternatives),
  then **wait for Szino's OK**.
- Build it, run every check, update the docs, open a pull request, then **stop**.
- **Never merge, never push to `main`, never force-push.** Szino reviews and merges.
- Ask when a decision is Szino's (scope, a paid service, anything hard to undo). Where best practice is clear,
  decide and write the reason in the notes.
- Small, reviewable pull requests. The description says what, why, how it was checked, and what is left.
- Commits for this repository use `SziNo <91330415+SziNo@users.noreply.github.com>` (set in the local git config).

## Tool versions

- **Node:** the version in `apps/frontend/.nvmrc` (24). A non-interactive shell has no nvm and finds the system's
  `/usr/bin/node` (20) first, so every frontend command starts with
  `source "$HOME/.nvm/nvm.sh" && nvm use` (in `apps/frontend`). `engines` and `engine-strict=true` (`.npmrc`) make
  npm stop with `EBADENGINE` on a wrong Node instead of a warning.
- **Java:** `export JAVA_HOME=$HOME/.sdkman/candidates/java/current; export PATH=$JAVA_HOME/bin:$PATH` before
  `./mvnw` (`apps/api/.sdkmanrc`). Two statements: in one `export`, `$JAVA_HOME` is expanded before it is set.

## Checks before every pull request

| Area              | Checks                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------- |
| backend           | build with static checks, unit tests, integration tests on PostgreSQL 18 (Testcontainers)   |
| frontend          | lint, type check, tests, production build, no inline script in the build                    |
| browser           | `apps/scripts/e2e.sh` (a fresh database every run)                                          |
| Docker            | image builds, runs as UID 10001 with a read-only root filesystem, starts and stops cleanly  |
| workflows         | `actionlint`, `uvx zizmor`                                                                  |
| Markdown and YAML | `npx --yes prettier@3 --check`                                                              |
| repository        | gitleaks (pinned by digest, the whole history), `apps/` self-contained (`.github/scripts/`) |

- **Never pipe a check's output without `set -o pipefail`** (or save the exit code first).
- **Commit only after "all green"**: every check run, each exit code seen and stated as 0. A check that could not
  run is reported as "not run" with the reason, never as "passed".

## Documentation in every pull request

- `docs/project-notes.md`: what, why (with rejected alternatives), how (short code excerpts), results. Every phase
  ends with `### The code, with its comments`.
- `docs/project-questions.md`: check questions for Szino, answers under `<details>`.
- `docs/claude-code-log.md`: short and honest: done alone, unsure, corrected, went wrong.
- `README.md` and `apps/*/README.md` up to date. A count is updated in the same pull request, or not written.

## Security (the repository is public)

- Never in git: `.env`, keys, credentials, tokens, real data. Only `*.example` files.
- No real account ids, ARNs, e-mail addresses or names. Use `123456789012`, `my-user`, `admin@example.com`,
  `203.0.113.10`, invented companies on `*.example.com`.
- Never read or print local credentials (`~/.aws`, `~/.config/gh`, tokens in the environment). No calls to real AWS.
- GitHub Actions: `permissions: {}` at the top, least privilege per job, actions pinned to a full commit SHA (version
  in a comment), `persist-credentials: false`, no `pull_request_target` with a checkout of the PR, no self-hosted
  runners.
- Dependencies pinned (Maven: versions written out, enforcer; npm: `package-lock.json`).

## The platform contract (from the first commit)

- API on port **8080** under `/api`; `/healthz`, `/readyz`, `/metrics` on a separate **management port (8081)**.
- `/healthz` never touches the database; `/readyz` does.
- **One image**; the command decides (`api`, `migrate`, `create-tenant`, `add-member`, `seed-demo`). Migrations never
  run at start.
- Non-root **UID 10001**, **read-only root filesystem**, only `/tmp` writable. JVM memory from the container limit.
- **JSON logs** on stdout. Request log fields, stable: `logger`, `method`, `path` (template), `status`,
  `durationMs`, `ip`, `tenant` (id only), `requestId`.
- Metrics labelled with **route templates**, tested through the real application context.
- Graceful shutdown: requests finish within 25 seconds after SIGTERM.
- Configuration only from environment variables, validated at start with a clear error.
- Client IP from `X-Forwarded-For`, trusted only from private ranges (configurable).
- Errors as `application/problem+json` (RFC 9457), never a stack trace.
- `HEAD` on `GET` routes answers like `GET` without a body (tested).
- Stateless: safe to run 2–6 copies, nothing kept only in memory.

## Standing design rules

- **Tenant isolation:** row-level security, enabled and forced, on every tenant table. The tenant is set per
  transaction in **one place only** (the transaction manager). Two database roles: the owner (Flyway) and the app
  role (no ownership, no `BYPASSRLS`).
- **Expand/contract:** API changes and database migrations stay backward compatible with the version still running
  (`migrate` runs beside the old pods; the frontend and backend deploy separately).
- Nothing in `apps/` depends on a file outside it: the platform repository takes over `apps/` alone (`git archive`).
  The local stack is `apps/compose.yaml`, its scripts are in `apps/scripts/`; CI checks the rule.

## This repository is closed

The app is complete. Further work happens in the `timeledger-cloud-native` repository; a change to the app is made here
and taken over from here with `git archive` of `apps/`.
