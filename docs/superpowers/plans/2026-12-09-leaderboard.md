# Rounds + Leaderboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 30-second rounds whose scores post to a secure, public, all-time top-10 leaderboard at huss.jbbru.com.

**Architecture:** The existing `huss` Worker gains a script (`worker/index.js`) that only runs for `/api/*` (`run_worker_first`). Static files are untouched. Scores live in D1, rounds are single-use HMAC tickets, and abuse is limited by rate-limit bindings. The front end adds a round state machine, a results dialog and a board list. Name rules live in one module shared by the Worker and the browser.

**Tech Stack:** Cloudflare Workers + static assets, D1 (SQLite), Workers rate-limit binding, WebCrypto HMAC-SHA256, plain ES modules, node:test, wrangler 4.

**Spec:** `docs/superpowers/specs/2026-12-09-leaderboard-design.md`

## Global Constraints
- No new runtime dependencies. No build step for `public/`.
- SQL only via D1 prepared statements with `.bind()`; never string-built SQL.
- Names render only via `textContent`; never `innerHTML` for user data.
- Name rule: trim, collapse spaces, then `^[A-Za-z0-9 _.-]{1,16}$`. Reserved: `jbbru`, `admin`, `moderator`, `huss` (case-insensitive, after normalisation).
- Score: integer 0–150. Ticket accepted when 33 000 ms ≤ now − startedAt ≤ 600 000 ms, once.
- Rate limits per client: round 10/min, score 6/min, board 60/min.
- Allowed origins: `https://huss.jbbru.com`, `https://huss.plandorablog.workers.dev`, `http://127.0.0.1:8787`, `http://localhost:8787`.
- Store no IP addresses, user agents or locations. Never return `player_id` from the API.
- `TICKET_SECRET` only via `wrangler secret put` and `.dev.vars` (gitignored); never committed or printed.
- Commit messages carry no Co-Authored-By or Claude attribution.
- Copy is sentence case, in the interface's voice; errors say what happened and what to do.

## Review Focus
- A name with accents or emoji ("José", "🔥") → rejected with "Use letters, numbers, spaces, _ . or -", not a crash or a silent strip. (Task 1 test)
- Double-clicking Post / retrying after a slow response → the second request gets 409 `already_posted`; the UI shows the existing rank, not an error. (Task 3 attack script + Task 6 handling)
- An empty board on day one → "No scores yet. Finish a round to be first." (Task 6 test)
- localStorage unavailable (Safari private mode throws) → the player ID and name fall back to in-memory, and the round still posts. (Task 5 test)
- Board fetch fails (offline / 429) → the list keeps the last data and shows "Couldn't load the board." with no unhandled rejection. (Task 6 test)

---

### Task 1: Shared name rules + blocklist

**Files:**
- Create: `public/src/names.js`, `public/src/blocklist.js`
- Test: `test/names.test.js`

**Interfaces:**
- Produces: `cleanName(raw: string) -> string` (trim + collapse whitespace); `checkName(raw: string) -> { ok: true, name: string } | { ok: false, reason: "empty"|"chars"|"long"|"blocked"|"reserved" }`; `NAME_HINTS: Record<reason, string>` (user-facing copy); `normaliseForFilter(s: string) -> string` (lowercase, leetspeak map 0→o 1→i 3→e 4→a 5→s 7→t @→a $→s, strip non-letters).
- `blocklist.js` exports `BLOCKED: string[]` (lowercase stems, substring-matched against the normalised name) and `RESERVED: string[]` (exact match against the normalised name).

- [ ] **Step 1: Write the failing tests** in `test/names.test.js`:
  - `checkName("  Gym   Rat ")` → `{ok:true, name:"Gym Rat"}`
  - `checkName("")` and `checkName("   ")` → reason `"empty"`
  - `checkName("a".repeat(17))` → `"long"`
  - `checkName("José")`, `checkName("🔥")`, `checkName("<b>hi</b>")`, `checkName("'; DROP TABLE scores;--")` → `"chars"`
  - `checkName("sh1t")`, `checkName("S H I T")`, `checkName("$hit_head")` → `"blocked"`
  - `checkName("JBBRU")`, `checkName("j.b.b.r.u")`, `checkName("Admin")` → `"reserved"`
  - `checkName("Scunthorpe")` → `"blocked"` (substring matching accepts rare false positives over letting slurs through; documented in `blocklist.js`)
  - every reason has a non-empty `NAME_HINTS` entry.
- [ ] **Step 2: Run** `npm test` → FAIL (module missing).
- [ ] **Step 3: Implement** `names.js` and `blocklist.js` (a reasonable English profanity/slur list as stems).
- [ ] **Step 4: Run** `npm test` → all pass.
- [ ] **Step 5: Commit** `Add shared nickname rules and blocklist`.

### Task 1b: Country allowlist + flags (added)

**Files:**
- Create: `public/src/countries.js`
- Modify: `scripts/vendor.sh` (copies `node_modules/flag-icons/flags/4x3/<code>.svg` for each allowlisted code into `public/flags/`, plus the flag-icons LICENSE)
- Test: `test/countries.test.js`

**Interfaces:**
- Produces: `COUNTRIES: string[]` (lowercase ISO 3166-1 alpha-2 codes that flag-icons has); `checkCountry(raw) -> { ok: true, country: string|null } | { ok: false }` (empty/undefined → null; otherwise must be in `COUNTRIES`, case-insensitive); `flagUrl(code) -> string|null` (`/flags/${code}.svg` only for allowlisted codes); `countryName(code, locale?) -> string` via `Intl.DisplayNames` (falls back to the uppercase code).

- [ ] **Step 1: Failing tests:**
  - `checkCountry("GB")` → `{ok:true,country:"gb"}`
  - `checkCountry("")` / `checkCountry(undefined)` → `{ok:true,country:null}`
  - `checkCountry("xx")`, `checkCountry("../x")`, `checkCountry("gbr")`, `checkCountry("<b>")` → `{ok:false}`
  - `flagUrl("../etc")` → null
  - `COUNTRIES` has more than 190 entries, all matching `^[a-z]{2}$`
  - `countryName("jp","en")` → "Japan"
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** `npm i -D flag-icons`, then implement and extend `vendor.sh`; run `npm run vendor`. **Step 4:** `npm test` → pass, and `ls public/flags | wc -l` > 190.
- [ ] **Step 5: Commit** `Add country allowlist and self-hosted flags`.

Task 3 also accepts an optional `country` in `POST /api/score` (validated with `checkCountry`; invalid → 400 `bad_country`), stores it, and returns it in board rows as `country` (or null). Its attack script adds `country:"../../x"` → 400 and `country:"gb"` → shown in the board. Task 6 adds a "Country (optional)" `<select>` (options built with `textContent` from `COUNTRIES` sorted by `countryName`, first option "No flag") to the results dialog, saved in `localStorage "huss.country"`, and board rows render `<img class="flag" src=flagUrl(code) alt=countryName(code) width=24 height=18>` only when `flagUrl` returns a URL. The waving flag CSS is disabled under reduced motion.

### Task 2: Round tickets

**Files:**
- Create: `worker/tickets.js`
- Test: `test/tickets.test.js`

**Interfaces:**
- Produces: `signTicket(secret: string, roundId: string, playerId: string, startedAt: number) -> Promise<string>` returning `${roundId}.${startedAt}.${b64url(hmac)}`; `verifyTicket(secret, ticket, playerId, now) -> Promise<{ok:true, roundId:string, startedAt:number} | {ok:false, reason:"malformed"|"bad_sig"|"too_early"|"expired"}>`; `newRoundId() -> string` (16 random bytes, base64url); constants `MIN_ROUND_MS = 33000`, `MAX_ROUND_MS = 600000`.
- The HMAC message is `${roundId}|${playerId}|${startedAt}`. Compare signatures in constant time (XOR over equal-length byte arrays; unequal length → bad_sig).

- [ ] **Step 1: Write failing tests:**
  - a round-trip at now = start + 40 000 → ok with the same roundId
  - one flipped character in the sig → `bad_sig`
  - a different playerId → `bad_sig`
  - an edited startedAt → `bad_sig`
  - start + 32 999 → `too_early`
  - start + 600 001 → `expired`
  - `"abc"` / `""` / 4 dot parts → `malformed`
  - two `newRoundId()` calls differ and match `^[A-Za-z0-9_-]{22}$`
- [ ] **Step 2: Run** `npm test` → FAIL.
- [ ] **Step 3: Implement** with `crypto.subtle` (works in Node 24 and Workers).
- [ ] **Step 4: Run** `npm test` → pass.
- [ ] **Step 5: Commit** `Add signed single-use round tickets`.

### Task 3: Worker API + D1 + config

**Files:**
- Create: `worker/index.js` (router + handlers), `worker/db.js` (queries), `migrations/0001_init.sql` (schema exactly as in the spec), `scripts/api-attack-test.sh`, `.dev.vars` (local only, gitignored: `TICKET_SECRET=<openssl rand -hex 32>`)
- Modify: `wrangler.jsonc`, `package.json` (scripts `db:migrate:local`, `db:migrate:remote`, `api:test`)

**Interfaces:**
- Consumes: `checkName`, `cleanName` (Task 1, imported from `../public/src/names.js`); `signTicket`, `verifyTicket`, `newRoundId` (Task 2).
- Produces (HTTP):
  - `POST /api/round {playerId}` → 200 `{ticket}`
  - `POST /api/score {ticket, playerId, name, score}` → 200 `{best, rank}` | 400 `{error:"bad_request"|"bad_name", reason?}` | 403 `{error:"forbidden"}` | 409 `{error:"already_posted"}` | 422 `{error:"bad_ticket"}` | 429 `{error:"slow_down"}`
  - `GET /api/board?me=` → 200 `{top:[{rank,name,score}], me:{rank,name,score}|null}`
  - unknown `/api/*` → 404; wrong method → 405
- `db.js`:
  - `createRound(db, id, playerId, now)`
  - `useRound(db, id) -> boolean` (true when `changes === 1`)
  - `upsertBest(db, playerId, name, score, now) -> {best}`
  - `rankOf(db, playerId) -> {rank, name, score} | null`
  - `top10(db) -> [...]`
  - `pruneRounds(db, now)`
- `wrangler.jsonc` adds:
  - `main: "worker/index.js"`
  - `assets.binding: "ASSETS"` and `assets.run_worker_first: ["/api/*"]`
  - `d1_databases: [{binding:"DB", database_name:"huss-board", database_id:<from create>, migrations_dir:"migrations"}]`
  - `ratelimits`: `ROUND_LIMIT` 10/60 s, `SCORE_LIMIT` 6/60 s, `BOARD_LIMIT` 60/60 s, with distinct `namespace_id`s
- Rate-limit key: SHA-256 hex of `CF-Connecting-IP` (fallback `"local"`), computed per request, never stored.
- POST guard order: method → origin allowlist → `content-type` starts with `application/json` → `content-length` ≤ 1024 and body ≤ 1024 bytes → JSON parse → rate limit → field validation.
- Board: cache the top-10 JSON with `caches.default` under a synthetic key for 15 s (`Cache-Control: public, max-age=15`); compute `me` per request. Other responses: `Cache-Control: no-store`.
- Every response also sets `X-Content-Type-Options: nosniff`. Catch-all errors → 500 `{error:"server_error"}`, with the detail in `console.error` only.

- [ ] **Step 1: Create the D1 database:** `npx wrangler d1 create huss-board` and put the returned `database_id` in `wrangler.jsonc`. Run `npm run db:migrate:local`. Expected: the tables are created in local D1.
- [ ] **Step 2: Write `scripts/api-attack-test.sh`** (curl against `http://127.0.0.1:8787`, prints PASS/FAIL per check, exits non-zero on any FAIL). Checks:
  - the happy path: round → wait 34 s → score 42 → 200, rank 1; board shows `{rank:1,name:"Tester",score:42}` and no `player` key anywhere in the body
  - the same ticket again → 409
  - a score posted 2 s after its round → 422
  - a tampered ticket → 422
  - a ticket used with another playerId → 422
  - score 999, score -1, score 12.5, score "42" → 400
  - names `<script>alert(1)</script>`, `'; DROP TABLE scores;--`, `jbbru`, `sh1t` → 400 `bad_name`; the scores table still exists afterwards
  - an `Origin: https://evil.example` POST → 403
  - `text/plain` content type → 400
  - a 2 KB body → 400
  - `GET /api/score` → 405; `/api/nope` → 404
  - 12 rapid `/api/round` calls → at least one 429
  - a lower second score for the same player keeps best 42 and updates the name
  - `GET /` still returns the page (assets unaffected)
- [ ] **Step 3: Run** `npm run dev` in the background, then `npm run api:test`. Expected: FAIL (no worker yet).
- [ ] **Step 4: Implement** `worker/db.js` and `worker/index.js`.
- [ ] **Step 5: Run** `npm run api:test` → all PASS. `npm test` → still all pass.
- [ ] **Step 6: Commit** `Add leaderboard API on D1 with tickets, origin checks and rate limits` (never `.dev.vars`).

### Task 4: Site-wide Content-Security-Policy

**Files:**
- Modify: `public/_headers`

- [ ] **Step 1: Add** the CSP from the spec plus `X-Frame-Options: DENY` under `/*`.
- [ ] **Step 2: Browser check** against `wrangler dev` with the fake-camera canvas stream (the same technique used in phase 1): Start → hand tracker loads, sounds play, a photo composes, and `list_console_messages` shows **no CSP violations**. If MediaPipe needs more (for example `blob:` in `script-src`), add only that directive and note why in a comment in `_headers`.
- [ ] **Step 3: Verify** `curl -sI http://127.0.0.1:8787/ | grep -i content-security-policy` prints the policy.
- [ ] **Step 4: Commit** `Add Content-Security-Policy`.

### Task 5: Round state machine + client API + identity

**Files:**
- Create: `public/src/round.js`, `public/src/api.js`, `public/src/identity.js`
- Test: `test/round.test.js`, `test/identity.test.js`

**Interfaces:**
- `createRound({ now: () => number, durationMs = 30000, countdownMs = 3000 })` → `{ state: "idle"|"countdown"|"running"|"done", start(), tick() -> {state, secondsLeft, countdown}, addHuss() -> boolean (true only while running), abandon(), score: number, reset() }`. Pure (inject the clock), no DOM.
- `api.js`:
  - `startRound(playerId) -> Promise<string|null>` (ticket, or null on any failure)
  - `postScore({ticket, playerId, name, score}) -> Promise<{ok:true,best,rank} | {ok:false, error, reason?}>`; a 409 maps to `{ok:true, already:true}` followed by a board fetch for the rank
  - `getBoard(playerId) -> Promise<{top, me} | null>`
  - all via `fetch` with JSON headers; never throws
- `identity.js`: `playerId() -> string` (a `crypto.randomUUID()` persisted in `localStorage "huss.player"`), `savedName() -> string`, `saveName(n)`. Every storage access is wrapped in try/catch with an in-memory fallback.

- [ ] **Step 1: Failing tests** (`round.test.js`, with a fake clock):
  - start → countdown 3,2,1 → running at 3000 ms
  - `addHuss` during the countdown → false and score 0
  - 3 hisses while running → score 3
  - at 33 000 ms the state is `done` and `addHuss` → false
  - `abandon()` mid-run → `idle`, score 0
  - `secondsLeft` ticks 30 → 0
- [ ] **Step 2: Failing tests** (`identity.test.js`): with a stub `globalThis.localStorage` whose methods throw, `playerId()` returns a valid UUID and returns the same value on a second call; with a working stub it persists the value.
- [ ] **Step 3: Run** `npm test` → FAIL.
- [ ] **Step 4: Implement** the three modules.
- [ ] **Step 5: Run** `npm test` → pass.
- [ ] **Step 6: Commit** `Add round state machine, API client and player identity`.

### Task 6: Round + leaderboard UI

**Files:**
- Create: `public/src/board.js`
- Modify: `public/index.html`, `public/style.css`, `public/src/app.js`
- Test: `test/board.test.js`

**Interfaces:**
- Consumes: Task 5 modules; `checkName`, `NAME_HINTS` (Task 1).
- `board.js`: `renderBoard(listEl: HTMLOListElement, meEl: HTMLElement, data: {top, me} | null, prev) -> void`. It builds `li` elements with `textContent` only and highlights the row whose rank equals `me.rank`. Empty `top` shows "No scores yet. Finish a round to be first."; `null` data shows "Couldn't load the board." and keeps the previous rows.

- [ ] **Step 1: Failing tests** in `test/board.test.js`, using a minimal fake DOM (objects with `textContent`, `append`, `classList`, `replaceChildren`):
  - a name `<b>x</b>` ends up as literal `textContent`, and no `innerHTML` is ever assigned (the fake throws if it is)
  - an empty list shows the empty-state copy
  - `null` keeps the previous rows and shows the error copy
  - a `me` outside the top 10 shows "You · #23 · 31"
- [ ] **Step 2: Run** `npm test` → FAIL. **Step 3:** implement `board.js`. **Step 4:** `npm test` → pass.
- [ ] **Step 5: Wire the UI:**
  - **Markup:**
    - a **Start round** button (primary, above Take a photo);
    - a timer readout plus a draining bar replacing the reps area while running;
    - a `<dialog id="results">` with the score, a name input (`maxlength=16`, `autocomplete=off`, `spellcheck=false`), an inline hint, the privacy line "Posting shows your nickname and score publicly.", and **Post score** / **Play again** / **Take a photo** / **Close** buttons;
    - a "Leaderboard" section below How to train, with `<ol>` plus a "you" line.
  - **Round flow in `app.js`:**
    - Start → `startRound()` (request the ticket) and the 3-2-1 (reuse the photo countdown);
    - `huss()` also calls `round.addHuss()`;
    - at done → a "Time!" stamp, then the results dialog;
    - tab hidden → `round.abandon()` with the note "Round stopped.";
    - the photo button and slider are disabled while counting down or running.
  - **Post:**
    - validate with `checkName` (inline hint), `saveName`, then `postScore`;
    - show "Posted · #4", then refresh the board;
    - `bad_name` → the matching hint; `bad_ticket` / a null ticket → "This round can't be posted. Play another round to get on the board."; `slow_down` → "Too many tries. Wait a minute and post again."
  - **Board:** refresh on load, after a post, and every 60 s while the tab is visible.
- [ ] **Step 6: Browser check** with the fake camera against `wrangler dev`:
  - a full round, then post, then the row appears highlighted;
  - a name `<b>bold</b>` is rejected inline;
  - posting twice shows the rank and no error;
  - no console errors or CSP violations;
  - layout screenshots at 1440 and 390 widths.
- [ ] **Step 7: Run** `npm test` and `npm run api:test` → all pass. **Commit** `Add 30-second rounds, results card and leaderboard`.

### Task 7: Moderation commands

**Files:**
- Create: `scripts/board.mjs`
- Modify: `package.json` (`board:top`, `board:remove`)

**Interfaces:** `node scripts/board.mjs top [--local]` prints the top 20 (rank, name, score, player_id). `node scripts/board.mjs remove "<name>" [--local]` validates the name with the same strict character regex (exits 1 with "Not a valid board name" otherwise), then runs `wrangler d1 execute huss-board --remote|--local --command "DELETE FROM scores WHERE name = '<name>'"` via `execFileSync` (no shell), and prints the rows removed.

- [ ] **Step 1:** Implement.
- [ ] **Step 2: Verify locally:** post "Tester" via `api:test`; `npm run board:top -- --local` lists it; `npm run board:remove -- "Tester" --local` → "Removed 1"; `remove "x'; DROP"` → exit 1.
- [ ] **Step 3: Commit** `Add board moderation commands`.

### Task 8: Ship

- [ ] **Step 1:** `npm run db:migrate:remote`. Generate the secret and pipe it straight in: `openssl rand -hex 32 | npx wrangler secret put TICKET_SECRET` (never echoed).
- [ ] **Step 2: Ask Joshua for the go-ahead**, then `npm run deploy`.
- [ ] **Step 3: Verify live:**
  - `curl` `/api/board` → 200 `{top:[]…}`
  - an evil-Origin POST → 403
  - the CSP header is present
  - the page loads in a browser with no console errors
- [ ] **Step 4:** Update README (the leaderboard, moderation commands, secret setup), commit, and push `main` using the `gh` credential helper.
