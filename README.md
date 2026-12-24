# Timeledger

Time tracking for teams, as a multi-tenant SaaS. Several companies ("tenants") share one deployment. Their people log
the hours they spend on projects, submit a weekly timesheet, a manager approves or rejects it, and the reports show
where the time went.

The app exists to show a platform (an EKS platform built from a template). Its main point: **one company never sees
another company's data**, enforced in three independent places:

1. **The identity provider** issues a token that carries the user's tenant.
2. **The gateway** checks the token before a request reaches the app (on the platform, not in this repository).
3. **The database** refuses rows of another tenant with PostgreSQL row-level security, even if the app's code had a
   bug.

## Status

Work in progress, built phase by phase. Each phase is one reviewed pull request.

| Phase | What                                                                                  | Status      |
| ----- | ------------------------------------------------------------------------------------- | ----------- |
| A0    | the repository, the docs                                                              | done        |
| A1a   | backend skeleton, minimal CI, required checks, Dependabot                             | done        |
| A1b   | the image: Dockerfile, start-time measurements, smoke test                            | done        |
| A2a   | data model, Flyway, row-level security, the two roles, isolation tests                | done        |
| A2b   | the demo data generator and `seed-demo`                                               | done        |
| A3    | sign-in, Keycloak in compose, tenant from the token, memberships, roles               | done        |
| A4a   | projects, members, tenant settings, the audit log (the admin API)                     | done        |
| A4b   | time entries, the week view, rounding, copy last week                                 | in review   |
| A5a   | submitting, withdrawing, approving and rejecting weeks                                | done        |
| A5b   | reports and the CSV export                                                            | done        |
| A6a   | the frontend frame: Angular, the sign-in, the menu, OpenAPI types and the drift check | done        |
| A6b   | the week view                                                                         | done        |
| A7a   | frontend: approvals, reports with a chart and the CSV, a kind 429                     | in review   |
| A7b   | frontend: the admin pages (members, projects, settings) and the audit log             | not started |
| A8    | full `docker compose`, complete CI, CSP measured in a browser                         | not started |
| A9    | wrap-up and the "Before the platform" list                                            | not started |

## Open points

Decided as out of scope for now, with the reason in `docs/project-notes.md`:

- **Reopening an approved week.** An approval is final (A5a). Later perhaps: an admin reopens a week, with a required
  reason and an audit row.
- **A backend-for-frontend**, so the browser holds no tokens (A0, frontend sign-in).
- **One person in several tenants.** A token carries one tenant (A0).
- **The only admin's week** cannot be approved, because nobody decides on their own week (A0, known limitation). The
  API answers `409 no-approver`.

## Stack

- Backend: Java 25, Spring Boot 4.2, Spring Security (OAuth2 resource server), Spring Data JPA, Flyway, Maven.
- Database: PostgreSQL 18.
- Identity: any OpenID Connect provider (Keycloak locally, Amazon Cognito on the platform).
- Frontend: Angular 22, Angular Material.

## Layout

```text
apps/api/        the backend (see apps/api/README.md)
apps/frontend/   the Angular app (see apps/frontend/README.md)
docs/            brief, notes, questions, the log
scripts/         checks of the whole repository (compose-check.sh)
compose.yaml     the local stack: PostgreSQL, Keycloak, the API with the demo data (local only)
```

Run it locally: `docker compose up --build`, then see [`apps/api/README.md`](apps/api/README.md#run-locally). The
frontend runs beside it with `npm start` in `apps/frontend` (until A8 adds it to compose).

## Documentation

- [`docs/project-brief.md`](docs/project-brief.md): the brief the project started from.
- [`docs/project-notes.md`](docs/project-notes.md): what was built, why, and how, phase by phase.
- [`docs/project-questions.md`](docs/project-questions.md): check questions about each phase.
- [`docs/claude-code-log.md`](docs/claude-code-log.md): the honest log of the work with Claude Code.

## License

[MIT](LICENSE)
