# Claude Code log

A short, honest log of the work: what Claude Code did alone, where it was unsure, what Szino corrected, and what went
wrong.

## Before A0: going through the brief

- **Done alone:** checked the brief's versions on the web (Spring Boot 4.2, PostgreSQL 19, Angular 22) and proposed the
  answers to section 8. Found gaps in the brief: who approves a week spanning several leads' projects, the sole
  admin's week, changing the first day of the week after weeks were submitted, the members and settings backend
  missing from the phases, the OpenAPI drift check coming after the frontend needed it.
- **Unsure:** whether 24 December is a Hungarian public holiday (the sources disagree; it is a day off in the generator
  as a demo simplification); whether Cognito rotates refresh tokens (on the "Before the platform" list).
- **Szino corrected or added:**
  - the empty-string trap of `current_setting` after a reset, so the policies use `NULLIF(..., '')`;
  - "Northwind", which Claude Code proposed as a company name, is Microsoft's sample database: replaced by invented
    names;
  - the `tenant_id` attribute in Keycloak must be editable only by an admin;
  - the CSV escape must not touch numbers and dates;
  - the locking for the 24-hour limit, `TRUNCATE` in the audit grants test, the ruleset already in A0.
- **Claude Code corrected Szino once:** an identity column does not need `USAGE` on its sequence (tested on
  PostgreSQL 18).

## A0: the repository

- **Done alone:** the empty first commit on `main` so that A0 itself is a pull request; the content of `CLAUDE.md`,
  the README skeleton and these docs.
- **Went wrong:** the brief did not pass `prettier --check` (one table row had extra padding), on top of the known PKCE
  line. Found before the first commit of the docs; fixed in its own commit, with Szino's OK.

## A1a: the backend skeleton

- **Done alone:** the code, the tests and the CI. Error Prone and google-java-format were proven on Java 25 with a test
  that uses Java 25 syntax, because no release note said so clearly.
- **Unsure:** whether Error Prone supports JDK 25 (web searches gave no clear answer, so the build itself is the proof);
  whether `setup-java` accepts the four-part Temurin version from `.sdkmanrc` (CI shows it).
- **Went wrong, and found by the checks:**
  - the planned name `TIMELEDGER_TRUSTED_PROXIES` would not have worked with a `trusted-proxies` property (Spring makes
    it `TIMELEDGER_TRUSTEDPROXIES`); found while writing the test, fixed with a nested record;
  - the first version of the binding test named its property source so that Spring ignored it; the test failed, as it
    should;
  - the enforcer failed on `maven-site-plugin`, which the Spring Boot parent does not pin;
  - my first "break the code" check of the request log did not compile (`-Werror`), so it proved nothing; it was
    repeated with a change that compiles, and then the test failed as expected.
- **Deviation from the plan:** no `wrapperSha256Sum`, because the wrapper is script-only and has no jar to check.

## A1b: the image

- **Done alone:** the eight image variants, the measurement and smoke test scripts, the Dockerfile.
- **Went wrong, and found by checks:**
  - the Maven wrapper's checksum failed in the JDK image: without `unzip`, `mvnw` downloads the `.tar.gz`; fixed with
    `unzip` in the build stage (a `.tar.gz` URL is refused by `mvnw`);
  - the JVM options were first in the `ENTRYPOINT`, where `JDK_JAVA_OPTIONS` cannot change them; moved into one
    `ENV JDK_JAVA_OPTIONS`;
  - **a wrong conclusion, corrected:** I said a GC change makes the AOT cache unusable, from a test that really failed
    because of a different class path. Measured again: on JDK 25.0.5.1 the cache works with another GC;
  - the start without a database was 2.5 s slower; the first guess (`spring.sql.init.mode`) was wrong, the stack trace
    showed Hibernate's `ddl-auto` default; fixed, with a test that was seen failing first;
  - two first attempts at tests proved nothing: a Hikari metric that was not yet counting during the start, and a
    smoke test that stopped at `docker port` instead of reporting the JVM's error. Both were replaced.
- **Unsure:** why the final image is about 1.5 s slower at 0.5 CPU than the same variant measured earlier (host noise
  explains part of it: the old image itself was 1.7 s slower an hour later). The probe is sized from the worst value of
  the final image, with a margin of two.

## A2a: the data model and tenant isolation

- **Done alone:** the schema, the bootstrap, the `migrate` command, `TenantContext` and the transaction manager, the
  tests, and 16 mutation checks that broke each rule on purpose.
- **Went wrong, and found by checks:**
  - two tests passed with their rule broken:
    - the `public` schema test, because a missing table grant gives the same error code as a closed schema;
    - the "API never asks for the owner's settings" check, because the failure analysis lists only the first
      failing settings class.

    Both were made stronger and then seen failing;

  - the smoke test's database wait was satisfied by the entrypoint's temporary server, and the bootstrap ran into
    its restart. It now waits on TCP, and three runs in a row passed;
  - the smoke test's JSON check joined two outputs without a newline;
  - smaller things: `-Werror` stopped a possible `this` escape (the class is now `final`), and Error Prone stopped a
    `String.split`.
- **Changed from the plan:** ArchUnit became a source scan (the rule is about SQL text in strings).
- **Unsure:** the cleanup in `TenantAwareJpaTransactionManager` when `set_config` fails (roll back, then the normal
  cleanup) is not covered by a test. Provoking that failure needs a broken connection at exactly that moment.

## A2b: the generator and `seed-demo`

- **Done alone:** the generator, the writer, the command, the tests, seven mutation checks, and the Dependabot ignore
  rule. Two of the mutations at first did not compile (an unused method or variable under `-Werror`), so they proved
  nothing. They were redone in a form that compiles, and then failed the right tests.
- **Went wrong, and found by checks:**
  - the first data had 8,491 entries, under the agreed size; now 2–3 entries a day where the projects allow it;
  - Spring 7.1 deprecated `JdbcTemplate.batchUpdate` with a setter, and `-Werror` stopped it; changed to the
    `List<Object[]>` form;
  - Error Prone asked for Javadoc summary lines.
- **Right the first time:** the database dump matched the generator's checksum on the first run. Because the test
  compares the whole content, that is evidence and not luck.
- **Unsure:** the timestamps use Budapest time through the JDK's time zone data. A future change to Hungary's rules in
  that data would change the checksum; the test would show it.
- **A design mistake, found in time:** the first generator made each company's weeks before the next company's people,
  so the second and third companies' people depended on the anchor week. Found while planning the Keycloak realm (A3),
  which needs the same people for every anchor. Fixed in this pull request, with a test seen failing on the old code;
  the pinned checksum changed on purpose.

## A3: sign-in, Keycloak, memberships and roles

- **Done alone:** the security configuration, the membership filter, `/api/me`, the two commands, the realm generator,
  the compose stack and its check script, the tests, and 21 mutation checks.
- **Went wrong, and found by checks:**
  - Spring answered **500** when the keys could not be read (it rethrows that error). Found by the outage test, which
    is exactly the case Szino asked for; the decoder now turns it into 401;
  - the first key test did outage, recovery and rotation in one class and hit Nimbus's limit on extra key reads.
    Split into two classes;
  - `RestTemplate` is deprecated in Spring 7.1 and `-Werror` stopped it; the key source is now Nimbus's own, with
    timeouts;
  - the generated realm used `Map.of`, whose order changes between runs; now ordered maps, checked over three runs;
  - the JDK's cookie store does not send cookies back to `localhost`, so the test sign-in failed at Keycloak's form;
    the cookies are now passed by hand;
  - an imported Keycloak user has no default roles, so the account-console test got 401; the realm now gives them;
  - the image build failed: its AOT training start now checks the auth settings and needs training values;
  - the usage test expected the old column width.
- **A weak test, found by a mutation:** the first account-API test sent the tenant and the e-mail change together and
  only checked for 400. Letting users edit `tenant_id` still gave 400 (for the e-mail). Now each field is changed
  alone and the error must name it. One mutation run also proved nothing at first: the mutated line was too long, the
  format check stopped the build, and the realm file was never regenerated. Redone with formatting; both mutations
  then failed the test (204 instead of 400).
- **RS256 only was not shown by a mutation at first.** I wrote that it could not be shown; Szino pointed out how: a
  published EC key and an ES256 token. Added; allowing ES256 then failed the test (200 instead of 401). Also: my first
  attempt at that edit did not apply (the line was formatted differently), and the following test and mutation runs
  ran on unchanged code, so they proved nothing. Caught because the mutation "passed"; redone and checked with
  `git status` before running.
- **Unsure:** the Cognito Essentials price per active user was not read (the search gave only the free tier); it is on
  the "Before the platform" list to check then.

## A4a: the admin's API

- **Done alone:** the V2 migration, the entities, the three services and their rules, the audit reader, the problem
  types, the tests, and 18 mutation checks.
- **Process:** #8 was closed by GitHub when #7's branch (its base) was deleted at the merge. The base was restored
  for a moment, #8 reopened on `main`, and the branch removed again. From now on a stacked pull request gets `main` as
  its base before the one below it is merged (Szino's instruction).
- **Went wrong, and found by checks:**
  - `@Validated` on the audit controller turned a too-large `limit` into a 500 (Spring's AOP check throws an
    exception the problem handler does not know); Spring MVC's own check gives the 400;
  - a missing column alias (`member_id`) in the assignees query;
  - `MigrateIT` expected exactly one migration;
  - a helper with an ambiguous overload in the test HTTP client.
- **Checked, not assumed:** that the parallel-edit test really needs the database's version check. Without
  `@Version`, all ten parallel edits returned 200.
- **Unsure:** the parallel-edit test cannot tell which of the two checks refused each request; it proves the outcome
  (one winner, no lost update), not the path.

## Keycloak 26.8.4-2 (#9, Dependabot)

- Dependabot bumped Keycloak only in `apps/compose.yaml`; `KeycloakIT` would have stayed on 26.8.3. Szino asked for one
  place. Reading the root `compose.yaml` from `KeycloakIT` would have broken the `apps/` rule, so I asked; the pin is now
  `apps/api/dev/keycloak/Dockerfile`, which compose builds and the test reads.
- Checked: the digest is the tag's (`docker buildx imagetools inspect`); `KeycloakIT` ran on 26.8.4-2;
  `apps/scripts/compose-check.sh` 12 passed (it now builds the Keycloak image first, because it starts with
  `--no-build`).

## A4b: time entries and the week view

- **Done alone:** the rounding rule and its cases, the week service, the endpoints, the tests and 18 mutations.
- **Went wrong, and found:**
  - the first mutation run was partly worthless: six mutations replaced a condition with `if (false)`, which left a
    variable unused, so Error Prone's `-Werror` stopped the build. My script first counted a failed compile as
    "caught". The script now counts only a failing test, and those mutations keep their variables
    (`&& Boolean.getBoolean("never")`);
  - one mutation (archived projects offered in the week) survived: the test had no archived project. Added;
  - the smoke test has 25 checks; I wrote 26 in A3 and A4a. Corrected in the notes.
- **Checked:** the parallel 24-hour test needs the lock (without `FOR UPDATE` it failed three times out of three).
- **Reasoned, not measured:** the test makes the week's row first, because when the row is new, the waiting insert
  on the unique index could also put the saves in a row and hide a missing lock. I did not run the test without that
  first save.

## A5a: submitting and deciding on weeks

- **Done alone:** the state rules, the conditional updates, the endpoints, the tests and 16 mutations.
- **Simplified before the mutations:** the decision first checked the version in Java and again in the `UPDATE`. The
  Java check was redundant (the `UPDATE` alone gives the same `409`), so I removed it rather than leave code no test
  can tell apart.
- **Went wrong, and found:** the parallel decision test stayed green with its guard removed, three times out of
  three, also with ten requests instead of four. The requests did not really overlap. Now the test holds the row's
  lock until all ten wait for it (seen in `pg_stat_activity`); without the guard it fails every time. A4b's parallel
  24-hour test caught its mutation three times out of three, but it still depends on timing; making it certain the
  same way is a follow-up, not done here.
- **Unsure:** the test sets a pool of 20 connections, because ten requests hold one each while they wait. The
  default of 10 would have made the test wait for connections, not for the lock.

## A5b: reports and the CSV export

- **The A4b follow-up, done first (Szino's request):** the parallel 24-hour test now holds the week's row until all
  ten saves wait for it, like the A5a test (shared helper `LockWaits`). Without `FOR UPDATE` it failed three times
  out of three, now for a certain reason: nobody waits, so all ten saves read an empty day and all ten are saved.
- **Done alone:** the report service, the scope, the CSV rules, the tests and 17 mutations.
- **Went wrong, and found:**
  - the SQL was glued from text blocks, which drop the trailing space: `sum(e.minutes)::intfrom ...`, a 500 in every
    test. The parts are now joined with line breaks;
  - one fix script stopped at its third replacement (the formatter had changed the text), and the tests ran on the
    old code. Seen from the unchanged failures; fixed and checked that the change applied.

## A6a: the frontend frame, the sign-in and the API types

- **Done alone:** the Angular project, the storage, the interceptor, the frame, the OpenAPI document and its schema
  rules, the type generator, the CI jobs, the tests and 15 mutations.
- **Checked before choosing:** springdoc 3.3.1 is built on Spring Boot 4.2.0 (its parent POM), so no workaround.
- **Went wrong, and found:**
  - springdoc merged `Members.View` and `TenantSettings.View` into one schema, silently; seen in the first document;
  - my own `ModelResolver` wrote OpenAPI 3.0 schemas into a 3.1 document, and `"type": "object"` disappeared from every
    record; seen in the second document;
  - `openapi-typescript` refused TypeScript 6; the npm override did not help; a package of its own did;
  - the first browser runs: a redirect loop (the guard ran before `checkAuth()`), then "Token Endpoint not defined"
    (the provider's endpoints were lost with the memory at the redirect). Both seen only in the real browser test,
    not in the unit tests;
  - two mutations survived at first (see the notes); the tests were made stricter.
- **Not run locally as in CI:** Chromium needs system libraries that WSL lacks and I cannot install without `sudo`.
  Locally the browser tests ran in Playwright's own image (same version); CI installs the libraries (`--with-deps`).
- **For Szino:** the new CI jobs `frontend` and `frontend-e2e` are not required checks until they are added to the
  ruleset.

## A6b: the week view

- **Done alone:** the calendar and duration helpers, the week page, the unit and browser tests, 15 mutations, the CI
  cache of the Maven Wrapper (asked by Szino during the phase).
- **Went wrong, and found:**
  - the entry form opened below the table, out of sight; seen only on a screenshot of the running app, not in a test;
  - a loop variable named `day` inside a `day` loop; renamed before it caused confusion;
  - two mutations survived (a time zone without summer time, a zone east of UTC). I first thought one time zone was
    enough;
  - a mutation I wrote was wrong (it gave the right date by chance); I rewrote it rather than count it as caught.
- **Unsure:** `en-GB` as the one interface locale is my choice; a tenant setting for it would be a later decision.
- **Checked:** the Maven copy is used without the network, on a fresh builder with the network off; without it, the
  step failed.

## A7a, first commit: the Node version

- **Went wrong:** in A6b two checks exited with `3` because my shell ran Node 20 (no nvm in a non-interactive shell);
  I first blamed a PATH change of mine. Szino found the real reason. Now npm refuses a wrong Node, and `CLAUDE.md`
  says to load nvm first.

## A7a: approvals, reports, a kind 429

- **Decided alone** (Szino's autonomous mode): the A7 split, the hand-drawn SVG chart, no automatic retry after a
  429, the limits of the wait (30 s default, 10 min at most).
- **Went wrong, and found:**
  - `Date.parse('-5')` read a year, so a broken `Retry-After` meant "wait 0 seconds"; found by my own unit test;
  - a test with all timers faked hung for 5 seconds (Angular's scheduler uses them too); now only `setInterval` is
    faked and the clock comes from `NOW`;
  - the reports page first waited for the tenant settings with a `setInterval`; replaced by an effect before
    committing.
- **Caught by the drift check:** I ran `prettier --write src` inside `apps/frontend`, where the root `.prettierignore`
  does not apply, and it reformatted the generated `schema.d.ts`. The drift check failed (exit `1`), the file was
  restored, and `apps/frontend/.prettierignore` now names it too (`apps/` stays self-contained).
- **Not tested end to end:** a decision in the browser (it would use up the demo data) and a real 429 (the local
  stack has no gateway). Both are unit tests.

## A7b: the admin pages and the audit log

- **Done alone:** the four admin pages, their tests, the read-only admin browser test.
- **Recorded for A8, as Szino decided:** a fresh database for the browser tests, a real approval in the browser, and
  one demo user per data-changing test (not `workers: 1`).
- **Left out on purpose:** a browser test that changes admin data. The tenant settings are shared by every test, so
  it waits for the fresh database of A8.

## A8: the web edge, the headers, the browser tests

- **Done alone:** the headers file and its generator, the edge, the violation check, the fresh-database script, the
  new tests, the CI changes.
- **Measured before deciding:** `style-src` without `'unsafe-inline'` (166 violations, 28 style elements, the page
  without layout), then the narrower `style-src-attr 'none'`.
- **Went wrong, then fixed:**
  - the first run used the old edge image: compose does not rebuild an image that exists, so `apps/scripts/e2e.sh` now
    builds the edge each time;
  - I first counted Tilda's pending weeks by her approver role only, but an admin sees every week but their own: the
    test now picks Cili Thornaby's week by name;
  - a locator matched both a form and its field.
- **Found:** the "approved" message of the approvals page vanished at once (two routes). Fixed with one route.
- **Went wrong, then measured:** after turning autoCsp off, two runs failed: data did not load in time. I did not
  call it flaky. The edge and API logs showed the first requests of a fresh stack taking about 5 s under the parallel
  sign-ins, and a run after a warm-up passed. The expectations now wait 10 s; the reason is in the notes.
- **Asked, then decided by Szino:** autoCsp's hash changed with every build. Szino turned it off; a test now fails on
  any inline script in the built `index.html`, seen failing with one added on purpose.

## A9: the wrap-up

- **Done alone:**
  - the move into `apps/` and its check;
  - gitleaks in CI;
  - the Maven repository cache;
  - the load measurement;
  - the final "Before the platform" list.
- **Found on the way:**
  - `.sdkmanrc` was in the root while `CLAUDE.md` named `apps/api/`; it moved;
  - my first path rewrite turned the container's `/apps/frontend` into `/frontend`; seen and fixed before any run.
- **Measured before writing:** the first load run gave a throughput too low to believe (about 25 requests a second).
  The cause was the JIT at half a CPU, not the endpoints, so the script now warms up first.
- **Checked my own claims:** the CSV export streams, and the server is Tomcat with platform threads. These were checked
  in the code before the "worker" answer said so.
- **Went wrong, then fixed:**
  - the first backend run of the checks failed with "java: command not found": the `CLAUDE.md` line set `JAVA_HOME`
    and used it in the same `export`, where it is still empty. It is now two statements;
  - then Spotless refused a comment line I had made too long while moving the paths; `spotless:apply`, then green.

## After A9: one PostgreSQL pin

- **Done alone:** `TestDatabase` and the two scripts read the image from `apps/compose.yaml`.
- **Beyond the request, said in the pull request:** the smoke test and `measure-startup.sh` had their own copies,
  which Dependabot never updated; they read the compose file too.
- **Corrected before running:** my first pattern matched only pinned image lines, so an unpinned one would have been
  ignored. It now finds every PostgreSQL image line and requires each to be pinned.
- **Found by running it:** `measure-startup.sh` had not worked since A3 (the identity provider's settings became
  required), and no check ran it. Fixed. The measured start (18.0 s worst at 0.5 CPU) made the `startupProbe` on the
  platform list grow to 40 s.
- **Went wrong:** one browser run failed (an empty "Add a person" list). I had already deleted `test-results/` with its
  trace, so the cause is unknown. Two reruns passed. Written down, not fixed.
