# Dohhh

Serverless peer-to-peer trivia. Every install is a node; a game exists only as a
signed event log on the phones playing it.

Named for the noise you make when a fifteen-point bet goes wrong, which is the
only moment in this game that really matters. Spelled without an accent and
without a `u`: the OED-listed interjection is *d'oh*, phone keyboards do not
offer `ô` without a fight, and an accented character in a domain, a package name
or an app-store search field costs more than it conveys. If a circumflex is
wanted later it is a display-string change in one constant per surface.

You are not asked "do you know this". An opponent picks one of three categories
for you, somebody else each turn, and you bet **how much you think you know about
it** before you see the question: Too easy is worth 1 and costs 1, Easy
peasy is worth 2 and costs 1, Common Knowledge is worth 5 and costs 3, and Dohhh
is worth 15 and costs 10 - the names are ironic on purpose, none of the four is
actually easy. Get it right
and you keep the turn; get it wrong and it costs you and moves on. First to 46
wins outright, no waiting for the round to finish.

> **Status: working prototype.** The rules engine, the sync protocol and the web
> app are built, tested and verified end to end. The bundled bank is 3900
> questions across 65 categories, in English and in Dutch. Read
> [`docs/ADVERSARIAL-REVIEW.md`](docs/ADVERSARIAL-REVIEW.md) before forming an
> opinion about any of it; the known weaknesses are written down there, including
> the two that no amount of engineering settles.

## Layout

| Path | What it is |
| --- | --- |
| `packages/engine` | The game. Pure TypeScript: identity, join codes, seeded RNG, event log, deterministic reducer, scoring, question packs. No DOM, no I/O. |
| `packages/net` | Peer discovery, anti-entropy sync, QR join tickets, local storage. |
| `apps/pwa` | **The app you play.** Vite + React 19 + HeroUI v3, installable and offline-capable. |
| `docs/` | Plan, adversarial review, architecture, protocol. |

## Running it

```bash
pnpm install
pnpm dev             # http://localhost:5173
pnpm verify          # lint + typecheck + tests + production build
```

Two devices, one game:

1. On the first phone: **Host a game**, name it, open the lobby.
2. On the second: **Join a game** and either point the camera at the first
   phone's QR code, or type the four words.
3. Make two teams, with a player on each, and the host presses start. Whoever
   makes a team is on it. Latecomers can still join a team during the game.

The flags at the top switch between Dutch and English at any moment, for that
phone only: two people can play the same question in two languages.

Camera access needs HTTPS or `localhost` - a browser rule, not ours. The
four-word code works everywhere and is the fallback the UI offers when scanning
cannot work.

One phone, no lobby: **Play solo** from the home screen skips straight to a
game against a local auto-dealer - no second device, no network at all.

## Getting it onto your friends' phones

`pnpm build` writes a static `apps/pwa/dist/`, so "deploying" is copying a
directory. The one optional extra is a small function that hands out the TURN
logins, see below. The one hard constraint is that it must be
served over **HTTPS** (or `localhost`). That is not only the camera rule above:
Trystero derives its relay topic through `crypto.subtle`, which browsers expose
in secure contexts only, so over plain `http://192.168.x.x` or a `file://` URL
peers never discover each other at all and the game looks broken rather than
merely camera-less.

### Cloudflare Pages

```bash
scripts/deploy-pages.sh          # verify, build, publish to dohhh-dce.pages.dev
```

The script reads two variables from the environment and refuses to start
without them:

```bash
export CLOUDFLARE_API_TOKEN=...   # scoped to Account / Cloudflare Pages / Edit
export CLOUDFLARE_ACCOUNT_ID=...
```

The scope matters. A token minted for DNS edits will not deploy Pages, and it
fails with a bare 403 rather than saying so. If you keep these in a secret
store, decrypt into the environment rather than teaching the script your store.

That yields `https://dohhh-dce.pages.dev` with a real certificate: no accounts, no
database. For players on different networks, also set the TURN secrets, see
[`DEPLOY.md`](DEPLOY.md). Send the URL. A custom domain can CNAME to the
project later, but that buys nothing for a first test.

The deployed origin then propagates by itself: the QR ticket encodes
`location.origin + location.pathname`, so a scan lands on the same build the host
is running.

### Why not a self-signed certificate

Because nothing can accept it on the players' behalf. There is no browser API for
trusting a certificate from inside the page - that is the one thing the trust
store exists to prevent - so "have the app auto-OK it" is not a thing that can be
written. Every friend would have to click through an interstitial by hand, and
Chrome refuses to register a service worker on an origin with certificate errors
at all, so the install and offline paths die even after they do. A local CA via
`mkcert` does work, but only once each device installs and trusts the root - on
iOS that is a configuration profile plus a toggle buried in Settings, which is
more work than the one command above.

### Other routes

Any host that gives you a trusted certificate works, since all it has to do is
hand over a directory:

- **Your own ingress** - a container serving `dist/` behind whatever already
  terminates TLS for you. More moving parts than a first test needs, but it
  keeps the bundle on your own infrastructure.
- **`tailscale serve`** - private, but every player has to install Tailscale and
  join the tailnet, which is a lot to ask of a games night.

### Two things to know before the first session

- **Deploy before, not during.** Devices offer the update in a banner, so a
  redeploy mid-game can leave them on different question packs, and the protocol
  refuses mismatched packs at the door by design.
- **Same Wi-Fi is still preferred, but mixed networks now work.** Two TURN
  relays serve as a fallback (see `DEPLOY.md`), for
  symmetric NAT, carrier networks, and players split across different networks (one on Wi-Fi, one on 5G); it's
  only used when a direct connection fails, so same-Wi-Fi games never touch
  it. If the lobby stalls for two minutes with nobody arriving, check the code
  and the TURN relay's own uptime before assuming the network is the problem.

## How a game works

- **The tiers.** Named ironically, but authored dead straight: "Too easy" is a
  bachelor's degree in the field, "Easy peasy" is a master's, "Common Knowledge"
  is a PhD or ten years in it, and "Dohhh" is twenty years and following the
  literature. None of the four is general knowledge.
- **Categories.** Sixty-five, from Assyrian history to screen technology, with
  fifteen questions per tier in each. The list is in
  [`categories.ts`](packages/engine/src/categories.ts).
- **Identity.** Pick a name at first launch. The device generates an Ed25519
  keypair locally; the public key hashes to a permanent player id
  (`dh_` + 12 chars). Names need not be unique - the id is the identity, and it
  is what every signature resolves to. Nothing is sent anywhere.
- **Invitations.** A QR code, or four lowercase words (`amber-otter-glass-tide`)
  - 40 bits of entropy, speakable across a table.
- **Teams.** Any number of players per team, any number of teams. A game needs
  **two teams with a player each**: two people on one team is not a game.
- **A turn.** One *opponent*, somebody else each turn, gets three categories and
  picks one. If they take too long, the game picks. Then the acting team picks a tier; the
  phone that dealt has published a random nonce and the
  question is derived from the nonce, so the answering device cannot precompute
  it. Right, and the same team goes again. Wrong or out of time, and the turn
  passes.
- **Winning.** Crossing 46 wins outright, immediately, unless the host turned on
  "Finish the round", which gives every team its turn and settles ties in sudden
  death.

Scores can go negative, and a correct answer returns the turn with no limit -
both spec-faithful, both dangerous, both switchable when hosting. The
reasoning for each is in the review.

## Pub quiz and your own questions

Choose **Pub quiz** when hosting. One player is quiz master: they pick a question,
read it out, close the answers and reveal the right one. Every team answers on its
own phone, there are no timers, and the four levels score as in the normal game.
The role can move to anyone between questions.

**Question sets** on the home screen is where you write your own, for use in a pub
quiz. Sets stay on your phone. Share one with a QR code or four words, or export it
to a file, which is also the only backup. During a quiz every phone fetches the set
by itself. See the
[design](docs/superpowers/specs/2026-12-26-pub-quiz-design.md) for the rules.

## What "no central server" means here

No game server, no accounts, no matchmaking, no telemetry, and no copy of a
game anywhere but on the players' devices. All game traffic is direct WebRTC
whenever a direct path exists.

WebRTC still cannot introduce two devices unaided, so peer discovery rides public
Nostr relays carrying ICE candidates only, on a topic that is a hash of the join
code rather than the code itself. A TURN relay is a
fallback for the cases direct connection can't reach - symmetric NAT, carrier
networks, players split across different networks entirely - used only when
STUN-assisted direct connection fails. Two providers back each other up, and their logins come
from `/turn`, the only server code in this repo; it is the one exception to "nothing but
the players' devices carries game traffic," and it carries only opaque, already
end-to-end-encrypted WebRTC packets, never plaintext game state. If nobody
still arrives after two minutes, the app says so instead of spinning. Details
and the rest of the trade in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Tests

```bash
pnpm test    # engine rules, net sync, joining and resuming
pnpm verify  # lint + typecheck + tests + production build
```

CI runs the same gate on every push and pull request
([`.github/workflows/verify.yml`](.github/workflows/verify.yml)), plus the
browser tests (`pnpm --filter @dohhh/pwa test:e2e`).

Worth knowing what they cover, because the interesting ones are not unit tests:

- A full game is played out in-process: crossing the target score ends it
  immediately by default, and the round-completing/sudden-death path (for
  hosts who turn `finishTheRound` back on) is covered too.
- A real log is shuffled twenty times and re-reduced; the state must be identical
  every time. This is the property the whole no-server design rests on.
- Two sessions sync over an in-process mesh with deliberately dropped messages,
  and must converge without a leader.
- The question bank is audited for the one bias that survives option shuffling:
  if the correct answer were reliably the longest, a player who knows nothing
  could profit and the betting mechanic would be pointless. Measured, gated, and
  the gate only ratchets down. It has now caught the same authoring habit twice.


## Licence

MIT.
