# Production backend on Oracle (api.tryreweave.app)

Server: Oracle Cloud Always Free, Ampere A1 (ARM), Ubuntu 24.04, user `ubuntu`.
This is the live backend (it replaced DigitalOcean App Platform). The phone builds
(`mobile-app/eas.json`) and desktop release builds (`MEMORY_API_URL`) point here.

## Layout on the server

`~/reweave/backend/` is a copy of this repo's `backend/` folder (no `node_modules`, `dist` or `.env`).
`~/reweave/backend/deploy/oracle/backend.env` holds the settings and secrets. It exists only on the server.

## backend.env

Start from your local `backend/.env`, then change:

| Setting | Staging value | Why |
|---|---|---|
| `PUBLIC_API_URL` | `https://api.tryreweave.app` | OAuth callback and webhooks use it |
| `NODE_ENV` | `production` | Refuses test-only settings (simulated bot) |
| `PROCESSING_QUEUE_SCOPE` | `staging-oracle` | Keeps jobs separate from developer machines |
| `RECORDING_BOT_PROVIDER` | `off` | Attendee isn't on this server yet |
| `ATTENDEE_*`, `RECORDING_ARTIFACT_*` | remove | Only used with bots |

`REDIS_URL` and `PORT` are set in `compose.yaml` (local Redis).

## Deploy or update

From the repo root on your Mac:

```sh
rsync -az --delete --exclude node_modules --exclude dist --exclude .env --exclude 'deploy/oracle/backend.env' \
  backend/ ubuntu@api.tryreweave.app:~/reweave/backend/
ssh ubuntu@api.tryreweave.app 'cd ~/reweave/backend/deploy/oracle && docker compose up -d --build'
```

Check: `curl https://api.tryreweave.app/health`. Logs: `docker compose logs -f backend`.

## Google sign-in for this server

Add `https://api.tryreweave.app/v1/google/oauth/callback` as an authorized redirect URI on the OAuth client in Google Cloud Console.

## Meeting bot (Attendee) on this server

Attendee runs next to the backend in `~/reweave/attendee/` (files: `./attendee/` here).
It is private: no published ports. The backend and Attendee share the Docker network
`reweave`; the backend calls `http://attendee-app:8000`, Attendee posts webhooks to
`http://backend:3000`, and recordings sit in local S3 (`http://seaweedfs:8333`).

The server is ARM, and upstream Attendee is x86-only, so it uses `Dockerfile.arm64` in the
Attendee repo (Chromium for arm64 instead of Chrome 134; no Zoom SDK, which Meet doesn't use).

```sh
# Update the Attendee code (from the Mac) and rebuild on the server
rsync -az --delete --exclude .env --exclude '.env.*' --exclude .s3.env --exclude .seaweed \
  --exclude wheels --exclude .git ~/Documents/projects/attendee/ ubuntu@api.tryreweave.app:~/reweave/attendee/src/
ssh ubuntu@api.tryreweave.app 'cd ~/reweave/attendee && sudo docker buildx build --load -f src/Dockerfile.arm64 -t reweave-attendee:arm64 src && sudo docker compose up -d'
```

First-time setup (already done on this server):
1. `docker network create reweave`
2. `attendee.env` and `s3.json` from the `.example` files (fresh secrets).
3. `docker compose up -d`, then create the bucket and run `setup_project.py`, which writes
   `ATTENDEE_API_KEY` and `ATTENDEE_WEBHOOK_SECRET` for `backend.env`.

Backend settings for the bot:

| Setting | Value |
|---|---|
| `RECORDING_BOT_PROVIDER` | `attendee` (`off` turns the bot off without touching anything else) |
| `ATTENDEE_API_URL` | `http://attendee-app:8000` |
| `ATTENDEE_WEBHOOK_URL` | `http://backend:3000/v1/recording/providers/webhook` |
| `ATTENDEE_API_KEY`, `ATTENDEE_WEBHOOK_SECRET` | from `setup_project.py` |
| `ATTENDEE_BOT_IMAGE` | `assets/reweave-bot.png` |
| `RECORDING_ARTIFACT_INTERNAL_HOSTS` | `seaweedfs` (plain http allowed only for this private name) |

Each bot is a full Chromium (about 1–2 GB of memory); this server fits roughly 4–6 at once.

Bots actually run on the x86 worker (`10.0.0.108`, reached via `ssh -J ubuntu@api.tryreweave.app`,
files: `./bot-worker/`, deployed to `~/reweave/attendee/` there). It runs two Celery workers:
`attendee-worker` (bots, queue `celery`) and `attendee-webhooks` (webhook delivery, queue
`webhooks`). Keep `DELIVER_WEBHOOK_CELERY_QUEUE=webhooks` and the Redis `visibility_timeout`
(`CELERY_BROKER_TRANSPORT_OPTIONS`) identical in both compose files: a bot task stays unacked for
the whole meeting, and with the 1-hour default Redis re-delivered it mid-meeting, filling the
worker so webhooks (including "ended") were never sent.
