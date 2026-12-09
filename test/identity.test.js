import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
let n = 0;
const fresh = () => import(`../public/src/identity.js?${n++}`);

beforeEach(() => {
  delete globalThis.localStorage;
});

test("works when storage throws (Safari private mode)", async () => {
  globalThis.localStorage = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } };
  const id = await fresh();
  const a = id.playerId();
  assert.match(a, UUID);
  assert.equal(id.playerId(), a);
  id.saveName("Kev");
  assert.equal(id.savedName(), "Kev");
});

test("persists the player id, name and country when storage works", async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  const id = await fresh();
  const a = id.playerId();
  assert.equal(store.get("huss.player"), a);
  id.saveName("Kev");
  id.saveCountry("gb");
  assert.equal(store.get("huss.name"), "Kev");
  assert.equal((await fresh()).savedCountry(), "gb");
  assert.equal((await fresh()).playerId(), a);
});

test("ignores a corrupted stored id", async () => {
  const store = new Map([["huss.player", "<script>"]]);
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  const id = await fresh();
  assert.match(id.playerId(), UUID);
});
