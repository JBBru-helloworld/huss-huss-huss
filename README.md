# Huss Huss Huss

A webcam toy: karate-chop down, hear a *huss*. Hand tracking runs in your browser, and your camera never leaves your device. Play 30-second rounds and post your score to the all-time leaderboard.

**Play it at [huss.jbbru.com](https://huss.jbbru.com)**

<p align="center">
  <img src="docs/screenshot-desktop.png" alt="Huss Huss Huss on desktop: a night-time skyline, the camera window, the rep counter and the all-time leaderboard with country flags" width="74%">
  &nbsp;
  <img src="docs/screenshot-phone.png" alt="Huss Huss Huss on a phone" width="20%">
</p>

<sub>Leaderboard names in the screenshot are examples.</sub>

## How it's built

- `public/`: the site (plain HTML/CSS/ES modules, no build step). Chop detection combines MediaPipe hand tracking (`slash.js`) with block-matching motion sensing (`motion.js`).
- `worker/`: a Cloudflare Worker that only runs for `/api/*` (round tickets, scores, board). Everything else is served straight from `public/`.
- `migrations/`: the D1 schema. Scores store a random player ID, nickname, optional country code and best score. No IPs or personal data.

## Run locally

```sh
npm install
npm run vendor            # MediaPipe runtime + model and country flags into public/
printf "TICKET_SECRET=%s\n" "$(openssl rand -hex 32)" > .dev.vars   # local signing key (gitignored)
npm run db:migrate:local  # create the local D1 tables
npm run dev               # http://127.0.0.1:8787
```

## Tests

```sh
npm test          # unit tests (name rules, tickets, rounds, board rendering, detectors)
npm run api:test  # attack + happy-path checks against a running `npm run dev` (takes ~35 s)
```

## Deploy

```sh
npx wrangler login
npm run db:migrate:remote
openssl rand -hex 32 | npx wrangler secret put TICKET_SECRET   # once; never commit it
npm run deploy
```

## Moderating the leaderboard

```sh
npm run board:top                  # top 20 with player ids
npm run board:remove -- "Bad Name" # delete every entry with exactly that name
```

Add `--local` to either command to target the local dev database. Names that should never appear can be added to `public/src/blocklist.js` (then deploy).

## Security notes

- SQL only via prepared statements. Names are limited to `A–Z a–z 0–9 space _ . -` and always rendered as text, and a strict Content-Security-Policy blocks any script that isn't the site's own.
- Scores need a signed, single-use round ticket from the server, are accepted no sooner than 33 s after the round starts, and are capped at 250 (the most a 30 s round can count: one huss per 120 ms). Every endpoint is rate-limited per visitor.
- POSTs must come from the site itself (same-origin check). The API never returns player IDs.

## Tuning

Slash thresholds live in `public/src/slash.js` and `public/src/motion.js`. Press `D` on the page for a live debug view.
