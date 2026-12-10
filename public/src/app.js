import { createSlashDetector, trackPoint, edgeScore } from "./slash.js";
import { createAudio } from "./audio.js";
import { createOverlay } from "./overlay.js";
import { createScore } from "./score.js";
import { drawSkyline } from "./skyline.js";
import { composeShot, canShareFiles, sharePhoto, savePhoto, hussLabel } from "./share.js";
import { blockFlow, createMotionChop, sameFrame } from "./motion.js";
import { createHussGate } from "./gate.js";
import { createRound } from "./round.js";
import { startRound, postScore, getBoard } from "./api.js";
import { playerId, savedName, saveName, savedCountry, saveCountry } from "./identity.js";
import { renderBoard } from "./board.js";
import { isOutsideClick } from "./dialogs.js";
import { checkName, NAME_HINTS } from "./names.js";
import { COUNTRIES, checkCountry, countryName, flagUrl } from "./countries.js";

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
  startRound: $("start-round"),
  postLast: $("post-last"),
  repsLabel: $("reps-label"),
  repsBest: $("reps-best"),
  roundTimer: $("round-timer"),
  roundLeft: $("round-left"),
  roundBar: $("round-bar"),
  results: $("results"),
  resultsTitle: $("results-title"),
  resultsScore: $("results-score"),
  resultsUnit: $("results-unit"),
  resultsNote: $("results-note"),
  resultsForm: $("results-form"),
  resultsName: $("results-name"),
  resultsCountry: $("results-country"),
  resultsHint: $("results-hint"),
  resultsPost: $("results-post"),
  resultsAgain: $("results-again"),
  resultsPhoto: $("results-photo"),
  resultsClose: $("results-close"),
  boardList: $("board-list"),
  boardStatus: $("board-status"),
  boardMe: $("board-me"),
  boardMore: $("board-more"),
  boardNear: $("board-near"),
  boardNearList: $("board-near-list"),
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
  els.startRound.disabled = false;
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
const gate = createHussGate(); // the tracker and motion sensing often both catch the same chop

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
    const gray = grabGray();
    if (sameFrame(gray, prevGray)) {
      // the camera repeated its last picture: nothing moved, and feeding it in would re-arm a chop mid-swing
      requestAnimationFrame(loop);
      return;
    }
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
    let flow = null;
    let motionFired = false;
    const dt = t - prevFrameT;
    if (prevGray) {
      flow = blockFlow(prevGray, gray, FW, FH);
      motionFired = motion.update(flow, dt, t, recentHands);
    }
    prevGray = gray;
    prevFrameT = t;

    gate.frame(t);
    if (fired.length) {
      const hand = hands.find((h) => h.side === fired[0].side);
      if (gate.accept(t, "tracker", fired[0].x, fired[0].onset)) huss(t, hand, null);
    } else if (motionFired) {
      const m = motion.debug();
      // flash whichever visible hand is nearest the burst, if any
      let near = null;
      for (const h of hands) if (!near || Math.abs(h.track.x - m.cx) < Math.abs(near.track.x - m.cx)) near = h;
      if (gate.accept(t, "motion", m.cx, m.onset)) huss(t, near, { x: m.cx, y: m.cy });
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

function huss(t, hand, at) {
  audio.playNext();
  if (round.state === "countdown" || round.state === "running") {
    if (round.addHuss()) {
      els.reps.textContent = round.score;
      replay(els.reps, "tick");
    }
  } else score.add();
  if (hand) overlay.flash(hand.side, t);
  stamp(hand ? overlay.boxFor(hand.points) : overlay.pointBox(at.x, at.y));
  if (!reducedMotion) {
    els.window.classList.remove("shake");
    void els.window.offsetWidth;
    els.window.classList.add("shake");
  }
}

function stamp(box, text = "HUSS!") {
  const rect = els.window.getBoundingClientRect();
  const s = document.createElement("span");
  s.className = "stamp";
  s.textContent = text;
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
let photoOfRound = false; // a photo taken from the results card captions the round's score, not free-play reps
let counting = false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function takePhoto() {
  if (counting || round.state === "countdown" || round.state === "running" || !els.video.videoWidth) return;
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

  // bake in exactly the HUSS! stamps the user can see right now, where they see them
  const win = els.overlay.getBoundingClientRect();
  const stamps = [...els.stamps.children].map((el) => {
    const b = el.getBoundingClientRect();
    return {
      fx: (b.left + b.width / 2 - win.left) / win.width,
      fy: (b.top + b.height / 2 - win.top) / win.height,
      text: el.textContent,
      rot: parseFloat(el.style.getPropertyValue("--r")) || 0,
      size: parseFloat(getComputedStyle(el).fontSize) / win.width, // same size relative to the window
    };
  });
  if (photo) URL.revokeObjectURL(photo.url);
  photo = await composeShot({ video: els.video, overlay: els.overlay, reps: photoOfRound ? round.score : score.reps, stamps });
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

els.share.addEventListener("click", () => {
  photoOfRound = false;
  takePhoto();
});
els.photoRetake.addEventListener("click", takePhoto);
els.photoClose.addEventListener("click", () => els.photo.close());
els.photo.addEventListener("click", (e) => {
  if (e.target === els.photo && isOutsideClick(els.photo.getBoundingClientRect(), e)) els.photo.close(); // the backdrop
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
    if (round.state === "countdown" || round.state === "running") abandonRound();
    detector.reset();
    motion.reset();
    gate.reset();
    prevGray = null;
  } else if (!running) {
    running = true;
    requestAnimationFrame(loop);
  }
});

// ---------- rounds: 3-2-1, 30 seconds, results, leaderboard ----------

const round = createRound({ now: () => performance.now() });
let ticketPromise = null;
let lastCountdown = 0;
let roundTimerId = 0;

function setRoundControls(busy) {
  els.startRound.disabled = busy;
  els.share.disabled = busy;
  els.sensitivity.disabled = busy;
}

function beginRound() {
  if (els.window.dataset.state !== "live" || counting || round.state === "countdown" || round.state === "running") return;
  els.postLast.hidden = true;
  if (els.results.open) els.results.close();
  if (els.photo.open) els.photo.close();
  ticketPromise = startRound(playerId()); // ask for the ticket now: the server times the round from here
  round.start();
  lastCountdown = 0;
  setRoundControls(true);
  els.reps.textContent = "0";
  els.repsLabel.textContent = "This round";
  els.repsBest.hidden = true;
  els.roundTimer.hidden = false;
  els.roundLeft.textContent = "Get ready";
  els.roundBar.style.transform = "scaleX(1)";
  cancelAnimationFrame(roundTimerId);
  roundTimerId = requestAnimationFrame(roundFrame);
}

function roundFrame() {
  const st = round.tick();
  if (st.state === "countdown") {
    if (st.countdown !== lastCountdown) {
      lastCountdown = st.countdown;
      els.countdown.hidden = false;
      els.countdown.textContent = st.countdown;
      replayClass(els.countdown, "tick");
      audio.tick(880);
      announce(String(st.countdown));
    }
  } else if (st.state === "running") {
    if (lastCountdown !== -1) {
      lastCountdown = -1;
      els.countdown.textContent = "Go!";
      replayClass(els.countdown, "tick");
      audio.tick(1175);
      setTimeout(() => (els.countdown.hidden = true), 700);
      announce("Go");
    }
    els.roundLeft.textContent = `${st.secondsLeft} s left`;
    els.roundLeft.classList.toggle("is-low", st.secondsLeft <= 5);
    els.roundBar.style.transform = `scaleX(${Math.max(0, 1 - st.progress)})`;
  } else if (st.state === "done") {
    endRound();
    return;
  } else return; // abandoned
  roundTimerId = requestAnimationFrame(roundFrame);
}

function endRound() {
  audio.tick(1760, 120);
  const r = els.window.getBoundingClientRect();
  stamp({ x: r.width / 2 - 1, y: r.height * 0.45, w: 2, h: 2 }, "TIME!");
  resetRoundPanel();
  setTimeout(() => openResults(round.score), 800);
}

function abandonRound() {
  round.abandon();
  cancelAnimationFrame(roundTimerId);
  els.countdown.hidden = true;
  resetRoundPanel();
  announce("Round stopped.");
}

function resetRoundPanel() {
  setRoundControls(false);
  els.repsLabel.textContent = "Reps";
  els.repsBest.hidden = false;
  els.roundTimer.hidden = true;
  els.reps.textContent = score.reps;
}

// country picker: options built with textContent, sorted by name in the player's language
(function fillCountries() {
  const none = document.createElement("option");
  none.value = "";
  none.textContent = "No flag";
  const opts = COUNTRIES.map((c) => ({ c, name: countryName(c) })).sort((a, b) => a.name.localeCompare(b.name));
  // append (not replace): a supporting browser keeps the <button><selectedcontent> shown when closed
  els.resultsCountry.append(
    none,
    ...opts.map(({ c, name }) => {
      const o = document.createElement("option");
      o.value = c;
      const img = document.createElement("img");
      img.className = "opt-flag";
      img.src = flagUrl(c);
      img.alt = "";
      img.loading = "lazy";
      img.width = 20;
      img.height = 15;
      const label = document.createElement("span");
      label.textContent = name;
      o.append(img, label); // browsers without customizable selects show just the text
      return o;
    }),
  );
})();

let posted = false;
let posting = false; // a post in flight: ignore repeat submits (double click, Enter + click)
function openResults(n) {
  posted = false;
  posting = false;
  els.resultsScore.textContent = n;
  els.resultsUnit.textContent = hussLabel(n).replace(/^\d+ /, "");
  els.resultsNote.textContent = "";
  els.resultsNote.classList.remove("is-good");
  els.resultsHint.textContent = "";
  els.resultsName.removeAttribute("aria-invalid");
  els.resultsName.value = savedName();
  els.resultsCountry.value = checkCountry(savedCountry()).country ?? "";
  els.resultsPost.disabled = false;
  els.resultsPost.textContent = "Post score";
  els.results.showModal();
  (els.resultsName.value ? els.resultsPost : els.resultsName).focus();
}

els.resultsName.addEventListener("input", () => {
  els.resultsHint.textContent = "";
  els.resultsName.removeAttribute("aria-invalid");
});

els.resultsForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (posted || posting) return;
  els.resultsHint.textContent = "";
  const name = checkName(els.resultsName.value);
  if (!name.ok) {
    els.resultsHint.textContent = NAME_HINTS[name.reason];
    els.resultsName.setAttribute("aria-invalid", "true");
    els.resultsName.focus();
    return;
  }
  const country = checkCountry(els.resultsCountry.value).country;
  saveName(name.name);
  saveCountry(country ?? "");
  els.resultsName.value = name.name;

  posting = true;
  els.resultsPost.disabled = true;
  els.resultsPost.textContent = "Posting…";
  const ticket = await ticketPromise;
  if (!ticket) {
    posting = false;
    showPostError("This round can't be posted because the leaderboard couldn't be reached. Play another round to try again.");
    return;
  }
  const res = await postScore({ ticket, playerId: playerId(), name: name.name, country, score: round.score });
  posting = false;
  if (res.ok) {
    posted = true;
    els.resultsPost.textContent = "Posted";
    els.resultsNote.textContent = res.rank ? `Posted · you're #${res.rank} all time${res.best > round.score ? ` (best ${res.best})` : ""}` : "Posted";
    els.resultsNote.classList.add("is-good");
    announce(els.resultsNote.textContent);
    refreshBoard();
    return;
  }
  const messages = {
    bad_name: NAME_HINTS[res.reason] ?? NAME_HINTS.blocked,
    bad_country: "Pick a country from the list, or No flag.",
    bad_ticket: "This round can't be posted. Play another round to get on the board.",
    slow_down: "Too many tries. Wait a minute and post again.",
    offline: "Couldn't reach the board. Your score is still here, so try Post again.",
  };
  showPostError(messages[res.error] ?? "Something went wrong posting. Try again in a moment.", res.error === "offline" || res.error === "slow_down" || res.error === "bad_name" || res.error === "bad_country");
});

function showPostError(msg, canRetry = false) {
  els.resultsHint.textContent = msg;
  els.resultsPost.textContent = "Post score";
  els.resultsPost.disabled = !canRetry;
}

els.startRound.addEventListener("click", beginRound);
els.resultsAgain.addEventListener("click", () => {
  els.results.close();
  beginRound();
});
els.resultsPhoto.addEventListener("click", () => {
  els.results.close();
  photoOfRound = true;
  takePhoto();
});
els.resultsClose.addEventListener("click", () => els.results.close());
// The results card holds an unposted score, so it never closes on outside taps (some phones' country
// pickers send their taps to the dialog itself). If it is closed before posting, the score can still
// be posted from the panel until the next round starts.
els.results.addEventListener("close", () => {
  els.postLast.hidden = posted || round.state !== "done";
  if (!els.postLast.hidden) els.postLast.textContent = `Post last score (${round.score})`;
});
els.postLast.addEventListener("click", () => {
  els.postLast.hidden = true;
  els.results.showModal();
  els.resultsPost.focus();
});

// leaderboard: on load, after posting, and every minute while the tab is visible
const boardEls = { list: els.boardList, me: els.boardMe, status: els.boardStatus, more: els.boardMore, near: els.boardNear, nearList: els.boardNearList };
let boardBusy = false;
let boardData = null; // the last board that loaded, so Show more redraws without a new request
let boardExpanded = false;
async function refreshBoard() {
  if (boardBusy) return;
  boardBusy = true;
  const data = await getBoard(playerId());
  if (data) boardData = data;
  renderBoard(boardEls, data, { expanded: boardExpanded });
  boardBusy = false;
}
els.boardMore.addEventListener("click", () => {
  if (!boardData) return;
  boardExpanded = !boardExpanded;
  renderBoard(boardEls, boardData, { expanded: boardExpanded });
  if (!boardExpanded) els.boardList.scrollIntoView({ block: "nearest", behavior: reducedMotion ? "auto" : "smooth" });
});
refreshBoard();
setInterval(() => {
  if (!document.hidden) refreshBoard();
}, 60000);
