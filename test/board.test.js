import { test } from "node:test";
import assert from "node:assert/strict";
import { renderBoard } from "../public/src/board.js";

// Minimal fake DOM: enough for renderBoard, and it throws if innerHTML is ever used.
function makeDoc() {
  const doc = {
    createElement(tag) {
      const el = {
        tag, children: [], attrs: {}, className: "", hidden: false, _text: "", ownerDocument: doc,
        style: { props: {}, setProperty(k, v) { this.props[k] = String(v); } },
        classList: { set: new Set(), add(c) { this.set.add(c); }, toggle(c, on) { on ? this.set.add(c) : this.set.delete(c); }, contains(c) { return this.set.has(c); } },
        append(...k) { this.children.push(...k); },
        replaceChildren(...k) { this.children = k; },
        setAttribute(k, v) { this.attrs[k] = String(v); },
        get textContent() { return this._text + this.children.map((c) => c.textContent ?? "").join(""); },
        set textContent(v) { this._text = String(v); this.children = []; },
        set innerHTML(_) { throw new Error("innerHTML must not be used"); },
      };
      return el;
    },
  };
  return doc;
}

function setup() {
  const doc = makeDoc();
  return {
    list: doc.createElement("ol"),
    me: doc.createElement("p"),
    status: doc.createElement("p"),
    more: doc.createElement("button"),
    near: doc.createElement("div"),
    nearList: doc.createElement("ol"),
  };
}

const rows = (from, to) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ rank: from + i, name: `P${from + i}`, country: null, score: 200 - from - i }));
const ranksOf = (ol) => ol.children.map((li) => Number(li.children[0].textContent));

test("names are shown as literal text, never as markup", () => {
  const { list, me, status } = setup();
  renderBoard({ list, me, status }, { top: [{ rank: 1, name: "<b>x</b>", country: null, score: 9 }], me: null });
  assert.equal(list.children.length, 1);
  assert.ok(list.textContent.includes("<b>x</b>"));
});

test("an empty board invites the first score", () => {
  const { list, me, status } = setup();
  renderBoard({ list, me, status }, { top: [], me: null });
  assert.equal(status.textContent, "No scores yet. Finish a round to be first.");
  assert.equal(status.hidden, false);
});

test("a failed load keeps the previous rows and says so", () => {
  const { list, me, status } = setup();
  renderBoard({ list, me, status }, { top: [{ rank: 1, name: "Kev", country: "gb", score: 40 }], me: null });
  renderBoard({ list, me, status }, null);
  assert.equal(list.children.length, 1);
  assert.equal(status.textContent, "Couldn't load the board.");
});

test("your own row is highlighted", () => {
  const { list, me, status } = setup();
  renderBoard({ list, me, status }, { top: [{ rank: 1, name: "A", country: null, score: 50 }, { rank: 2, name: "Kev", country: null, score: 40 }], me: { rank: 2, name: "Kev", score: 40 } });
  assert.ok(list.children[1].classList.contains("is-me"));
  assert.ok(!list.children[0].classList.contains("is-me"));
  assert.equal(me.hidden, true);
});

test("outside the top 10 you see your own rank line", () => {
  const { list, me, status } = setup();
  renderBoard({ list, me, status }, { top: [{ rank: 1, name: "A", country: null, score: 50 }], me: { rank: 23, name: "Kev", score: 31 } });
  assert.equal(me.hidden, false);
  assert.equal(me.textContent, "You · #23 · 31");
});

test("flags only for allowlisted codes, with the country name as alt text", () => {
  const { list, me, status } = setup();
  renderBoard({ list, me, status }, { top: [{ rank: 1, name: "A", country: "jp", score: 5 }, { rank: 2, name: "B", country: "../x", score: 4 }], me: null });
  const imgOf = (li) => li.children.find((c) => c.tag === "img");
  assert.equal(imgOf(list.children[0]).attrs.src, "/flags/jp.svg");
  assert.ok(imgOf(list.children[0]).attrs.alt.length > 0);
  assert.equal(imgOf(list.children[1]), undefined);
});

test("shows the top 10 until expanded, then everything the board sent", () => {
  const els = setup();
  const data = { top: rows(1, 30), me: null };
  renderBoard(els, data);
  assert.deepEqual(ranksOf(els.list), rows(1, 10).map((r) => r.rank));
  assert.equal(els.more.hidden, false);
  assert.equal(els.more.textContent, "Show top 30");
  assert.equal(els.more.attrs["aria-expanded"], "false");
  assert.equal(els.list.style.props["--rows"], "5");

  renderBoard(els, data, { expanded: true });
  assert.equal(els.list.children.length, 30);
  assert.equal(els.more.textContent, "Show top 10");
  assert.equal(els.more.attrs["aria-expanded"], "true");
  assert.equal(els.list.style.props["--rows"], "15");
});

test("no Show more button when 10 or fewer players", () => {
  const els = setup();
  renderBoard(els, { top: rows(1, 10), me: null });
  assert.equal(els.more.hidden, true);
});

test("ranked just outside the top 10: near you shows you and the next players, without repeating the list", () => {
  const els = setup();
  renderBoard(els, { top: rows(1, 30), me: { rank: 11, name: "P11", score: 189 } });
  assert.equal(els.near.hidden, false);
  assert.deepEqual(ranksOf(els.nearList), [11, 12, 13]);
  assert.ok(els.nearList.children[0].classList.contains("is-me"));
  assert.equal(els.me.hidden, true);
});

test("further down: two above, you, two below", () => {
  const els = setup();
  renderBoard(els, { top: rows(1, 30), me: { rank: 20, name: "P20", score: 180 } });
  assert.deepEqual(ranksOf(els.nearList), [18, 19, 20, 21, 22]);
});

test("near you hides once the expanded list includes you", () => {
  const els = setup();
  const data = { top: rows(1, 30), me: { rank: 20, name: "P20", score: 180 } };
  renderBoard(els, data, { expanded: true });
  assert.equal(els.near.hidden, true);
  assert.ok(els.list.children[19].classList.contains("is-me"));
});

test("near you hides when you're in the top 10", () => {
  const els = setup();
  renderBoard(els, { top: rows(1, 30), me: { rank: 4, name: "P4", score: 196 } });
  assert.equal(els.near.hidden, true);
  assert.equal(els.me.hidden, true);
});

test("beyond the top 50, near you uses the neighbours the server sent", () => {
  const els = setup();
  renderBoard(els, { top: rows(1, 50), me: { rank: 80, name: "P80", score: 120 }, near: rows(78, 82) });
  assert.deepEqual(ranksOf(els.nearList), [78, 79, 80, 81, 82]);
  renderBoard(els, { top: rows(1, 50), me: { rank: 80, name: "P80", score: 120 }, near: rows(78, 82) }, { expanded: true });
  assert.deepEqual(ranksOf(els.nearList), [78, 79, 80, 81, 82]);
});

test("last place: only the players above you", () => {
  const els = setup();
  renderBoard(els, { top: rows(1, 14), me: { rank: 14, name: "P14", score: 186 } });
  assert.deepEqual(ranksOf(els.nearList), [12, 13, 14]);
});

test("if your neighbours are missing, fall back to the rank line", () => {
  const els = setup();
  renderBoard(els, { top: rows(1, 50), me: { rank: 80, name: "Kev", score: 31 } });
  assert.equal(els.near.hidden, true);
  assert.equal(els.me.hidden, false);
  assert.equal(els.me.textContent, "You · #80 · 31");
});
