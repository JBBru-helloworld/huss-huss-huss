// Round tickets: issued when a round starts, signed with a server secret, bound to the player and the
// server's start time. A score is only accepted with a valid, unexpired, unused ticket.

export const MIN_ROUND_MS = 33000; // 3 s countdown + 30 s round
export const MAX_ROUND_MS = 600000; // 10 minutes to post

const enc = new TextEncoder();

function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(str) {
  const s = str.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "=".repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

const keys = new Map();
function hmacKey(secret) {
  if (!keys.has(secret)) {
    keys.set(secret, crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]));
  }
  return keys.get(secret);
}

async function sign(secret, roundId, playerId, startedAt) {
  const key = await hmacKey(secret);
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(`${roundId}|${playerId}|${startedAt}`));
  return new Uint8Array(mac);
}

/** Constant-time comparison, so response timing can't leak how much of a signature was right. */
function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function newRoundId() {
  return b64url(crypto.getRandomValues(new Uint8Array(16)));
}

export async function signTicket(secret, roundId, playerId, startedAt) {
  return `${roundId}.${startedAt}.${b64url(await sign(secret, roundId, playerId, startedAt))}`;
}

export async function verifyTicket(secret, ticket, playerId, now) {
  if (typeof ticket !== "string" || ticket.length > 200) return { ok: false, reason: "malformed" };
  const parts = ticket.split(".");
  if (parts.length !== 3 || !/^[A-Za-z0-9_-]{22}$/.test(parts[0]) || !/^\d{13}$/.test(parts[1]) || !/^[A-Za-z0-9_-]+$/.test(parts[2])) {
    return { ok: false, reason: "malformed" };
  }
  const [roundId, startStr, sigStr] = parts;
  const startedAt = Number(startStr);
  let given;
  try {
    given = fromB64url(sigStr);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (!sameBytes(given, await sign(secret, roundId, playerId, startedAt))) return { ok: false, reason: "bad_sig" };
  const elapsed = now - startedAt;
  if (elapsed < MIN_ROUND_MS) return { ok: false, reason: "too_early" };
  if (elapsed > MAX_ROUND_MS) return { ok: false, reason: "expired" };
  return { ok: true, roundId, startedAt };
}
