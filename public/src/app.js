import { createSlashDetector, trackPoint, edgeScore } from "./slash.js";
import { createAudio } from "./audio.js";
import { createOverlay } from "./overlay.js";
import { createScore } from "./score.js";
import { drawSkyline } from "./skyline.js";
import { composeShot, canShareFiles, sharePhoto, savePhoto } from "./share.js";
import { blockFlow, createMotionChop } from "./motion.js";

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
  countdown: $("countdown"),
  flash: $("flash"),
  photo: $("photo"),
  photoImg: $("photo-img"),
  photoSave: $("photo-save"),
  photoShare: $("photo-share"),
  photoRetake: $("photo-retake"),
  photoClose: $("photo-close"),
};

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
drawSkyline($("skyline"), { animate: !reducedMotion });

const audio = createAudio([1, 2, 3, 4, 5, 6].map((n) => `/sounds/huss-${n}.mp3`));
const detector = createSlashDetector();
const motion = createMotionChop();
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
motion.setSensitivity(Number(els.sensitivity.value));
els.sensitivity.addEventListener("input", () => {
  const k = Number(els.sensitivity.value);
  detector.setSensitivity(k);
  motion.setSensitivity(k);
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

// ---------- motion sensing: a small mirrored grayscale copy of each frame ----------

const FW = 128;
const FH = 72;
const small = document.createElement("canvas");
small.width = FW;
small.height = FH;
const smallCtx = small.getContext("2d", { willReadFrequently: true });
let prevGray = null;
let prevFrameT = 0;
let recentHands = []; // where hands were seen lately: the chopping hand is often invisible mid-chop
let lastHussT = -Infinity;
const MIN_HUSS_GAP_MS = 200; // the tracker and motion sensing often both catch the same chop

function grabGray() {
  smallCtx.setTransform(-1, 0, 0, 1, FW, 0); // mirror, to match what the user sees
  smallCtx.drawImage(els.video, 0, 0, FW, FH);
  const d = smallCtx.getImageData(0, 0, FW, FH).data;
  const g = new Uint8Array(FW * FH);
  for (let p = 0; p < g.length; p++) g[p] = (d[p * 4] * 77 + d[p * 4 + 1] * 150 + d[p * 4 + 2] * 29) >> 8;
  return g;
}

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

    recentHands = recentHands.filter((h) => t - h.t <= 700).concat(hands.map((h) => ({ ...h.track, t })));
    const gray = grabGray();
    let flow = null;
    let motionFired = false;
    const dt = t - prevFrameT;
    if (prevGray) {
      flow = blockFlow(prevGray, gray, FW, FH);
      motionFired = motion.update(flow, dt, t, recentHands);
    }
    prevGray = gray;
    prevFrameT = t;

    if (fired.length) {
      const hand = hands.find((h) => h.side === fired[0].side);
      huss(t, hand, null);
    } else if (motionFired) {
      const m = motion.debug();
      // flash whichever visible hand is nearest the burst, if any
      let near = null;
      for (const h of hands) if (!near || Math.abs(h.track.x - m.cx) < Math.abs(near.track.x - m.cx)) near = h;
      huss(t, near, { x: m.cx, y: m.cy });
    }

    overlay.draw(hands, t);
    if (debugOn && flow) overlay.drawFlow(flow, motion.minPerFrame(dt));
    record(t, detectMs, hands, fired, motionFired);

    if (hands.length) lastSeenHands = t;
    els.hint.hidden = t - lastSeenHands < 1500;

    if (debugOn) renderDebug();
  }
  requestAnimationFrame(loop);
}

let lastHussAt = null; // where the last huss happened, so a photo can bake the stamp in

function huss(t, hand, at) {
  if (t - lastHussT < MIN_HUSS_GAP_MS) return;
  lastHussT = t;
  lastHussAt = { t, x: hand ? hand.track.x : at.x, y: hand ? hand.track.y : at.y };
  audio.playNext();
  score.add();
  if (hand) overlay.flash(hand.side, t);
  stamp(hand ? overlay.boxFor(hand.points) : overlay.pointBox(at.x, at.y));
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
function record(t, detectMs, hands, fired, motionFired) {
  frames.push({
    t: Math.round(t),
    ms: Math.round(detectMs * 10) / 10,
    hands: hands.map((h) => ({ s: h.side[0], x: +h.track.x.toFixed(3), y: +h.track.y.toFixed(3), e: +h.edge.toFixed(2) })),
    fired: fired.map((f) => f.side[0]),
    motion: motionFired ? motion.debug() : undefined,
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
  const mo = motion.debug();
  const lines = [`${fps.toFixed(0)} fps  detect ${avgMs.toFixed(1)} ms  sensitivity ${detector.getSensitivity().toFixed(2)}  (L saves a log)`];
  for (const [side, m] of Object.entries(d)) {
    if (!m) continue;
    lines.push(
      `${side.padEnd(5)} chop ${m.pose.toFixed(2)}/${m.minEdge.toFixed(2)} (share ${m.edge.toFixed(2)}/${m.minChopShare.toFixed(2)})  drop ${m.drop.toFixed(2)}/${m.minDrop.toFixed(2)}  speed ${m.speed.toFixed(2)}/${m.minSpeed.toFixed(2)}  ${m.armed ? "armed" : "cooling"}`,
    );
  }
  if (mo) lines.push(`motion ${mo.blocks}/${mo.minBlocks} blocks down${mo.cx !== undefined ? `  near a raised hand: ${mo.fromHand ? "yes" : "no"}` : ""}`);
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

// ---------- photo: 3-2-1, flash, preview ----------

let photo = null;
let counting = false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function takePhoto() {
  if (counting || !els.video.videoWidth) return;
  counting = true;
  els.share.disabled = true;
  if (els.photo.open) els.photo.close();
  for (const n of [3, 2, 1]) {
    els.countdown.hidden = false;
    els.countdown.textContent = n;
    replayClass(els.countdown, "tick");
    audio.tick(n === 1 ? 1175 : 880);
    announce(String(n));
    await wait(1000);
  }
  els.countdown.hidden = true;
  replayClass(els.flash, "go");
  audio.tick(1760, 40);

  const now = performance.now();
  const stamp = lastHussAt && now - lastHussAt.t < 600 ? lastHussAt : null;
  if (photo) URL.revokeObjectURL(photo.url);
  photo = await composeShot({ video: els.video, overlay: els.overlay, reps: score.reps, stamp });
  els.photoImg.src = photo.url;
  els.photoShare.hidden = !canShareFiles();
  els.photo.showModal();
  els.photoSave.focus();
  counting = false;
  els.share.disabled = false;
}

function replayClass(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

els.share.addEventListener("click", takePhoto);
els.photoRetake.addEventListener("click", takePhoto);
els.photoClose.addEventListener("click", () => els.photo.close());
els.photo.addEventListener("click", (e) => {
  if (e.target === els.photo) els.photo.close(); // click on the backdrop
});
els.photoSave.addEventListener("click", () => {
  savePhoto(photo);
  announce("Photo saved to your downloads.");
  els.photoSave.textContent = "Saved";
  setTimeout(() => (els.photoSave.textContent = "Save photo"), 1600);
});
els.photoShare.addEventListener("click", () => sharePhoto(photo));

// pause tracking while the tab is hidden
document.addEventListener("visibilitychange", () => {
  if (!tracker || els.window.dataset.state !== "live") return;
  if (document.hidden) {
    running = false;
    detector.reset();
    motion.reset();
    prevGray = null;
  } else if (!running) {
    running = true;
    requestAnimationFrame(loop);
  }
});
