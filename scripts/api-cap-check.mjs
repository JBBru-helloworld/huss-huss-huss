// Checks the global hourly cap on rounds against a dev server started with a tiny cap:
//   npx wrangler dev --port 8788 --var ROUND_CAP_PER_HOUR:3   (fresh local DB)
//   node scripts/api-cap-check.mjs http://127.0.0.1:8788
const BASE = process.argv[2] ?? "http://127.0.0.1:8788";
const codes = [];
for (let i = 0; i < 6; i++) {
  const res = await fetch(BASE + "/api/round", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://huss.jbbru.com", "cf-connecting-ip": `192.0.2.${i + 1}` },
    body: JSON.stringify({ playerId: crypto.randomUUID() }),
  });
  codes.push(res.status);
}
const ok = codes.includes(503) && codes[0] === 200;
console.log(`${ok ? "PASS" : "FAIL"}  rounds stop at the hourly cap (503 busy) even from different IPs: ${codes.join(",")}`);
process.exit(ok ? 0 : 1);
