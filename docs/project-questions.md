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
