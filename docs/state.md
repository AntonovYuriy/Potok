# State

Updated: 2026-12-25, commit — see `git log -1`.

## In progress

- **Two versions side by side.** The current release is frozen as *classic*
  (branch `classic`, Spring Boot 3.5, Postgres 16, its own data) and keeps
  running on the server on demand; `main` moves on to Spring Boot 4.2,
  Java 25 and Postgres 18. Both dashboards link to each other. The cron
  workflows move to the new version once its data is restored from the
  classic database.

## Blocked

- Nothing.

## Decided, not yet an ADR

- **`lint` checks defects, not formatting.** Spotless runs
  `removeUnusedImports`, `trimTrailingWhitespace` and `endWithNewline` in check
  mode. A full formatter is deliberately absent: `googleJavaFormat` disagrees
  with 159 of 161 files and `palantirJavaFormat` with 150, because the project
  indents with four spaces and both want their own. Adopting one means
  reformatting the tree in a single unreviewable diff — a separate task, and
  the owner's call, not a side effect of turning the linter on.
- **`test-integration` is a stub.** `src/test` carries no `@Tag`, so the
  Testcontainers cases cannot be addressed separately; they run inside
  `test`. Splitting them edits test sources — also its own task.
- **`test` runs `cleanTest test`.** The runner reuses its work directory and
  Gradle would otherwise report `:test UP-TO-DATE` and hand the gate a green
  it never earned.
- **Skips are red.** `make test` counts `skipped` in the JUnit XML and fails
  on anything above zero.
- **The dashboard is bilingual (EN default, UA) and translates wording only.**
  UI strings live in `static/i18n/{en,uk}.json`; help content gets
  side-by-side overlays (`help/templates.uk.json`, `help/reference.uk.json`,
  `help/connect.uk.md`) while ids, defaults, select options, YAML and code
  samples always come from the English originals — so the English files and
  their tests stay untouched. Not translated on purpose: data (workflow names,
  YAML, outputs), messages produced by the server (validation errors, preview
  summaries) and the text of notifications. The choice is remembered per
  browser (`localStorage`); switching repaints the open view except the YAML
  editor and the template form, which would lose unsaved input.
- **Jackson 3, natively.** No `spring-boot-jackson2` shim and no
  `use-jackson2-defaults`. Rows in the database were written by Jackson 2;
  `StoredDefinitionCompatibilityTest` pins down that they read back the same.
  Jackson 3 parse errors are unchecked (`JacksonException`), so a
  `catch (IOException)` around `readValue` no longer catches them.
- **Postgres 18 lives in a new volume.** `potok-pg18data`, mounted at
  `/var/lib/postgresql` as the 18 image expects. The old `potok-pgdata`
  holds a 16 cluster and belongs to classic. Data moves by
  `pg_dump -Fc` from classic and `pg_restore --no-owner` into the new
  database; the schema is the same, Flyway finds nothing to do.
- **Java 25 comes from the toolchain.** `settings.gradle.kts` applies the
  foojay resolver, so a runner without JDK 25 downloads it on first build.

## Traps

- **Merging the Spring Boot 4 work into `main` before classic is set up
  loses the data in the dashboard.** The merge deploys a stack with an empty
  Postgres 18 volume. Classic has to be running from its own branch and the
  dump restored first.
- **`TestRestTemplate` and `RestTemplate` are deprecated for removal** in
  Spring Framework 7.1 / Boot 4.2. The integration tests still use them;
  moving to `RestTestClient` is its own task.
- **Everything merged to `main` becomes public.** The mirror to the public
  GitHub repository runs on a nightly timer in server-infra, so the delay is
  hours, not minutes — but it is a delay, not a filter. Schedule and
  exceptions live there; the per-mirror state is visible in Gitea's
  push-mirror settings.
- **`.github/workflows/ci.yml` is not a working CI.** It looks live and is
  not: GitHub Actions is disabled on the mirror since 2026-08-02, so the
  workflow has not run since and will not run again. It is kept as the record
  of how the image the frozen Koyeb showcase still serves (`b93e1c2`) was
  built. The gate for this repository is `.gitea/workflows/gate.yml`.
- **Tests need a running Docker.** Testcontainers starts a real Postgres.
- **Editing `templates/` without `./gradlew renderExamples`** leaves
  `examples/` stale and turns the drift tests red.
- **A new UI string or help card needs its Ukrainian twin.**
  `HelpLocalizationTest` fails when `en.json`/`uk.json` keys or placeholders
  differ, when the UI calls a key that does not exist, when a card or form
  field has no entry in `templates.uk.json`, or when a code sample in
  `connect.uk.md` stops matching `connect.md` byte for byte.
- The `smoke` and `verify` targets expect `.env` next to
  `docker-compose.yml`; it is not in git by design.
- **`make verify` remaps the host ports** (`18080`, `55432`) through an
  override on stdin, because 8080 and 5432 on this machine belong to other
  projects. `docker-compose.yml` itself is never edited for this.
- **`make verify` runs in its own compose project** (`-p potok-verify`).
  Without it the project name came from the directory, and `down` reached
  whatever shared that name. Its own project is also what makes `down -v`
  safe: the one named volume belongs to verify and to nothing else, so each
  run gets a fresh database instead of yesterday's rows.
- **Teardown in `verify` runs whatever happened, and is proved.** `up`,
  `smoke` and `down` share one block with an `rc`; afterwards
  `scripts/stop-and-prove.sh` checks both published ports went quiet, because
  `docker compose down` exiting 0 is not proof that nothing answers. The rule
  is `STANDARD.md` §4; the script is a copy of
  `server-infra/templates/stop-and-prove.sh` and is maintained there.
