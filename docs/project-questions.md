# Check questions

Questions for Szino about each phase. Try to answer first, then open the answer.

## Decisions before A0

1. Why is the tenant set inside the transaction manager, and not when a connection is taken from the pool?

<details>
<summary>Answer</summary>

`set_config(..., true)` lasts until the end of the transaction, so a connection that goes back to the pool carries
no tenant. A setting made when the connection is taken would live for the whole session; if its reset ever failed,
the next request, perhaps of another tenant, would inherit it. Inside the transaction manager every transaction gets
the setting, and anything that skips it sees no rows at all: the mistake fails closed.

</details>

2. Why does the policy use `NULLIF(current_setting('app.tenant_id', true), '')::uuid`, and not only
   `current_setting('app.tenant_id', true)::uuid`?

<details>
<summary>Answer</summary>

On a connection that has never had the setting, `current_setting(..., true)` returns `NULL`. But once a session has
had it set, after the transaction ends it returns an empty string, and `''::uuid` throws an error. With pooled
connections that is the normal case. `NULLIF(..., '')` turns the empty string into `NULL`, so the policy matches no
rows instead of failing.

</details>

3. Does the app's database role need `USAGE` on the sequence to insert into the audit table?

<details>
<summary>Answer</summary>

Not with an `IDENTITY` column: inserting needs only `INSERT` on the table. A `serial` or `bigserial` column would need
`USAGE` on its sequence. Checked on PostgreSQL 18: the insert into the identity column worked without any sequence
grant, the one into the `bigserial` column failed with `permission denied for sequence`.

**The trap:** Szino's first idea was to grant `USAGE` on the sequence. That was a mistake: with an identity column it
is not needed, and leaving it out keeps the app role's rights smaller.

</details>

4. Why can the first day of the week not be changed after the first submitted timesheet, while the time zone can?

<details>
<summary>Answer</summary>

A timesheet covers one week. Changing the first day would cut the old, submitted weeks in a different place. An entry's
date is a plain `date` with no time, so the time zone only decides which day is "today": changing it moves nothing
that is already stored.

</details>

5. Why is the CSV escape (a leading `'`) applied only to text cells?

<details>
<summary>Answer</summary>

A spreadsheet runs a cell that starts with `=`, `+`, `-` or `@` as a formula, so text from users must be defused. But a
negative number also starts with `-`; escaping numbers and dates would turn them into text and break them.

</details>

## A0: the repository

1. Why does `main` start with an empty commit?

<details>
<summary>Answer</summary>

A pull request needs a target branch. With only an empty commit on `main`, all of A0's files arrive through a reviewed
pull request, and nothing is pushed to `main` directly.

</details>

2. Why was the brief fixed instead of being added to `.prettierignore`?

<details>
<summary>Answer</summary>

The brief should stay checked like every other Markdown file. The fix was whitespace and line wrapping only, and its
commit message names both changes, so the words of the brief are unchanged.

</details>

3. With squash merges, how does the note about the brief's fix survive on `main`?

<details>
<summary>Answer</summary>

The repository's squash message setting keeps the list of the branch's commit messages, so the fix's explanation is
part of the squash commit on `main`.

</details>

4. Why is the ruleset on `main` created in A0 already, before there is any CI?

<details>
<summary>Answer</summary>

So that `main` is never unprotected: from the first push a pull request is required, and force pushes and deletion are
blocked. The required status checks are added in A1, once the CI workflow exists and its job names are known.

</details>

## A1a: the backend skeleton

1. Why does the request log filter read the route template in its `finally` block, after `chain.doFilter`?

<details>
<summary>Answer</summary>

The DispatcherServlet sets `BEST_MATCHING_PATTERN_ATTRIBUTE` only when it picks the handler, which happens inside
`chain.doFilter`. Before that call the attribute does not exist yet, and every request would be logged as `UNMATCHED`:
the same mistake that labelled every request "unmatched" in the previous project.

</details>

2. A request comes straight from the internet (`203.0.113.10`) with `X-Forwarded-For: 10.0.0.5`. Which `ip` is logged,
   and why?

<details>
<summary>Answer</summary>

`203.0.113.10`. The direct peer is not a trusted proxy, so its `X-Forwarded-For` is ignored completely: anybody can
write that header. Only a request that comes from a trusted range (our own load balancer) has its header read.

</details>

3. Why is the environment variable `TIMELEDGER_TRUSTED_PROXIES` bound from a nested record, and not from a property
   called `trusted-proxies`?

<details>
<summary>Answer</summary>

Spring's mapping of environment variables drops dashes: `timeledger.trusted-proxies` would be
`TIMELEDGER_TRUSTEDPROXIES`. The nested record makes the property `timeledger.trusted.proxies`, whose variable is
`TIMELEDGER_TRUSTED_PROXIES`. A test binds every documented name through a real environment source.

</details>

4. The database is down when a pod starts. What do `/healthz` and `/readyz` answer, and why does that matter on the
   platform?

<details>
<summary>Answer</summary>

`/healthz` answers 200, `/readyz` 503. The pool does not connect at start and Hibernate does not read the database's
metadata, so the process starts. Kubernetes keeps the pod out of the Service until the database answers, but does not
restart it: an outage of the database does not turn into every pod restarting at once.

</details>

5. Why is there no `wrapperSha256Sum` in `maven-wrapper.properties`?

<details>
<summary>Answer</summary>

It is the checksum of `maven-wrapper.jar`, and this wrapper is script-only: there is no jar. The Maven download itself
is checked with `distributionSha256Sum`.

</details>

## A1b: the image

1. The startupProbe is sized from a measurement at `--cpus=0.5`, not at 1 CPU. Why?

<details>
<summary>Answer</summary>

The pod requests 500m CPU and has no CPU limit. On a quiet node it may use more, but on a busy node it is only
guaranteed its request. The probe must survive the worst case, or Kubernetes kills pods that are only starting
slowly, on exactly the nodes that are already under pressure.

</details>

2. Why are all the JVM options in `ENV JDK_JAVA_OPTIONS` and not in the `ENTRYPOINT`?

<details>
<summary>Answer</summary>

Two reasons. The AOT training run at build time reads the same variable, so the cache is made with exactly the
options of the real run. And the JVM puts `JDK_JAVA_OPTIONS` before the command line: options in the `ENTRYPOINT`
could not be changed by an operator, and a second GC flag would even stop the JVM ("conflicting collector
combinations").

</details>

3. Does switching from SerialGC to G1 make the AOT cache useless?

<details>
<summary>Answer</summary>

Not on JDK 25.0.5.1, measured: with `-XX:AOTMode=on` (start only with a usable cache) the image starts with G1, and
the log says `Using AOT-linked classes: true`. **The trap:** both Szino's review and Claude Code's first reading said
it would. The failure that seemed to prove it came from a different class path (`java -version` instead of
`-jar /app/app.jar`). What does make the cache unusable: another JDK, another class path, or other compressed-pointer
and object-header settings.

</details>

4. Without the database, the start was 2.5 s slower than with it. What was the cause, and how is it now guarded?

<details>
<summary>Answer</summary>

Hibernate's default `ddl-auto` asks the pool for a connection to find out whether the database is embedded; with the
database down, that waited for the 3-second connection timeout. `ddl-auto: none` removes it (Flyway owns the schema
anyway). `NoDatabaseAtStartIT` counts every request for a connection until the app is ready and expects zero; it was
seen failing without the setting.

</details>

5. How does the smoke test show that `sslmode=verify-full` really verifies the server?

<details>
<summary>Answer</summary>

A second app container gets a CA that did not sign the database's certificate. It starts (`/healthz` 200) but never
becomes ready (`/readyz` 503), because the TLS handshake is refused. The first container, with the right CA, is ready,
and `pg_stat_ssl` shows its connections use TLS; `pg_hba.conf` refuses connections without TLS anyway.

</details>

## A2a: the data model and tenant isolation

1. The owner role owns the tables. Why does it still see no row without `app.tenant_id`, and what does that mean for
   a future data migration?

<details>
<summary>Answer</summary>

`FORCE ROW LEVEL SECURITY` makes the policies bind the table's owner too (without it, an owner skips them). So a
Flyway file with `UPDATE time_entries SET ...` would change 0 rows, without an error: a test shows it. **The trap:** a
"successful" data migration that did nothing. The rule: data migrations run per tenant through `TenantContext.runAs`,
or, only when needed, with an explicit owner policy in its own reviewed pull request.

</details>

2. Every foreign key includes `tenant_id`, for example `(tenant_id, project_id) REFERENCES projects (tenant_id, id)`.
   Row-level security already stops cross-tenant writes. What does this add?

<details>
<summary>Answer</summary>

It holds where row-level security does not: for a superuser such as the RDS master user, or for a policy written
wrong in a later migration. The test uses the administrator (a superuser), for whom no policy applies, and the foreign
key still refuses an entry of tenant A on tenant B's project.

</details>

3. Why does `TenantContext.runAs` throw when it is called inside a running transaction?

<details>
<summary>Answer</summary>

The database learns the tenant once, when the transaction begins. A `runAs(B)` inside a transaction begun for A would
make the Java code believe it works for B while PostgreSQL still filters for A: B's code would read A's rows. Refusing
it makes the mistake visible at once.

</details>

4. The bootstrap revokes `ALL ON SCHEMA public FROM PUBLIC`. Since PostgreSQL 15 nobody may `CREATE` in `public` by
   default anyway. What else does the revoke take away, and how does the test prove it?

<details>
<summary>Answer</summary>

`USAGE`: without it, no object in `public` can be used at all, even one granted to everyone. The first test missed
this, because a table without a grant gives the same error code (42501). The test now grants `SELECT` on a table in
`public` to `PUBLIC` and expects "permission denied for schema public".

</details>

5. Why may the app role `DELETE` from `project_members`, but not from `members` or `projects`?

<details>
<summary>Answer</summary>

A time entry points to the project and the member directly, not to the assignment, so removing an assignment loses no
history. A member or a project is part of the history itself: they are deactivated or archived instead.

</details>

## A2b: the generator and `seed-demo`

1. The generator uses `HashSet`s. How does it stay deterministic, and how would you notice if it stopped?

<details>
<summary>Answer</summary>

The sets are only asked `contains` (leave days) or `add` (e-mail duplicates). Nothing is ever iterated in a set's
order: every loop runs over a list. If someone iterated a set, the order could change between runs or JDKs, and the
checksum test would fail. This was tried on purpose: the people iterated through a `HashSet` broke the checksum.

</details>

2. Why does a second `seed-demo` with a different `--anchor-week` still find the existing demo data?

<details>
<summary>Answer</summary>

The tenants' ids come from the seed alone, before anything that depends on the anchor. So the existing tenants are
found under the same ids whatever the anchor is. If the ids depended on the anchor, a second run next week would write
a second copy of every company.

</details>

3. `SeedDemoIT` compares the checksum of the database's rows with the generator's. What does that prove that a count of
   rows would not?

<details>
<summary>Answer</summary>

That every value arrived unchanged: each id, each minute, each timestamp to the second, each note. A count stays the
same if a writer swapped two columns, lost the time zone of a timestamp, or wrote the same row twice and skipped
another.

</details>

4. Why does `seed-demo` need the owner's password, and why is that acceptable here but not for the API?

<details>
<summary>Answer</summary>

The app role has no `INSERT` on `tenants`: only the operator (the owner) creates tenants. `seed-demo` creates three, so
it needs the owner for those rows; everything else goes through the app role and row-level security. It is a command
for local and demo databases. The API in production must never hold the owner's password, because with it a bug could
change the schema.

</details>

## A3: sign-in, Keycloak, memberships and roles

1. When Keycloak is down, why does the API answer 401 and still report `/readyz` as 200? What would happen if
   `/readyz` checked Keycloak?

<details>
<summary>Answer</summary>

Readiness says whether this pod can serve. Every pod depends on the same provider, so a readiness check on it would
take every pod out of the load balancer at once: the whole app would be down, even `/api/version`, and recovery would
wait for the probes. With 401 the pods stay in, and requests work again as soon as the keys can be read.

</details>

2. A member was added with `add-member`. Someone signs up at the provider with the same e-mail address but does not
   verify it. What happens, and why?

<details>
<summary>Answer</summary>

403 with `urn:timeledger:problem:email-not-verified`, and nothing is linked. If an unverified address could link, anyone
could take over a membership by typing someone else's e-mail address.

</details>

3. Why is the tenant taken from the token and not looked up in the database by `sub`?

<details>
<summary>Answer</summary>

`members` is behind row-level security with FORCE, which binds even the owner. Without a tenant set, a lookup sees 0
rows. Finding the tenant by `sub` would need a hole outside row-level security (a `SECURITY DEFINER` function, a
`BYPASSRLS` role or a table without row-level security), on exactly the path that decides the tenant. On Cognito the
claim costs a Pre Token Generation trigger (Essentials plan), which is on the "Before the platform" list with its price
check.

</details>

4. A token names a key id the API has not seen. What does the API do, and what stops an attacker from using that to
   flood Keycloak?

<details>
<summary>Answer</summary>

It reads the provider's keys again (that is how a key rotation arrives). Nimbus allows only about two extra reads in
30 seconds; further tokens with unknown keys get 401 without a read.

</details>

5. Why does `apps/compose.yaml` need `seed-demo --if-empty`?

<details>
<summary>Answer</summary>

`docker compose up` runs the one-off services again on every start, and the API waits for `seed` with
`service_completed_successfully`. Without the switch the second run exits with 1 (the demo tenants are there), and the
API would never start.

</details>

## A4a: the admin's API

1. An edit checks the client's version before the change, and JPA checks it again in the `UPDATE`. Why are both
   needed?

<details>
<summary>Answer</summary>

The first check catches an edit made on an old page: the row changed long ago, and JPA alone would compare the version
it just read, which is current. The second catches two edits that read the same, current version at the same moment:
both pass the first check, but only one `update ... where version = ?` finds its row. The test with ten parallel edits
shows the second: without `@Version` all ten "won".

</details>

2. Why is another tenant's project a `404` and not a `403`?

<details>
<summary>Answer</summary>

Row-level security hides the row, so for this tenant it does not exist. A `403` would tell the caller that the id
exists somewhere, which is already a leak between tenants.

</details>

3. A manager who approves three people is demoted to member. What happens to those three people's weeks?

<details>
<summary>Answer</summary>

Their approver is cleared (one audit row each), so their weeks go to the admins, as decided in A0. A plain member may
not approve, and leaving the field would leave weeks nobody is allowed to decide. The manager's projects lose their
lead in the same way.

</details>

4. Why is the audit log paged with `before=<id>` instead of `page=3`?

<details>
<summary>Answer</summary>

New rows arrive at the top all the time. With an offset, a new row pushes everything down, and the next page repeats a
row; a deep offset also makes the database read and skip all the rows before it. With `before`, a page always starts
right after the last row seen, and every page costs the same.

</details>

## A4b: time entries and the week view

1. With 15-minute units, what is stored for 7, 22 and 23 minutes, and why?

<details>
<summary>Answer</summary>

15, 15 and 30. 7 is less than one unit, and an entry is at least one unit. 22 is below half way (22.5), so it goes
down to 15; 23 is above it, so it goes up to 30. Exactly half way (for example 5 minutes with 10-minute units) goes up.

</details>

2. Two browser tabs save 180 minutes on the same day at the same moment, and the day already has 1,300 minutes. What
   stops both from being saved?

<details>
<summary>Answer</summary>

Each save locks the week's timesheet row (`select ... for update`) before it sums the day. The second waits until the
first commits, then sees 1,480 minutes and answers `409 day-full`. Without the lock, both would read 1,300 and both
would write. The test sends ten saves at once and expects exactly eight.

</details>

3. Why is the version of a `DELETE` a query parameter and not in the body?

<details>
<summary>Answer</summary>

A body on `DELETE` has no defined meaning in HTTP, and some proxies and clients drop it. A query parameter always
arrives.

</details>

4. Copying last week finds an entry on a project that was archived since. What happens?

<details>
<summary>Answer</summary>

It is skipped with the reason `project-unavailable`; nothing is written for it. The answer lists every skipped row, so
the UI can say what was not copied. The note is never copied, and a day that already has an entry on the project is
skipped (`exists`), never overwritten.

</details>

## A5a: submitting and deciding on weeks

1. An approver opens a week, the member withdraws it, adds a day and submits again, then the approver clicks
   "Approve" on the old page. What happens, and why?

<details>
<summary>Answer</summary>

`409 stale`. Withdrawing and submitting each raised the week's version, and the approval names the version the
approver saw (`where id = :id and version = :version`). Without it, the approver would approve a week they never saw.

</details>

2. Why is the parallel test's row lock held by the test itself, instead of just sending ten requests at once?

<details>
<summary>Answer</summary>

Because ten requests "at once" did not overlap: each read and wrote the week within a few milliseconds, one after the
other, so the test was green even without the guard it was written for. Holding the lock until all ten wait makes
the race certain, so a missing guard fails the test every time.

</details>

3. Why can a member who is a manager not approve their own week, even though their role allows approving?

<details>
<summary>Answer</summary>

The A0 rule: nobody decides on their own week. The role says that someone may decide; the week says on whose. A
manager's week is decided by their own approver or an admin. The only admin of a tenant therefore cannot be approved
at all; the API says so with `409 no-approver` when they submit.

</details>

## A5b: reports and the CSV export

1. A note says `=HYPERLINK("http://example.com")`. What is in the CSV, and why?

<details>
<summary>Answer</summary>

`"'=HYPERLINK(""http://example.com"")"`. The leading `'` makes a spreadsheet show the cell as text instead of running
it as a formula (CSV injection). Then the cell is quoted because it has quotes, and each quote is doubled (RFC 4180).

</details>

2. Why does a cell `-15` in the `minutes` column get no `'`, when a note `-15` does?

<details>
<summary>Answer</summary>

The guard is for text a person typed. A number column is made by the server from a number: it cannot carry a
formula, and a `'` would turn a real number into text that no longer adds up. (Minutes are never negative here, but
the rule is about the kind of cell, and `CsvTest` checks it with `-15`.)

</details>

3. A manager asks for a report on a project they do not lead, of a person they do not approve. What do they get?

<details>
<summary>Answer</summary>

An empty report (`200`, total 0), not an error. The filters narrow inside the scope, and the scope is the same SQL
condition for every report and export, so no filter can widen it.

</details>

## A6a: the frontend frame and the sign-in

1. The tokens are only in memory, yet four values are in `sessionStorage` for a moment during the sign-in. Why, and
   why is it acceptable?

<details>
<summary>Answer</summary>

The sign-in leaves the page: the browser goes to the identity provider and comes back with a code, which is a new
page load with an empty memory. To check the answer and trade the code, the app needs the state, the nonce, the PKCE
code verifier and the provider's endpoints from before. They are removed as soon as the tokens arrive. They are not
tokens: the code verifier is useless without the code of the same sign-in, and the endpoints are public.

</details>

2. Why does the interceptor parse the URL with `new URL(...)` instead of checking `url.startsWith('/api/')`?

<details>
<summary>Answer</summary>

Because of URLs like `//evil.example.com/api/x` (protocol-relative: another host) and absolute URLs of other sites.
`new URL(url, origin)` resolves them as the browser would, so the check compares the real origin and the real path.

</details>

3. springdoc made one schema called `View` for two different classes. Why is that dangerous for the frontend?

<details>
<summary>Answer</summary>

The generated TypeScript type would describe only one of them, so the frontend would compile against wrong fields for
the other endpoint, and nothing would fail until run time. Now a nested record is named with its outer class, and a
name used twice stops the document.

</details>

4. With refresh token rotation, what happens if an attacker steals a refresh token and the user's tab refreshes first?

<details>
<summary>Answer</summary>

The stolen token was already used, so Keycloak refuses it (`invalid_grant`); `KeycloakIT` tests exactly that. If the
attacker is first, the user's next refresh fails and they have to sign in again: the theft becomes visible instead of
silent.

</details>

## A6b: the week view

1. Why does the week view keep dates as `"2026-12-21"` strings instead of `Date` objects?

<details>
<summary>Answer</summary>

A `Date` is an instant. Its getters and its default formats use the browser's time zone, so the same `Date` is the
21st in Budapest and the 20th in Los Angeles. A date string has no time zone: arithmetic on it is done in UTC
(`setUTCDate`) and it is formatted with `timeZone: 'UTC'`, so it never moves.

</details>

2. A member of a Budapest tenant works from New York. At 20:00 on Sunday in New York, which week does `/week` show,
   and why?

<details>
<summary>Answer</summary>

The next week (if the tenant starts its weeks on Monday): in Budapest it is already 02:00 on Monday, and "today" comes
from the tenant's time zone. The API decides "the future" the same way, so the page and the API agree.

</details>

3. Why did the "days counted on the local clock" mutation survive in Kiritimati but fail in Budapest?

<details>
<summary>Answer</summary>

Kiritimati has no summer time, so a local day is always 24 hours. In Budapest the day of the clock change has 23
hours: counting on the local clock lands an hour early, which is the day before at midnight UTC. A time zone test
needs a zone that has the problem.

</details>

4. The Dockerfile already had a cache mount on `/root/.m2`. Why did the image job still download Maven every time?

<details>
<summary>Answer</summary>

A BuildKit cache mount lives in the builder, and every GitHub runner starts with an empty one. The job now restores
`~/.m2/wrapper` with `actions/cache` and passes it to the build as a named build context (`mvnw-dists`).

</details>

## A7a: approvals, reports, a kind 429

1. Why can the CSV not be a plain `<a href="/api/reports/entries.csv?...">` link?

<details>
<summary>Answer</summary>

The browser would send the request without the `Authorization` header: the token is only in the app's memory, never
in a cookie. So the page fetches the file with `HttpClient` (the interceptor adds the token), makes a `blob:` URL and
clicks a temporary link with `download`.

</details>

2. After a 429, why does the app not retry the request when the wait is over?

<details>
<summary>Answer</summary>

The limit is per tenant at the gateway. Every open tab of every member would retry at the same moment and push the
tenant over the limit again. The person decides when to try again; the banner tells them how long to wait.

</details>

3. Why does `parseRetryAfter('-5')` need a special rule?

<details>
<summary>Answer</summary>

`Date.parse('-5')` is not `NaN`: it reads the year -5, so the wait would be 0 seconds. An HTTP date always has a day
and a month name, so only a value with letters is read as a date.

</details>

4. A manager approves a week, but another manager approved it a second earlier. What does the page show?

<details>
<summary>Answer</summary>

The API answers `409` (the version changed). The page shows the API's sentence, reads the week again (now
`approved`, with who decided and when), hides the buttons and refreshes the list.

</details>

## A7b: the admin pages and the audit log

1. The members page offers only active admins and managers as approvers. Is that what stops a member from being
   approved by another member?

<details>
<summary>Answer</summary>

No. It only makes the right choice easy. The API refuses any other approver (`400`, "must be an active admin or
manager"), whatever a client sends. The page follows the API's rule; it never replaces it.

</details>

2. Why does the settings form use `getRawValue()` and not `value`?

<details>
<summary>Answer</summary>

When the first day of the week is locked, its control is disabled, and a disabled control is left out of `value`. The
API wants the whole settings, so the locked value is sent unchanged.

</details>

3. Why is each admin tab a route, and not just a tab of a `mat-tab-group`?

<details>
<summary>Answer</summary>

A route can be linked, reloaded and reached with the browser's Back button, and each tab's code is loaded only when it
is opened.

</details>

4. For A8, why does each data-changing browser test get its own demo user instead of running the tests one by one
   (`workers: 1`)?

<details>
<summary>Answer</summary>

With one worker the tests still depend on each other's order and data; it only stops the failures from showing. With
their own users they are really independent, so they can run in parallel and in any order.

</details>

## A8: the web edge and the security headers

1. autoCsp's loader is an inline script whose hash changes with every build. Keep autoCsp, or turn it off?

<details>
<summary>Answer</summary>

**Off (Szino's decision).** With autoCsp off no inline script is left, `script-src 'self'` is just as strict, and the
policy is the same for every build. There is no CloudFront deployment that must change the policy and the files in a
careful order. The condition: a test fails if the built `index.html` has an inline `<script>`, so a later one fails in
CI, not in production.

**The trap:** autoCsp was asked for in the plan, as the way to a strict `script-src`. The measurement showed that here,
where the headers are ours, it is not needed, and that it would make every build need a new policy.

</details>

2. Why is the Content Security Policy sent as a header and not as a `<meta>` tag in `index.html`?

<details>
<summary>Answer</summary>

A `<meta>` policy cannot carry `frame-ancestors`, and HSTS and the other headers exist only as headers. With both, the
browser would apply both policies; so there is only the header.

</details>

3. `style-src` allows `'unsafe-inline'`. Does that let an attacker run a script?

<details>
<summary>Answer</summary>

No. `script-src` decides about scripts, and it allows only files from this origin. Inline CSS can change the look
and, with attribute selectors, leak some page text; that is the risk accepted, measured against the alternatives
(no nonce on a static site, hashes that change at run time).

</details>

4. Why does each browser test that changes data have its own demo user, when the database is fresh anyway?

<details>
<summary>Answer</summary>

Fresh means fresh before the run, not between tests: the tests of one run share the database and run in parallel. Its
own user keeps each change away from what the other tests read.

</details>

5. Why did the "approved" message vanish before A8, and why did no unit test see it?

<details>
<summary>Answer</summary>

`/approvals` and `/approvals/:id` were two routes, so going back to the list built a new page, without the message.
The unit tests create the page without the router; only the browser test made a real decision and went back.

</details>

## A9: the wrap-up

1. The word "worker" means three different things in this project and around it. What are they, and which one does
   Timeledger use?

<details>
<summary>Answer</summary>

**Background processing.** A worker is a separate process that takes jobs from a queue and does them outside a request:
an SQS worker in a Python stack (FastAPI with a worker reading an SQS queue), and its relatives elsewhere: Celery or RQ
in Python, Sidekiq in Ruby, BullMQ in Node, a Spring `@SqsListener` or a Kubernetes Job in Java. The request only puts a
message on the queue and answers at once. Timeledger has no such worker: everything it does fits in a request (a CSV
export streams; nothing sends mail). If it ever needs one, it would be its own `Deployment` from the same image, with
its own command, as the one-image rule allows.

**Web server processes.** A worker can also be one copy of the web server that answers requests:

- Python is single-threaded per process for CPU work, so uvicorn or gunicorn start several worker processes
  (`--workers 4`), each a full copy of the app.
- Node's `cluster` module does the same: one process per CPU.
- Java needs none of that: one JVM serves many requests at once with threads (here Tomcat's thread pool), and the
  memory of one copy is shared by all of them.
- On Kubernetes the usual answer for every stack is more pods rather than more processes in a pod: each pod is small,
  the scheduler spreads them, and the HPA adds or removes them. Timeledger runs one JVM per pod and 2 to 6 pods
  (stateless, so any copy can answer any request).

**Playwright workers.** The test runner starts several browser workers, and the tests run in parallel (6 locally, 2 on
CI). In A8 the tests that change data each got their own demo user (Kata for the week, Tilda for the approval, Felix in
another tenant for the admin changes), instead of `workers: 1`. With one worker the tests would still depend on each
other's data and order; one worker would only hide that, and make a later parallel run fail in ways hard to find. With
their own users they really are independent: any order, any number of workers.

</details>

2. Why must nothing under `apps/` refer to a path outside it, and how is that checked?

<details>
<summary>Answer</summary>

The platform repository takes over `apps/` alone (`git archive`). A `../` that leaves `apps/` would point to nothing
there. CI runs `.github/scripts/check-apps-self-contained.py`: for each file git tracks under `apps/`, every run of
`../` is resolved from the file's folder, and climbing above `apps/` fails the check. It was seen failing twice: three
`../` from `apps/frontend/e2e/` and one from `apps/compose.yaml`.

</details>

3. The first requests to a new API pod took several seconds. Why does `/readyz` not wait until the pod is fast?

<details>
<summary>Answer</summary>

`/readyz` says the pod can answer correctly (the database answers), not that it is fast. A new JVM still compiles its
hot code, and with half a CPU that takes minutes. Holding readiness back for speed would need a guess of "fast
enough". The platform answers it with copies instead: at least two pods, a rolling update that adds the new pod before
it removes an old one, and no CPU limit, so a new pod can use spare CPU while it warms up. See
`docs/before-the-platform.md`.

</details>

## After A9: one PostgreSQL pin

1. Why may `TestDatabase` read `apps/compose.yaml` now, when A3 rejected `KeycloakIT` reading the compose file?

<details>
<summary>Answer</summary>

In A3 the compose file was in the repository root, outside `apps/`, which the platform repository does not get. A9
moved it to `apps/compose.yaml`, so reading it stays inside `apps/`, and the CI check of `apps/` agrees.

</details>
