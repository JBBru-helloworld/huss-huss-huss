// Renders the leaderboard. Player names are only ever set with textContent (never innerHTML), and
// flags only come from the country allowlist.
import { flagUrl, countryName } from "./countries.js";

export const BOARD_SHORT = 10;
const NEAR_REACH = 2; // players shown above and below you

/**
 * @param {{list: HTMLOListElement, me: HTMLElement, status: HTMLElement,
 *   more?: HTMLButtonElement, near?: HTMLElement, nearList?: HTMLOListElement}} els
 * @param {{top: {rank:number,name:string,country:string|null,score:number}[],
 *   me: {rank:number,name:string,score:number}|null,
 *   near?: {rank:number,name:string,country:string|null,score:number}[]|null} | null} data
 *   null = the load failed: keep whatever is shown and say so.
 *   near: your neighbours, sent by the server only when you're ranked below everything in top.
 * @param {{expanded?: boolean}} [opts] expanded: show all of top, not just the first 10
 */
export function renderBoard(els, data, { expanded = false } = {}) {
  const doc = els.list.ownerDocument;
  if (!data) {
    els.status.textContent = "Couldn't load the board.";
    els.status.hidden = false;
    return;
  }

  const myRank = data.me?.rank;
  const row = (entry) => {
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
    li.classList.toggle("is-me", myRank !== undefined && myRank === entry.rank);
    return li;
  };

  const shown = expanded ? data.top : data.top.slice(0, BOARD_SHORT);
  els.list.replaceChildren(...shown.map(row));
  els.list.style?.setProperty("--rows", String(Math.max(1, Math.ceil(shown.length / 2))));

  if (els.more) {
    els.more.hidden = data.top.length <= BOARD_SHORT;
    els.more.textContent = expanded ? `Show top ${BOARD_SHORT}` : `Show top ${data.top.length}`;
    els.more.setAttribute("aria-expanded", String(expanded));
  }

  els.status.hidden = data.top.length > 0;
  els.status.textContent = data.top.length ? "" : "No scores yet. Finish a round to be first.";

  // Near you: only when you're ranked below the rows on screen. Rows already shown aren't repeated.
  const outside = !!data.me && !shown.some((e) => e.rank === myRank);
  const pool = data.near ?? data.top;
  const near = outside
    ? pool.filter((e) => Math.abs(e.rank - myRank) <= NEAR_REACH && !shown.some((s) => s.rank === e.rank))
    : [];
  const showNear = !!els.near && near.some((e) => e.rank === myRank);
  if (els.near) {
    els.near.hidden = !showNear;
    els.nearList.replaceChildren(...(showNear ? near.map(row) : []));
  }

  els.me.hidden = !outside || showNear;
  els.me.textContent = outside && !showNear ? `You · #${data.me.rank} · ${data.me.score}` : "";
}
