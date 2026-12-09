// Nickname rules shared by the browser (instant hints) and the Worker (the real check).
import { BLOCKED, BLOCKED_WORDS, RESERVED, RESERVED_ANYWHERE } from "./blocklist.js";

const ALLOWED = /^[A-Za-z0-9 _.-]+$/;
const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s" };

export const NAME_HINTS = {
  empty: "Type a nickname to post your score.",
  long: "Keep it to 16 characters or fewer.",
  chars: "Use letters, numbers, spaces, _ . or -",
  blocked: "That name isn't allowed. Try another.",
  reserved: "That name is taken. Try another.",
};

/** Trims and collapses runs of whitespace into single spaces. */
export function cleanName(raw) {
  return String(raw ?? "").replace(/\s+/g, " ").trim();
}

/** Lowercase, undo leetspeak, drop everything that isn't a letter. */
export function normaliseForFilter(s) {
  return String(s)
    .toLowerCase()
    .replace(/[013457@$]/g, (c) => LEET[c])
    .replace(/[^a-z]/g, "");
}

export function checkName(raw) {
  const name = cleanName(raw);
  if (!name) return { ok: false, reason: "empty" };
  if (!ALLOWED.test(name)) return { ok: false, reason: "chars" };
  if (name.length > 16) return { ok: false, reason: "long" };
  const norm = normaliseForFilter(name);
  if (RESERVED.includes(norm) || RESERVED_ANYWHERE.some((w) => norm.includes(w))) return { ok: false, reason: "reserved" };
  if (BLOCKED.some((w) => norm.includes(normaliseForFilter(w)))) return { ok: false, reason: "blocked" };
  const words = name.split(/[ _.-]+/).map(normaliseForFilter);
  if (words.some((w) => BLOCKED_WORDS.includes(w))) return { ok: false, reason: "blocked" };
  return { ok: true, name };
}
