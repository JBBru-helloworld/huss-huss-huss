// Attack + happy-path checks against a running `wrangler dev` (default http://127.0.0.1:8787).
// Each check uses its own fake client IP (CF-Connecting-IP) so rate limits don't interfere;
// Cloudflare overwrites that header in production, so it can't be spoofed there.
// Usage: node scripts/api-attack.mjs [baseUrl] [origin]

const BASE = process.argv[2] ?? "http://127.0.0.1:8787";
// wrangler dev presents requests to the Worker as coming from the route host, so locally the
// site's own origin is http://huss.jbbru.com; in production it's the real https origin.
const ORIGIN = process.argv[3] ?? (BASE.includes("127.0.0.1") || BASE.includes("localhost") ? "http://huss.jbbru.com" : BASE);
let ipN = 1;
const ip = () => `198.51.100.${ipN++}`;
const uuid = () => crypto.randomUUID();
let failures = 0;

function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  ${detail}`}`);
  if (!ok) failures++;
}

async function call(path, { method = "POST", body, headers = {}, client = ip(), raw } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN, "cf-connecting-ip": client, ...headers },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}

const startRound = async (playerId, client) => (await call("/api/round", { body: { playerId }, client })).json?.ticket;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- happy path setup: start the rounds that need a full 34 s wait first, then run the fast checks meanwhile
const alice = uuid();
const aliceIp = ip();
const t1 = await startRound(alice, aliceIp);
const t2 = await startRound(alice, aliceIp);
check("round start returns a ticket", typeof t1 === "string" && t1.split(".").length === 3, String(t1));
const roundsStartedAt = Date.now();

// --- fast checks (no waiting needed: validation runs before the ticket is checked or used)
const fake = "AAAAAAAAAAAAAAAAAAAAAA.1765000000000.AAAA";
const score = (body, opts) => call("/api/score", { body: { ticket: fake, playerId: uuid(), name: "Tester", score: 10, ...body }, ...opts });

for (const s of [999, -1, 12.5, "42", null]) {
  const r = await score({ score: s });
  check(`score ${JSON.stringify(s)} rejected`, r.status === 400, `${r.status} ${r.text}`);
}
for (const n of ["<script>alert(1)</script>", "'; DROP TABLE scores;--", "jbbru", "sh1t", "", "x".repeat(40)]) {
  const r = await score({ name: n });
  check(`name ${JSON.stringify(n.slice(0, 20))} rejected`, r.status === 400 && r.json?.error === "bad_name", `${r.status} ${r.text}`);
}
for (const c of ["../../x", "zz", "<b>", 5]) {
  const r = await score({ country: c });
  check(`country ${JSON.stringify(c)} rejected`, r.status === 400 && r.json?.error === "bad_country", `${r.status} ${r.text}`);
}
{
  const r = await score({ playerId: "not-a-uuid" });
  check("bad playerId rejected", r.status === 400, `${r.status} ${r.text}`);
}
{
  const r = await call("/api/score", { body: { ticket: fake, playerId: uuid(), name: "Tester", score: 10 }, headers: { origin: "https://evil.example" } });
  check("other-site Origin refused", r.status === 403, `${r.status} ${r.text}`);
}
{
  const r = await call("/api/round", { body: { playerId: uuid() }, headers: { origin: "" } });
  check("missing Origin refused", r.status === 403, `${r.status} ${r.text}`);
}
{
  const r = await call("/api/score", { raw: "ticket=x", headers: { "content-type": "text/plain" } });
  check("non-JSON content type refused", r.status === 400, `${r.status} ${r.text}`);
}
{
  const r = await call("/api/score", { body: { ticket: fake, playerId: uuid(), name: "x".repeat(2048), score: 1 } });
  check("oversized body refused", r.status === 400 || r.status === 413, `${r.status} ${r.text}`);
}
{
  // a streamed (chunked) body has no content-length: refused before anything is read
  const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(JSON.stringify({ playerId: uuid() }))); c.close(); } });
  const res = await fetch(BASE + "/api/round", {
    method: "POST", body: stream, duplex: "half",
    headers: { "content-type": "application/json", origin: ORIGIN, "cf-connecting-ip": ip() },
  });
  check("body without a length is refused", res.status === 411, String(res.status));
}
{
  const r = await call("/api/score", { raw: "{not json" });
  check("broken JSON refused", r.status === 400, `${r.status} ${r.text}`);
}
{
  const r = await call("/api/score", { method: "GET", body: undefined });
  check("GET /api/score is 405", r.status === 405, `${r.status}`);
  const r2 = await call("/api/nope", { method: "GET", body: undefined });
  check("unknown API path is 404", r2.status === 404, `${r2.status}`);
}
{
  const bob = uuid(), bobIp = ip();
  const t = await startRound(bob, bobIp);
  const r = await call("/api/score", { body: { ticket: t, playerId: bob, name: "Bob", score: 5 }, client: bobIp });
  check("posting 0 s after the start is refused", r.status === 422 && r.json?.error === "bad_ticket", `${r.status} ${r.text}`);
  const [a, b, c] = t.split(".");
  const tampered = `${a}.${Number(b) - 60000}.${c}`;
  const r2 = await call("/api/score", { body: { ticket: tampered, playerId: bob, name: "Bob", score: 5 }, client: bobIp });
  check("tampered ticket refused", r2.status === 422, `${r2.status} ${r2.text}`);
}
{
  const page = await fetch(BASE + "/");
  check("site page still served", page.status === 200 && (await page.text()).includes("Huss Huss Huss"), String(page.status));
  const h = await call("/api/board", { method: "GET", body: undefined });
  check("board readable", h.status === 200 && Array.isArray(h.json?.top), `${h.status} ${h.text}`);
}

// --- wait out the round, then the happy path
const wait = 34000 - (Date.now() - roundsStartedAt);
if (wait > 0) { console.log(`…waiting ${Math.ceil(wait / 1000)} s for the round to finish`); await sleep(wait); }

{
  const stolen = await call("/api/score", { body: { ticket: t1, playerId: uuid(), name: "Thief", score: 99 } }); // another person
  check("someone else's ticket refused", stolen.status === 422, `${stolen.status} ${stolen.text}`);
  const r = await call("/api/score", { body: { ticket: t1, playerId: alice, name: "Tester", country: "GB", score: 42 }, client: aliceIp });
  check("valid score accepted", r.status === 200 && r.json?.best === 42 && r.json?.rank >= 1, `${r.status} ${r.text}`);
  const again = await call("/api/score", { body: { ticket: t1, playerId: alice, name: "Tester", score: 42 }, client: aliceIp });
  check("same ticket twice → 409", again.status === 409 && again.json?.error === "already_posted", `${again.status} ${again.text}`);
  const lower = await call("/api/score", { body: { ticket: t2, playerId: alice, name: "Tester Two", country: "gb", score: 7 }, client: aliceIp });
  check("lower score keeps best, updates name", lower.status === 200 && lower.json?.best === 42, `${lower.status} ${lower.text}`);
  const board = await call(`/api/board?me=${alice}`, { method: "GET", body: undefined, client: aliceIp });
  const me = board.json?.me;
  const row = board.json?.top?.find((x) => x.rank === me?.rank);
  // (the entry may sit outside the top 10 if earlier runs left equal scores, so the row check is conditional)
  const rowOk = me?.rank > 10 || (row?.country === "gb" && row?.score === 42);
  check("board shows the entry with its flag code", me?.name === "Tester Two" && me?.country === "gb" && rowOk, board.text);
  check("board never exposes player ids", !board.text.includes(alice) && !/player/i.test(board.text), board.text);
  check("board includes your rank", board.json?.me?.score === 42 && board.json?.me?.rank >= 1, JSON.stringify(board.json?.me));
}

// --- rate limiting last (it locks this client out for a minute)
{
  const flood = ip();
  const codes = [];
  for (let i = 0; i < 14; i++) codes.push((await call("/api/round", { body: { playerId: uuid() }, client: flood })).status);
  check("flooding round starts gets 429", codes.includes(429), codes.join(","));
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
