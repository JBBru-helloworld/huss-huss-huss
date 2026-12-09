import { test } from "node:test";
import assert from "node:assert/strict";
import { renderBoard } from "../public/src/board.js";

// Minimal fake DOM: enough for renderBoard, and it throws if innerHTML is ever used.
function makeDoc() {
  const doc = {
    createElement(tag) {
      const el = {
        tag, children: [], attrs: {}, className: "", hidden: false, _text: "", ownerDocument: doc,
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
  return { list: doc.createElement("ol"), me: doc.createElement("p"), status: doc.createElement("p") };
}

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
