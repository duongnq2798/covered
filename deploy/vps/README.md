# Covered on the owner's VPS

Since 2026-12-12 Covered's server also runs on the owner's VPS, at https://77-216-230-5.sslip.io.

- Everything lives in `/srv/covered` on the VPS, as its own compose project named `covered`. It has its own network and volumes, and runs two containers, `covered-app` and `covered-caddy`.
- The VPS also runs other projects. Never touch containers, volumes, networks or firewall rules outside this project.
- `compose.yml` and `Caddyfile` here are the copies running there.
- Caddy gets the Let's Encrypt certificate and forwards to the app, WebSockets included. It is one proxy hop, which is what the server trusts (`src/server.ts`).
- The secrets are in `/srv/covered/.env` (mode 600): `ANTHROPIC_API_KEY`, `SESSION_SECRET` and `TWILIO_AUTH_TOKEN`. The owner writes them, and they are never in this repo.
- Since 2026-12-13 `.env` also sets `TELEPHONY=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_PHONE_NUMBER` and `TRY_PHONE_ACCESS_CODE`, so Try it phone mode places real calls (see the live runbook in `docs/superpowers/notes/`). Every other call stays simulated. A restart drops a call in progress, so deploy when no phone run is open.
- Since 2026-12-17 the Caddyfile also has a site block for `scamdrill.77-216-230-5.sslip.io`. It proxies to `scamdrill-app`, Scam Drill's own compose project in `/srv/scamdrill`, which joins `covered_default` for this. Nothing else of Covered is shared. Scam Drill's runbook is in its own repo (`deploy/RUNBOOK.md`).
- Caddy proxies to the container name `covered-app`, never the service name `app`: Scam Drill's compose service was also called `app` on `covered_default`, so from 2026-12-17 17:34 to 18:32 UTC Docker's DNS sent part of Covered's traffic to Scam Drill. The Caddyfile is a single-file bind mount, so edit it in place (no `sed -i`, which swaps the file) or run `docker restart covered-caddy` after changing it.
- The app is capped at 512 MB of memory and 1 CPU, Caddy at 128 MB and half a CPU, so the other projects keep their share.

## Deploy a new version (after the owner's yes)

Run these from the repo, with the commit already pushed:

```sh
ssh ledgerline-vps 'rm -rf /srv/covered/src && mkdir -p /srv/covered/src'
git archive --format=tar origin/main | ssh ledgerline-vps 'tar -x -C /srv/covered/src'
```

Then set the new short SHA in `compose.yml` (`GIT_SHA` and `image`), copy it up, and on the VPS run:

```sh
cd /srv/covered/src && docker build --build-arg GIT_SHA=<sha> -t covered:<sha> .
cd /srv/covered && docker compose up -d --no-build
```

The VPS is busy, so the build can take 15–25 minutes. Check `/healthz` and `/api/status` afterwards.
