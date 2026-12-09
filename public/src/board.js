// Renders the leaderboard. Player names are only ever set with textContent (never innerHTML), and
// flags only come from the country allowlist.
import { flagUrl, countryName } from "./countries.js";

/**
 * @param {{list: HTMLOListElement, me: HTMLElement, status: HTMLElement}} els
 * @param {{top: {rank:number,name:string,country:string|null,score:number}[], me: {rank:number,name:string,score:number}|null} | null} data
 *   null = the load failed: keep whatever is shown and say so.
 */
export function renderBoard(els, data) {
  const doc = els.list.ownerDocument;
  if (!data) {
    els.status.textContent = "Couldn't load the board.";
    els.status.hidden = false;
    return;
  }

  const rows = data.top.map((entry) => {
    const li = doc.createElement("li");
    li.className = "board-row";
    const rank = doc.createElement("span");
    rank.className = "board-rank";
    rank.textContent = String(entry.rank);
    li.append(rank);

    const url = flagUrl(entry.country);
    if (url) {
      const img = doc.createElement("img");
      img.className = "flag";
      img.setAttribute("src", url);
      img.setAttribute("alt", countryName(entry.country));
      img.setAttribute("width", "24");
      img.setAttribute("height", "18");
      img.setAttribute("loading", "lazy");
      li.append(img);
    }

    const name = doc.createElement("span");
    name.className = "board-name";
    name.textContent = entry.name;
    const score = doc.createElement("span");
    score.className = "board-score";
    score.textContent = String(entry.score);
    li.append(name, score);
    li.classList.toggle("is-me", !!data.me && data.me.rank === entry.rank);
    return li;
  });
  els.list.replaceChildren(...rows);

  els.status.hidden = data.top.length > 0;
  els.status.textContent = data.top.length ? "" : "No scores yet. Finish a round to be first.";

  const outside = data.me && !data.top.some((e) => e.rank === data.me.rank);
  els.me.hidden = !outside;
  els.me.textContent = outside ? `You · #${data.me.rank} · ${data.me.score}` : "";
}
