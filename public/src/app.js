import { createSlashDetector, trackPoint, edgeScore } from "./slash.js";
import { createAudio } from "./audio.js";
import { createOverlay } from "./overlay.js";
import { createScore } from "./score.js";
import { drawSkyline } from "./skyline.js";
import { shareShot } from "./share.js";

const $ = (id) => document.getElementById(id);
const els = {
  window: $("window"),
  video: $("video"),
  overlay: $("overlay"),
  stamps: $("stamps"),
  start: $("start"),
  roomLine: $("room-line"),
  roomNote: $("room-note"),
  hint: $("hint"),
  debug: $("debug"),
  reps: $("reps"),
  best: $("best"),
  sensitivity: $("sensitivity"),
  share: $("share"),
  status: $("status"),
};

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
drawSkyline($("skyline"), { animate: !reducedMotion });

const audio = createAudio([1, 2, 3, 4, 5, 6].map((n) => `/sounds/huss-${n}.mp3`));
const detector = createSlashDetector();
const overlay = createOverlay(els.overlay, els.video);
const score = createScore();

// ---------- score UI ----------

els.best.textContent = score.best;
score.on("rep", (n) => {
  els.reps.textContent = n;
  replay(els.reps, "tick");
});
score.on("best", ({ best, wasFirstBeat }) => {
  els.best.textContent = best;
  if (wasFirstBeat) {
    replay(els.reps, "best");
    announce(`New best: ${best}`);
  }
});

function replay(el, cls) {
  el.classList.remove("tick", "best");
  void el.offsetWidth;
  el.classList.add(cls);
}

function announce(msg) {
  els.status.textContent = msg;
}

// ---------- sensitivity ----------

const savedSens = Number(localStorage.getItem("huss.sensitivity"));
if (savedSens >= 0.5 && savedSens <= 1.5) els.sensitivity.value = savedSens;
detector.setSensitivity(Number(els.sensitivity.value));
els.sensitivity.addEventListener("input", () => {
  const k = Number(els.sensitivity.value);
  detector.setSensitivity(k);
  try { localStorage.setItem("huss.sensitivity", String(k)); } catch {}
});

// ---------- start flow ----------

let tracker = null;
let running = false;

function setRoom(state, line, note, button) {
  els.window.dataset.state = state;
  els.roomLine.textContent = line;
  els.roomNote.textContent = note;
  if (button === null) els.start.hidden = true;
  else {
    els.start.hidden = false;
    els.start.textContent = button;
  }
}

async function start() {
  if (els.window.dataset.state === "loading") return;
  audio.unlock(); // synchronously inside the click, or browsers keep audio muted
  setRoom("loading", "Warming up…", "Loading the hand tracker. This takes a few seconds the first time.", "Start training");
  els.start.disabled = true;
  announce("Warming up");

  try {
    const camera = navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then((stream) => {
        els.video.srcObject = stream;
        return els.video.play();
      });
    const model = tracker
      ? Promise.resolve(tracker)
      : import("./tracker.js").then((m) => m.createTracker());
    const [, t] = await Promise.all([camera, model, audio.load()]);
    tracker = t;
  } catch (err) {
    els.start.disabled = false;
    showError(err);
    return;
  }

  els.start.disabled = false;
  setRoom("live", "", "", null);
  els.share.disabled = false;
  announce("Training. Slash down to huss.");
  running = true;
  requestAnimationFrame(loop);
}

function showError(err) {
  const name = err?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    setRoom("error", "Camera access is off.", "Allow the camera in your browser's address bar, then press Try again.", "Try again");
  } else if (name === "NotFoundError" || name === "OverconstrainedError") {
    setRoom("error", "No camera found.", "Plug in or enable a camera, then press Try again.", "Try again");
  } else if (name === "NotReadableError") {
    setRoom("error", "Your camera is busy.", "Close other apps using the camera, then press Try again.", "Try again");
  } else {
    console.error(err);
    setRoom("error", "The hand tracker didn't load.", "Check your connection and press Try again. A recent Chrome, Edge or Safari works best.", "Try again");
  }
  announce(els.roomLine.textContent);
}

els.start.addEventListener("click", start);

// ---------- main loop ----------

let lastVideoTime = -1;
let lastSeenHands = performance.now();
let debugOn = false;

function loop() {
  if (!running) return;
  const t = performance.now();
  if (els.video.readyState >= 2 && els.video.currentTime !== lastVideoTime) {
    lastVideoTime = els.video.currentTime;
    const d0 = performance.now();
    const raw = tracker.detect(els.video, t);
    const detectMs = performance.now() - d0;
    const hands = raw.map((h) => {
      // undo the frame's aspect squash so the knuckle direction is measured in true proportions
      const aspect = els.video.videoWidth / els.video.videoHeight || 16 / 9;
      const edge = edgeScore(h.points.map((p) => ({ x: p.x * aspect, y: p.y, z: p.z * aspect })));
      return { ...h, track: trackPoint(h.points), edge, chop: edge >= detector.minEdge };
    });

    const fired = detector.update(hands.map((h) => ({ side: h.side, edge: h.edge, ...h.track })), t);
    for (const f of fired) {
      const hand = hands.find((h) => h.side === f.side);
      huss(hand, t);
    }
    overlay.draw(hands, t);
    record(t, detectMs, hands, fired);

    if (hands.length) lastSeenHands = t;
    els.hint.hidden = t - lastSeenHands < 1500;

    if (debugOn) renderDebug();
  }
  requestAnimationFrame(loop);
}

function huss(hand, t) {
  audio.playNext();
  score.add();
  overlay.flash(hand.side, t);
  stamp(overlay.boxFor(hand.points));
  if (!reducedMotion) {
    els.window.classList.remove("shake");
    void els.window.offsetWidth;
    els.window.classList.add("shake");
  }
}

function stamp(box) {
  const rect = els.window.getBoundingClientRect();
  const s = document.createElement("span");
  s.className = "stamp";
  s.textContent = "HUSS!";
  const cx = Math.min(Math.max(box.x + box.w / 2, rect.width * 0.25), rect.width * 0.75);
  const cy = Math.min(Math.max(box.y - box.h * 0.2, rect.height * 0.22), rect.height * 0.7);
  s.style.left = `${cx}px`;
  s.style.top = `${cy}px`;
  s.style.setProperty("--r", `${(Math.random() * 12 - 6).toFixed(1)}deg`);
  s.addEventListener("animationend", () => s.remove());
  els.stamps.append(s);
  while (els.stamps.children.length > 4) els.stamps.firstChild.remove();
}

// ---------- diagnostics: last 10 s of frames, saved with L while debug is on ----------

const frames = [];
function record(t, detectMs, hands, fired) {
  frames.push({
    t: Math.round(t),
    ms: Math.round(detectMs * 10) / 10,
    hands: hands.map((h) => ({ s: h.side[0], x: +h.track.x.toFixed(3), y: +h.track.y.toFixed(3), e: +h.edge.toFixed(2) })),
    fired: fired.map((f) => f.side[0]),
  });
  while (frames.length && t - frames[0].t > 10000) frames.shift();
}

function saveLog() {
  const blob = new Blob(
    [JSON.stringify({ sensitivity: detector.getSensitivity(), video: [els.video.videoWidth, els.video.videoHeight], frames })],
    { type: "application/json" },
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "huss-log.json";
  a.click();
  announce("Saved huss-log.json");
}

// ---------- debug (press D) ----------

function renderDebug() {
  const d = detector.debug();
  const recent = frames.slice(-30);
  const fps = recent.length > 1 ? ((recent.length - 1) * 1000) / (recent.at(-1).t - recent[0].t) : 0;
  const avgMs = recent.reduce((a, f) => a + f.ms, 0) / (recent.length || 1);
  const lines = [`${fps.toFixed(0)} fps  detect ${avgMs.toFixed(1)} ms  sensitivity ${detector.getSensitivity().toFixed(2)}  (L saves a log)`];
  for (const [side, m] of Object.entries(d)) {
    if (!m) continue;
    lines.push(
      `${side.padEnd(5)} chop ${m.pose.toFixed(2)}/${m.minEdge.toFixed(2)} (share ${m.edge.toFixed(2)}/${m.minChopShare.toFixed(2)})  drop ${m.drop.toFixed(2)}/${m.minDrop.toFixed(2)}  speed ${m.speed.toFixed(2)}/${m.minSpeed.toFixed(2)}  ${m.armed ? "armed" : "cooling"}`,
    );
  }
  els.debug.textContent = lines.join("\n");
}

addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.target.matches("input, textarea")) return;
  const k = e.key.toLowerCase();
  if (k === "d") {
    debugOn = !debugOn;
    els.debug.hidden = !debugOn;
  } else if (k === "l" && debugOn) saveLog();
});

// ---------- share ----------

els.share.addEventListener("click", async () => {
  if (!els.video.videoWidth) return;
  const result = await shareShot({ video: els.video, overlay: els.overlay, reps: score.reps });
  if (result === "downloaded") announce("Saved huss.png to your downloads.");
});

// pause tracking while the tab is hidden
document.addEventListener("visibilitychange", () => {
  if (!tracker || els.window.dataset.state !== "live") return;
  if (document.hidden) {
    running = false;
    detector.reset();
  } else if (!running) {
    running = true;
    requestAnimationFrame(loop);
  }
});
