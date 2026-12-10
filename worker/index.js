// The leaderboard API. Runs only for /api/* (see run_worker_first in wrangler.jsonc); everything
// else is served from ./public by the assets binding.
import { checkName } from "../public/src/names.js";
import { checkCountry } from "../public/src/countries.js";
import { signTicket, verifyTicket, newRoundId } from "./tickets.js";
import { createRound, useRound, upsertBest, rankOf, top, neighbours, pruneRounds, countRoundsSince } from "./db.js";
import { rateKeySource } from "./ratekey.js";

const MAX_BODY = 1024;
const MAX_SCORE = 250; // the client counts at most one huss per 120 ms: 30 s / 120 ms = 250 (public/src/gate.js)
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BOARD_SIZE = 50;
const BOARD_CACHE_KEY = "https://huss-board.internal/top50";
const BOARD_TTL_S = 15;
// Global safety valve: far above real play, well below the D1 free plan's daily write allowance
// (each round costs ~2 rows written), so no flood can take the board down for the day.
const DEFAULT_ROUND_CAP_PER_HOUR = 1000;
const HOUR_MS = 60 * 60 * 1000;

class HttpError extends Error {
  constructor(status, error, reason) {
    super(error);
    this.status = status;
    this.error = error;
    this.reason = reason;
  }
}

function json(status, body, cache = "no-store") {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": cache,
      "x-content-type-options": "nosniff",
    },
  });
}

/** Rate-limit key: a hash of the client IP (IPv6: its /64), kept in memory for this request only. */
async function clientKey(request) {
  const source = rateKeySource(request.headers.get("cf-connecting-ip"));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function limit(binding, request) {
  if (!binding) return; // not configured (e.g. unit tests)
  const { success } = await binding.limit({ key: await clientKey(request) });
  if (!success) throw new HttpError(429, "slow_down");
}

/**
 * Checks applied to every POST, in order: same origin, content type, size, JSON.
 * Browsers always send Origin on POST and pages can't forge it, so requiring it to equal this site's
 * own origin blocks other websites from posting on a visitor's behalf.
 */
async function readJson(request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) throw new HttpError(403, "forbidden");
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    throw new HttpError(400, "bad_request");
  }
  // Require a declared length so an endless streamed body is refused before anything is read.
  const declared = request.headers.get("content-length");
  if (declared === null) throw new HttpError(411, "length_required");
  if (!/^\d+$/.test(declared) || Number(declared) > MAX_BODY) throw new HttpError(413, "too_large");
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, "too_large");
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, "bad_request");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "bad_request");
  return body;
}

function playerIdOf(value) {
  if (typeof value !== "string" || !UUID_V4.test(value)) throw new HttpError(400, "bad_request");
  return value.toLowerCase();
}

async function handleRound(request, env) {
  const body = await readJson(request);
  await limit(env.ROUND_LIMIT, request);
  const playerId = playerIdOf(body.playerId);
  const now = Date.now();
  const cap = Number(env.ROUND_CAP_PER_HOUR) || DEFAULT_ROUND_CAP_PER_HOUR;
  if ((await countRoundsSince(env.DB, now - HOUR_MS)) >= cap) throw new HttpError(503, "busy");
  const id = newRoundId();
  await pruneRounds(env.DB, now);
  await createRound(env.DB, id, playerId, now);
  return json(200, { ticket: await signTicket(env.TICKET_SECRET, id, playerId, now) });
}

async function handleScore(request, env) {
  const body = await readJson(request);
  await limit(env.SCORE_LIMIT, request);

  // Validate everything before touching the ticket, so a typo never uses up the round.
  const playerId = playerIdOf(body.playerId);
  if (typeof body.score !== "number" || !Number.isInteger(body.score) || body.score < 0 || body.score > MAX_SCORE) {
    throw new HttpError(400, "bad_request");
  }
  const name = checkName(body.name);
  if (!name.ok) throw new HttpError(400, "bad_name", name.reason);
  const country = checkCountry(body.country);
  if (!country.ok) throw new HttpError(400, "bad_country");

  const ticket = await verifyTicket(env.TICKET_SECRET, body.ticket, playerId, Date.now());
  if (!ticket.ok) throw new HttpError(422, "bad_ticket");
  if (!(await useRound(env.DB, ticket.roundId, playerId))) throw new HttpError(409, "already_posted");

  const { best } = await upsertBest(env.DB, playerId, name.name, country.country, body.score, Date.now());
  await caches.default.delete(BOARD_CACHE_KEY).catch(() => {});
  const me = await rankOf(env.DB, playerId);
  return json(200, { best, rank: me.rank });
}

async function handleBoard(request, env) {
  await limit(env.BOARD_LIMIT, request);
  const me = new URL(request.url).searchParams.get("me");

  let board;
  const cached = await caches.default.match(BOARD_CACHE_KEY).catch(() => null);
  if (cached) board = await cached.json();
  else {
    board = await top(env.DB, BOARD_SIZE);
    const res = new Response(JSON.stringify(board), { headers: { "cache-control": `public, max-age=${BOARD_TTL_S}` } });
    await caches.default.put(BOARD_CACHE_KEY, res).catch(() => {});
  }

  let mine = null;
  let near = null;
  if (me && UUID_V4.test(me)) {
    mine = await rankOf(env.DB, me.toLowerCase());
    // below everything in the board: send your neighbours too, for the page's Near you rows
    if (mine && mine.rank > board.length) near = await neighbours(env.DB, me.toLowerCase(), mine);
  }
  return json(200, { top: board, me: mine, near });
}

const ROUTES = {
  "/api/round": { POST: handleRound },
  "/api/score": { POST: handleScore },
  "/api/board": { GET: handleBoard },
};

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const route = ROUTES[pathname];
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (!route) return json(404, { error: "not_found" });
    const handler = route[request.method];
    if (!handler) return json(405, { error: "method_not_allowed" });
    if (!env.TICKET_SECRET) {
      console.error("TICKET_SECRET is not set");
      return json(500, { error: "server_error" });
    }
    try {
      return await handler(request, env);
    } catch (err) {
      if (err instanceof HttpError) return json(err.status, err.reason ? { error: err.error, reason: err.reason } : { error: err.error });
      console.error(err);
      return json(500, { error: "server_error" });
    }
  },
};
