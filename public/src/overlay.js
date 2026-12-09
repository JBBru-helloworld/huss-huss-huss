// Canvas overlay: a box around each hand, its points, and a short motion trail.

const SODIUM = "#FFA62B";
const BLOCK = "#0D0C22";
const LAMP = "#FFF3D9";
const TRAIL = 8;
const FLASH_MS = 200;

/** Maps normalized video coords to element pixels, matching CSS object-fit: cover. */
export function coverMap(video, w, h) {
  const vw = video.videoWidth || 16;
  const vh = video.videoHeight || 9;
  const s = Math.max(w / vw, h / vh);
  const ox = (w - vw * s) / 2;
  const oy = (h - vh * s) / 2;
  return (x, y) => ({ x: ox + x * vw * s, y: oy + y * vh * s });
}

export function createOverlay(canvas, video) {
  const ctx = canvas.getContext("2d");
  const trails = new Map();
  const flashes = new Map();
  let w = 0;
  let h = 0;
  let dpr = 1;

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = r.width;
    h = r.height;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  function boxOf(points, map) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of points) {
      const q = map(p.x, p.y);
      if (q.x < x0) x0 = q.x;
      if (q.y < y0) y0 = q.y;
      if (q.x > x1) x1 = q.x;
      if (q.y > y1) y1 = q.y;
    }
    const pad = Math.max(x1 - x0, y1 - y0) * 0.1;
    return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
  }

  return {
    /** Element-pixel box for a hand, used to place the stamp. */
    boxFor(points) {
      return boxOf(points, coverMap(video, w, h));
    },
    flash(side, t) {
      flashes.set(side, t);
    },
    draw(hands, t) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const map = coverMap(video, w, h);
      const seen = new Set();

      for (const hand of hands) {
        seen.add(hand.side);
        const b = boxOf(hand.points, map);
        const flashing = t - (flashes.get(hand.side) ?? -1e9) < FLASH_MS;

        // trail of the tracked point
        const trail = trails.get(hand.side) ?? [];
        trail.push(map(hand.track.x, hand.track.y));
        if (trail.length > TRAIL) trail.shift();
        trails.set(hand.side, trail);
        for (let i = 1; i < trail.length; i++) {
          ctx.strokeStyle = `rgba(255,166,43,${(i / trail.length) * 0.7})`;
          ctx.lineWidth = 2 + (i / trail.length) * 6;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
          ctx.lineTo(trail[i].x, trail[i].y);
          ctx.stroke();
        }

        // points
        ctx.fillStyle = LAMP;
        for (const p of hand.points) {
          const q = map(p.x, p.y);
          ctx.beginPath();
          ctx.arc(q.x, q.y, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }

        // box: dashed until the hand is in chop pose (pinky edge down), solid once it is
        const solid = hand.chop || flashing;
        ctx.lineJoin = "round";
        ctx.setLineDash(solid ? [] : [8, 7]);
        ctx.strokeStyle = BLOCK;
        ctx.lineWidth = (flashing ? 6 : solid ? 3 : 2) + 3;
        ctx.strokeRect(b.x, b.y, b.w, b.h);
        ctx.strokeStyle = solid ? SODIUM : "rgba(255,166,43,0.7)";
        ctx.lineWidth = flashing ? 6 : solid ? 3 : 2;
        ctx.strokeRect(b.x, b.y, b.w, b.h);
        ctx.setLineDash([]);

        // label tab
        const label = hand.chop ? `${hand.side} hand, chop ready` : `${hand.side} hand`;
        ctx.font = '600 13px "Instrument Sans", system-ui, sans-serif';
        const tw = ctx.measureText(label).width + 14;
        const ty = Math.max(0, b.y - 22);
        ctx.fillStyle = SODIUM;
        ctx.fillRect(b.x - (flashing ? 3 : 1), ty, tw, 22);
        ctx.fillStyle = BLOCK;
        ctx.fillText(label, b.x + 6, ty + 15);
      }

      for (const side of trails.keys()) if (!seen.has(side)) trails.delete(side);
    },
    /** Element-pixel box around a normalized point, for a stamp where no hand is visible. */
    pointBox(x, y) {
      const q = coverMap(video, w, h)(x, y);
      const size = Math.min(w, h) * 0.2;
      return { x: q.x - size / 2, y: q.y - size / 2, w: size, h: size };
    },
    /** Debug: arrows for blocks moving down fast enough to count as a chop. */
    drawFlow(blocks, minPerFrame) {
      const map = coverMap(video, w, h);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineWidth = 2;
      for (const b of blocks) {
        if (!b.strength) continue;
        const counts = b.vy >= minPerFrame && b.vy >= 0.5 * Math.abs(b.vx);
        ctx.strokeStyle = counts ? "#4DE3FF" : "rgba(255,243,217,0.25)";
        const a = map(b.x, b.y);
        const z = map(b.x + b.vx * 2, b.y + b.vy * 2);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(z.x, z.y);
        ctx.stroke();
      }
    },
    clear() {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      trails.clear();
    },
  };
}
