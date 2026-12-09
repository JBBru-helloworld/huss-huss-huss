// The town: blocky buildings whose windows flicker with the party you're missing.

const W = 1600;
const H = 600;
const NS = "http://www.w3.org/2000/svg";

function rng(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const PARTY = ["on-pink", "on-cyan", "on-pink", "on-warm"];

export function drawSkyline(svg, { animate = true } = {}) {
  const rand = rng(1121);
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const el = (name, attrs) => {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  };

  const defs = el("defs", {});
  const grad = el("linearGradient", { id: "haze", x1: 0, y1: 0, x2: 0, y2: 1 });
  grad.append(
    el("stop", { offset: "0", "stop-color": "#FF5DB1", "stop-opacity": "0" }),
    el("stop", { offset: "1", "stop-color": "#FF5DB1", "stop-opacity": "0.16" }),
  );
  defs.append(grad);
  svg.append(defs);
  svg.append(el("rect", { class: "haze", x: 0, y: H * 0.35, width: W, height: H * 0.65 }));

  const windows = [];
  // two rows: a lower, darker back row and the front row
  for (const row of [{ base: 0.55, op: 0.55 }, { base: 0.35, op: 1 }]) {
    const g = el("g", { opacity: row.op });
    let x = -20;
    while (x < W) {
      const bw = 70 + Math.floor(rand() * 110);
      const bh = H * (row.base + rand() * 0.4);
      const top = H - bh;
      g.append(el("rect", { class: "bldg", x, y: top, width: bw, height: bh }));
      // a rooftop block now and then
      if (rand() < 0.35) {
        const rw = 14 + rand() * 26;
        g.append(el("rect", { class: "bldg", x: x + rand() * (bw - rw), y: top - 18, width: rw, height: 18 }));
      }
      const cols = Math.max(2, Math.floor((bw - 16) / 18));
      const rows = Math.floor((bh - 24) / 22);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const win = el("rect", { class: "win", x: x + 10 + c * 18, y: top + 16 + r * 22, width: 9, height: 12 });
          if (rand() < 0.22) win.classList.add(PARTY[Math.floor(rand() * PARTY.length)]);
          g.append(win);
          windows.push(win);
        }
      }
      x += bw + 4 + Math.floor(rand() * 10);
    }
    svg.append(g);
  }

  if (!animate) return;
  setInterval(() => {
    for (let i = 0; i < 6; i++) {
      const win = windows[Math.floor(Math.random() * windows.length)];
      const lit = PARTY.some((c) => win.classList.contains(c));
      win.classList.remove(...PARTY);
      if (!lit) win.classList.add(PARTY[Math.floor(Math.random() * PARTY.length)]);
    }
  }, 700);
}
