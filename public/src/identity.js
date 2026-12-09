// Who the player is, without accounts: a random ID plus their nickname and flag, kept on this device.
// Storage can be unavailable (Safari private mode throws), so everything falls back to memory.

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const memory = new Map();

function read(key) {
  try {
    const v = globalThis.localStorage?.getItem(key);
    if (v !== null && v !== undefined) return v;
  } catch {}
  return memory.get(key) ?? null;
}

function write(key, value) {
  memory.set(key, value);
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {}
}

export function playerId() {
  let id = read("huss.player");
  if (!id || !UUID_V4.test(id)) {
    id = crypto.randomUUID();
    write("huss.player", id);
  }
  return id;
}

export const savedName = () => read("huss.name") ?? "";
export const saveName = (name) => write("huss.name", name);
export const savedCountry = () => read("huss.country") ?? "";
export const saveCountry = (code) => write("huss.country", code ?? "");
