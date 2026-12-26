# Deploy

- Target: Cloudflare Pages, project `dohhh`, via Wrangler.
- Script: `scripts/deploy-pages.sh` — verify, build, publish. Single entry point, don't call wrangler by hand.

## Prereqs

- `pnpm` installed.
- Env vars, sourced from `.env.deploy-secrets` (not committed):
  - `CLOUDFLARE_API_TOKEN` — scoped to **Account / Cloudflare Pages / Edit**. A DNS-scoped token 403s here.
  - `CLOUDFLARE_ACCOUNT_ID`

## TURN relays

Players on different networks often need a relay. The app uses two, ExpressTURN
and Metered, so one can stand in for the other. Their logins are Pages secrets,
handed to the app by `apps/pwa/functions/turn.ts`. The same four values are in
your local `.env`:

```bash
cd apps/pwa
for name in TURN_USERNAME TURN_PASSWORD METERED_TURN_USERNAME METERED_TURN_PASSWORD; do
  sed -n "s/^$name=//p" ../../.env | tr -d "\"'\n" | pnpm dlx wrangler@4 pages secret put "$name" --project-name dohhh
done
```

Run this again after changing a password at a provider, then deploy: secrets
apply from the next deploy. The deploy script stops if one is missing.

This keeps the logins out of git, not secret from players: any browser that uses a
relay has to know its login.

## Run

```bash
set -a && source .env.deploy-secrets && set +a
bash scripts/deploy-pages.sh
```

## What the script does

- `pnpm verify` — lint + typecheck + test + build. Fails closed: a broken build never gets published, since every open device is offered whatever's live.
- `wrangler pages project create dohhh` — idempotent-ish, tolerates "already exists".
- `wrangler pages deploy apps/pwa/dist --project-name dohhh --branch main`.
- Prints the deploy URL + a same-cert / same-pack-version reminder.

## Before sending the link around

- Open it yourself, check the padlock. Join code + QR scanner need a secure context — http:// or an untrusted cert means peers can't find each other.
- **Never redeploy mid-session.** Devices are offered the update; a device on the new question pack refuses to play one still on the old (by design — see README R-15).

## Gotchas

- Wrangler warns on uncommitted changes in the working tree (`--commit-dirty=true` silences it) — doesn't block the deploy, but means the live bundle may not match any commit. Commit first if that matters.
- `CLOUDFLARE_*` vars only ever belong in `.env.deploy-secrets`, never `.env` (that one ships to the browser) and never imported into any file that ends up in the client bundle.
