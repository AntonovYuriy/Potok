# Deploying Potok

## The deployment that runs

Potok runs on the home server as a compose stack, deployed by a Gitea webhook
on merge to `main`. The mechanism — the webhook, `deploy.sh`, the shared
`deploy-template.sh`, its health check, rollback and log — belongs to the
infrastructure repository (`server-infra`), and lives there rather than being
restated here: a second copy stops matching the first the day either changes.

What this repository has to hold up its end:

- `docker-compose.yml` with a healthcheck on the app service;
- `/actuator/health` answering `{"status":"UP"}` once the app is ready;
- `.env` next to the compose file, mode 600, never in git.

Nothing else here triggers a deploy. Pushing to any branch other than `main`
is safe.

## Two editions

Since 2026-12-25 two editions run on the server (#17). The current one is
this branch, `main`, deployed as described above. The classic one is the
frozen `classic` branch — Spring Boot 3.5, Postgres 16, the original
dashboard — in its own directory and on its own port, asleep until someone
opens it. `POTOK_EDITION` and `POTOK_ALTERNATE_URL` tell each dashboard which
edition it is and where the other one lives.

The cloud showcase (Koyeb with a Neon database, kept awake by cron-job.org,
running an image published to GHCR) was retired the same day (#24).

## Configuration

Every knob is an environment variable; `.env.example` is the canonical list,
and the README explains what each one does.
