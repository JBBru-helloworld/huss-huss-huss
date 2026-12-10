# Huss Huss Huss: phase 2, 30-second rounds + all-time leaderboard

## Intent
Make the toy competitive and shareable. Visitors to huss.jbbru.com (often arriving from Joshua's portfolio or a shared photo) can play a **30-second round** and put their score on a **public all-time leaderboard**. The site is linked from the portfolio, so it must be **secure and safe**:
- no way to deface the page,
- no way to inject code,
- no personal data collected,
- cheating made annoying and fakes obvious,
- offensive names kept off the board.

## Decisions Joshua made
- Ranking: **most husses in a 30-second round.** Free play stays the default.
- Database: **Cloudflare D1** (free plan never pauses; 100k writes and 5M reads a day, 5 GB storage, enforced since 2026-09-01).
- Board: **all-time only.**
- Anti-cheat: **"sensible checks"**:
  - impossible scores rejected,
  - a real round is required: a single-use ticket issued at the start, accepted only after 30 s,
  - per-visitor rate limits,
  - Joshua can delete entries.
- Names: **nickname + filter**: up to 16 characters, letters/numbers/spaces, blocked words, remembered on the device.
- Build: **option 1**, one Worker serves both the site files and `/api/*`. Security must be a first-class requirement.
- **Country flag (added after approval):**
  - players can optionally pick a country, and its flag shows next to their name on the board;
  - flags come from the MIT-licensed **flag-icons** SVG set, self-hosted under `/flags/`;
  - there's no animated flag library, so flags get a gentle CSS wave, static under `prefers-reduced-motion`;
  - country names come from `Intl.DisplayNames` (in the player's own language);
  - the server accepts only a code from a fixed ISO 3166-1 alpha-2 allowlist, or none; it's stored as `scores.country`;
  - the client builds the flag URL only from allowlisted codes.

## Goals / non-goals / anti-goals
- **Goals:**
  - start → 3-2-1 → 30 s timer → results card → post score;
  - the top 10 all-time, plus "your rank";
  - one entry per player (best kept).
- **Non-goals:**
  - accounts or logins,
  - daily/weekly boards,
  - proving a score is real (impossible without video, and we never upload video),
  - an admin UI (a CLI command is enough).
- **Anti-goals (failure even if it works):**
  - an offensive name on the public board that Joshua can't remove quickly;
  - any script injection via names;
  - storing IP addresses or anything that identifies a person;
  - going over the free plan;
  - breaking the "your camera never leaves this device" promise.

## Approaches considered
1. **One Worker: static assets + `/api/*` script + D1 + rate-limit binding (chosen).** One project, one deploy. Same pattern as the portfolio's passenger counter.
2. A separate API Worker on its own subdomain: two deploys, cross-origin setup (CORS), no gain.
3. A Durable Object with SQLite instead of D1: good for one counter, but ranking/sorting is what SQL does well; more custom code.

## Architecture
```
browser ──GET /…──────────────▶ Worker ─▶ static assets (unchanged files in ./public)
        ──/api/round  POST────▶ Worker ─▶ D1 rounds (ticket)
        ──/api/score  POST────▶ Worker ─▶ verify ticket → D1 scores (upsert best)
        ──/api/board  GET─────▶ Worker ─▶ D1 top 10 (+ your rank)  [edge-cached 15 s]
```
- `wrangler.jsonc`:
  - `main: "worker/index.js"`;
  - `assets.run_worker_first: ["/api/*"]` (everything else is served straight from assets, so the Worker doesn't run for page loads);
  - a D1 binding `DB`;
  - three `ratelimits` bindings;
  - a secret `TICKET_SECRET` (set with `wrangler secret put`, never committed).
- Plain ES modules, no new runtime dependencies (WebCrypto and D1 are built in).

### Data (migrations/0001_init.sql)
```sql
CREATE TABLE rounds (
  id TEXT PRIMARY KEY,            -- random 128-bit, base64url
  player_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,    -- ms epoch, server clock
  used INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX rounds_started ON rounds(started_at);

CREATE TABLE scores (
  player_id TEXT PRIMARY KEY,     -- random UUID from the player's device; never shown publicly
  name TEXT NOT NULL,
  country TEXT,                   -- ISO 3166-1 alpha-2 from the allowlist, or NULL
  score INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX scores_rank ON scores(score DESC, updated_at ASC);
```
No IP addresses, user agents or locations are stored anywhere.

### API
All responses are JSON with `Cache-Control: no-store` (except the board), and all errors are generic (`{"error":"…"}`, no stack traces).

| Endpoint | Request | Checks | Effect |
|---|---|---|---|
| `POST /api/round` | `{playerId}` | origin, JSON, playerId is a UUID v4, rate limit 10/min | Creates a `rounds` row. Returns `{ticket}` = `roundId.startedAt.HMAC(roundId,playerId,startedAt)`. Opportunistically deletes rounds older than 24 h (LIMIT 100). |
| `POST /api/score` | `{ticket, playerId, name, score}` | origin, JSON ≤ 1 KB, rate limit 6/min, HMAC valid (constant-time compare), ticket's playerId matches, **33 s ≤ now − startedAt ≤ 10 min** (a 3 s countdown + 30 s round), score an integer 0–250, name passes the filter, ticket unused (`UPDATE rounds SET used=1 WHERE id=? AND used=0` must change 1 row) | Upserts the best: `INSERT … ON CONFLICT(player_id) DO UPDATE SET score=MAX(score,excluded.score), name=excluded.name, updated_at=…`. Returns `{best, rank}`. |
| `GET /api/board?me=<playerId>` | none | rate limit 60/min; `me` optional, must be a UUID | Top 10 `{rank,name,score}` (never player IDs) + `{me:{rank,score,name}}`. The top-10 part is cached at the edge for 15 s via the Cache API; `me` is computed per request. |

Any other method or path under `/api/` returns 405/404.

### Security design (threat → control)
- **SQL injection** → only D1 prepared statements with `.bind()`; no string-built SQL anywhere.
- **XSS via names** →
  - the server allows only `^[A-Za-z0-9 _.-]{1,16}$` after trimming and collapsing spaces;
  - the client renders every name with `textContent`, never `innerHTML`;
  - a **Content-Security-Policy** is added for the whole site, so injected script couldn't run even if both of the above failed. Starting point: `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; media-src 'self' blob: mediastream:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. Verify MediaPipe still loads under it and relax only what it needs.
- **Offensive names** →
  - blocked-word list (lowercased, leetspeak-normalised: 0→o, 1→i, 3→e, 4→a, 5→s, 7→t, @→a, $→s; spaces/punctuation stripped before matching);
  - reserved names (`jbbru`, `admin`, `moderator`, `huss`) are refused;
  - a removal command (below). The list lives in `worker/blocklist.js`.
- **Fake scores (casual)** →
  - a single-use, HMAC-signed ticket bound to the player and the server start time;
  - a minimum elapsed time;
  - a score cap (250: the client counts at most one huss per 120 ms; was 150 = 5/s before the huss gate);
  - rate limits.

  A determined coder can still post a believable fake; Joshua removes it. That residual risk is accepted.
- **Ticket forgery / replay** →
  - HMAC-SHA256 with a 256-bit secret;
  - constant-time compare;
  - single-use flag in D1;
  - a 10-minute expiry.
- **CSRF / other sites calling the API** →
  - POSTs must send `Content-Type: application/json` and an `Origin` header equal to `https://huss.jbbru.com` (or the workers.dev / localhost dev origins);
  - no CORS headers are sent, so browsers block cross-site reads.
- **Spam / resource abuse** →
  - Workers rate-limit bindings keyed by a hash of the client IP (the hash is used only in memory, never stored);
  - a body size cap;
  - opportunistic cleanup keeps `rounds` small;
  - the board is edge-cached;
  - estimated use stays far under the free limits (about 3 writes per round).
- **Impersonating another player's entry** → the player ID is a random UUID kept on the device and never returned by the API, so it can't be guessed from the board.
- **Secrets** →
  - `TICKET_SECRET` is generated locally (`openssl rand`), set via `wrangler secret put` (local dev uses `.dev.vars`, already gitignored);
  - it never appears in the repo or chat output.
- **Errors** → generic messages; details only in `console.error` (Workers logs).
- **Headers** → keep the existing `nosniff`, `Referrer-Policy` and `Permissions-Policy`, and add the CSP plus `X-Frame-Options: DENY` in `public/_headers`.

### Moderation
`npm run board:remove -- "<name>"` → runs `wrangler d1 execute huss-board --remote --command "DELETE FROM scores WHERE name = ?"` with the name passed as a bound parameter (via `--json` params, or a script that safely escapes it), and prints how many rows were removed. `npm run board:top` lists the top 20 with player IDs, for checking.

## Front end
- **Panel:** a **Start round** button (primary) above **Take a photo** (quiet).
- **During a round:**
  - a 3-2-1 countdown (reuses the photo countdown), then the rep number area shows **seconds left** plus a draining sodium bar;
  - the reps counter resets to 0 for the round;
  - the photo button and sensitivity slider are disabled.
- **At 0:** a "Time!" stamp, then a **results `<dialog>`** in the same style as the photo preview:
  - the score,
  - the name field (saved in `localStorage huss.name`),
  - inline name validation that mirrors the server rules,
  - buttons: **Post score** → shows "Posted · #4", then **Play again** and **Take a photo**.
  - Network/validation errors are shown inline in the interface's voice ("That name isn't allowed. Try another.", "Couldn't reach the board. Your score is still here, try Post again.").
- **Leaderboard section** in the side panel below "How to train" (and below the panel on mobile): a heading "Leaderboard", an ordered list of the top 10 (rank, name, score), and your row highlighted or appended as "You · #23 · 31". It refreshes after posting and every 60 s while visible.
- **Player ID:** `crypto.randomUUID()` stored in `localStorage huss.player`.
- **Privacy line** added near Post: "Posting shows your nickname and score publicly."
- The phase-1 seam is used: `score.js` events plus a new `round.js` state machine (`idle → countdown → running → done`).

## Testing
- **Unit tests (node:test):**
  - name validation and blocklist normalisation (including leetspeak and spacing tricks);
  - ticket sign/verify (valid, tampered, wrong player, too early, expired);
  - score bounds;
  - the round state machine.
- **Worker integration** against `wrangler dev` with local D1 (curl script):
  - the happy path, then each attack:
    - forged ticket, reused ticket, early submit, score 999, bad name, `<script>` name, wrong Origin, wrong content type, oversized body;
  - flooding past the rate limit;
  - SQL metacharacters in the name (`'; DROP TABLE scores;--` must be rejected by validation and couldn't execute anyway).
- **Browser check:**
  - the CSP doesn't break MediaPipe, fonts, sounds or photos (no console violations);
  - a full round via the fake-camera replay;
  - the results dialog, board rendering, and a name with `<b>` shown as literal text.
- **Deploy:** create the D1 database, apply the migration, set the secret, deploy. Ask Joshua before deploying.

## Calls settled during review (Claude's calls; Joshua can override)
- **When the ticket is issued:** when Start round is pressed, before the 3-2-1; hence the 33 s minimum. If `/api/round` fails (offline), the round still plays, but the results card says the board is unreachable and Post is disabled.
- **The tab is hidden mid-round:** the round is abandoned (tracking already pauses when hidden), with a "Round stopped" note.
- **Only husses during the running 30 s count** toward the round score.
- **Ties:** whoever reached the score first ranks higher. Rank = 1 + count of entries with a higher score, or the same score and an earlier `updated_at`.
- **Name changes:** posting always updates your board name to the latest nickname; the score keeps the max.
- **Reserved names** (`jbbru`, `admin`, `moderator`, `huss`) are refused for everyone. Joshua can still put his own entry under "jbbru" with a local command if he wants.
- **The removal command:** `wrangler d1 execute` can't bind parameters, so the script first validates the name against the same strict regex (letters, digits, space, `_ . -`; no quotes possible), then runs the DELETE. No injection path.
- **Worker config:** `assets.binding: "ASSETS"`, keeping `not_found_handling: "single-page-application"`. The Worker only runs for `/api/*`.
- **The rate-limit binding** works on the Workers Free plan (the portfolio already uses it there).

## Left to the builder
- The exact blocklist contents (a reasonable English list).
- Styling details within the existing Night-town tokens.
- Rate-limit namespace IDs.
- The dev-origin allowlist mechanics.
