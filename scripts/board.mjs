// Leaderboard moderation.
//   node scripts/board.mjs top [--local]            list the top 20 (with player ids, for checking)
//   node scripts/board.mjs remove "<name>" [--local] delete every entry with exactly that name
// Remote (the live board) is the default; --local targets the wrangler dev database.
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const local = args.includes("--local");
const [cmd, name] = args.filter((a) => a !== "--local");
const where = local ? "--local" : "--remote";

// wrangler d1 execute can't bind parameters, so the name is checked against the board's own
// character rules first: letters, digits, space, _ . - only. No quote can ever reach the SQL.
const SAFE_NAME = /^[A-Za-z0-9 _.-]{1,16}$/;

function d1(sql) {
  const out = execFileSync("node_modules/.bin/wrangler", ["d1", "execute", "huss-board", where, "--json", "--command", sql], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  return JSON.parse(out)[0];
}

if (cmd === "top") {
  const res = d1("SELECT name, country, score, player_id, updated_at FROM scores ORDER BY score DESC, updated_at ASC LIMIT 20");
  res.results.forEach((r, i) =>
    console.log(`${String(i + 1).padStart(2)}  ${r.name.padEnd(16)}  ${(r.country ?? "--").padEnd(2)}  ${String(r.score).padStart(3)}  ${r.player_id}`),
  );
  if (!res.results.length) console.log("No scores yet.");
} else if (cmd === "remove" && name !== undefined) {
  if (!SAFE_NAME.test(name)) {
    console.error("Not a valid board name. Names only use letters, numbers, spaces, _ . -");
    process.exit(1);
  }
  const n = d1(`DELETE FROM scores WHERE name = '${name}' RETURNING player_id`).results.length;
  console.log(`Removed ${n} entr${n === 1 ? "y" : "ies"} named "${name}".`);
} else {
  console.error('Usage: node scripts/board.mjs top [--local] | remove "<name>" [--local]');
  process.exit(1);
}
