(() => {
  "use strict";

  const REFRESH_MS = 30000;
  const BLOCK_VSIZE_MAX = 1000000; // approx vbytes in a full block, used for fill %

  const API = {
    height: "https://mempool.space/api/blocks/tip/height",
    fees: "https://mempool.space/api/v1/fees/recommended",
    mempoolBlocks: "https://mempool.space/api/v1/fees/mempool-blocks",
    hashrate: "https://mempool.space/api/v1/mining/hashrate/3d",
    difficulty: "https://mempool.space/api/v1/difficulty-adjustment",
    prices: "https://mempool.space/api/v1/prices",
    blocksList: "https://mempool.space/api/v1/blocks", // one-time fetch: seeds the "waiting" label on page load
  };

  const state = {
    fees: null, // { fastestFee, halfHourFee, hourFee, economyFee, minimumFee }
    prices: null, // { EUR, USD, ... }
    nextBlock: null, // { medianFee, txCount, feeRange, fillPct } — feeds the mining scene
    hashrateEHs: null, // feeds the mining scene's hammer speed
    blockHeight: null, // feeds the mining scene's chain
  };

  const els = {
    blockHeight: document.getElementById("block-height"),
    blockHeightDot: document.getElementById("block-height-dot"),

    feeFast: document.getElementById("fee-fast"),
    feeMedium: document.getElementById("fee-medium"),
    feeSlow: document.getElementById("fee-slow"),

    nbMedian: document.getElementById("nb-median"),
    nbTxCount: document.getElementById("nb-txcount"),
    nbRange: document.getElementById("nb-range"),
    nbFillPct: document.getElementById("nb-fill-pct"),
    nbFillBar: document.getElementById("nb-fill-bar"),

    hashrateValue: document.getElementById("hashrate-value"),
    sparkline: document.getElementById("hashrate-sparkline"),

    diffRingFg: document.getElementById("diff-ring-fg"),
    diffRemainingBlocks: document.getElementById("diff-remaining-blocks"),
    diffChange: document.getElementById("diff-change"),
    diffDate: document.getElementById("diff-date"),
    diffProgress: document.getElementById("diff-progress"),

    calcSize: document.getElementById("calc-size"),
    calcTier: document.getElementById("calc-tier"),
    calcSats: document.getElementById("calc-sats"),
    calcEur: document.getElementById("calc-eur"),
    presetBtns: Array.from(document.querySelectorAll(".preset-btn")),
    lastUpdated: document.getElementById("last-updated"),
  };

  // ---- Language (tool-lang.js, texts in the i18n block of index.html) ----
  // Every figure goes through put(): a language switch runs the same function again on the data already here, without any request.
  const T = ToolLang.t;
  const isNl = () => ToolLang.lang() === "nl";
  const painted = new Map();

  function put(el, text) {
    painted.set(el, text);
    el.textContent = text();
  }

  // Dutch pages show Belgian notation (1.234,5 and 17/12/2026); English pages are unchanged.
  function fixed(n, digits) {
    if (!isNl()) return n.toFixed(digits);
    return new Intl.NumberFormat("nl-BE", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
  }

  function fmtTime(d) {
    return d.toLocaleTimeString(undefined, { hour12: false });
  }

  function setDot(key, ok) {
    document.querySelectorAll(`[data-status-dot="${key}"]`).forEach((dot) => {
      dot.classList.toggle("dot-error", !ok);
    });
    if (key === "height") {
      els.blockHeightDot.classList.toggle("dot-error", !ok);
    }
  }

  function fmtInt(n) {
    return new Intl.NumberFormat(isNl() ? "nl-BE" : "en-US").format(Math.round(n));
  }

  function fmtFee(n) {
    if (n === null || n === undefined || Number.isNaN(n)) return "—";
    return Number.isInteger(n) ? String(n) : fixed(n, 1);
  }

  async function fetchJSON(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
    return res.json();
  }

  async function fetchText(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
    return res.text();
  }

  // ---- Block height ----
  async function updateBlockHeight() {
    try {
      const text = await fetchText(API.height);
      const height = parseInt(text.trim(), 10);
      put(els.blockHeight, () => fmtInt(height));
      state.blockHeight = height;
      noteTipHeight(height);
      setDot("height", true);
    } catch (err) {
      console.error("[chief-fees] updateBlockHeight failed:", err);
      put(els.blockHeight, () => "—");
      setDot("height", false);
    }
  }

  // ---- Fee cards ----
  function pulseCard(tier) {
    const card = document.querySelector(`.fee-card[data-tier="${tier}"]`);
    if (!card) return;
    card.classList.remove("pulse");
    // force reflow so the animation restarts
    void card.offsetWidth;
    card.classList.add("pulse");
  }

  async function updateFees() {
    try {
      const data = await fetchJSON(API.fees);
      const prevFast = state.fees ? state.fees.fastestFee : null;
      const prevMedium = state.fees ? state.fees.halfHourFee : null;
      const prevSlow = state.fees ? state.fees.economyFee : null;

      put(els.feeFast, () => fmtFee(data.fastestFee));
      put(els.feeMedium, () => fmtFee(data.halfHourFee));
      put(els.feeSlow, () => fmtFee(data.economyFee));

      if (prevFast !== null && prevFast !== data.fastestFee) pulseCard("fast");
      if (prevMedium !== null && prevMedium !== data.halfHourFee) pulseCard("medium");
      if (prevSlow !== null && prevSlow !== data.economyFee) pulseCard("slow");

      state.fees = data;
      setDot("fees", true);
      runCalculator();
    } catch (err) {
      console.error("[chief-fees] updateFees failed:", err);
      put(els.feeFast, () => "—");
      put(els.feeMedium, () => "—");
      put(els.feeSlow, () => "—");
      setDot("fees", false);
    }
  }

  // ---- Next block ----
  async function updateNextBlock() {
    try {
      const data = await fetchJSON(API.mempoolBlocks);
      const next = Array.isArray(data) ? data[0] : null;
      if (!next) throw new Error("no mempool blocks returned");

      put(els.nbMedian, () => fmtFee(next.medianFee));

      const txCount = next.nTx ?? next.n_tx ?? null;
      put(els.nbTxCount, () => txCount !== null ? fmtInt(txCount) : "—");

      const range = Array.isArray(next.feeRange) ? next.feeRange : null;
      if (range && range.length) {
        const lo = range[0];
        const hi = range[range.length - 1];
        put(els.nbRange, () => `${fmtFee(lo)} – ${fmtFee(hi)}`);
      } else {
        put(els.nbRange, () => "—");
      }

      const vsize = next.blockVSize ?? next.blockSize ?? 0;
      const fillPct = Math.max(0, Math.min(100, (vsize / BLOCK_VSIZE_MAX) * 100));
      put(els.nbFillPct, () => `${fixed(fillPct, 1)}%`);
      els.nbFillBar.style.width = `${fillPct}%`;

      state.nextBlock = { medianFee: next.medianFee ?? null, txCount, feeRange: range, fillPct };
      setDot("nextblock", true);
    } catch (err) {
      console.error("[chief-fees] updateNextBlock failed:", err);
      put(els.nbMedian, () => "—");
      put(els.nbTxCount, () => "—");
      put(els.nbRange, () => "—");
      put(els.nbFillPct, () => "—");
      els.nbFillBar.style.width = "0%";
      setDot("nextblock", false);
    }
  }

  // ---- Hashrate ----
  function drawSparkline(canvas, values) {
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(rect.width, 1);
    const h = Math.max(rect.height || 60, 1);

    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (!values || values.length < 2) return;

    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const pad = 4;

    const points = values.map((v, i) => {
      const x = (i / (values.length - 1)) * (w - pad * 2) + pad;
      const y = h - pad - ((v - min) / range) * (h - pad * 2);
      return [x, y];
    });

    // filled area
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "rgba(247, 147, 26, 0.35)");
    grad.addColorStop(1, "rgba(247, 147, 26, 0)");

    ctx.beginPath();
    ctx.moveTo(points[0][0], h - pad);
    points.forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.lineTo(points[points.length - 1][0], h - pad);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // line
    ctx.beginPath();
    points.forEach(([x, y], i) => {
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = "#f7931a";
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.stroke();

    // last point dot
    const [lx, ly] = points[points.length - 1];
    ctx.beginPath();
    ctx.arc(lx, ly, 3, 0, Math.PI * 2);
    ctx.fillStyle = "#f7931a";
    ctx.fill();
  }

  async function updateHashrate() {
    try {
      const data = await fetchJSON(API.hashrate);
      const current = data.currentHashrate;
      const ehs = current / 1e18;
      put(els.hashrateValue, () => fixed(ehs, 1));
      state.hashrateEHs = ehs;

      const series = Array.isArray(data.hashrates)
        ? data.hashrates.map((p) => p.avgHashrate / 1e18)
        : [];
      drawSparkline(els.sparkline, series);

      setDot("hashrate", true);
    } catch (err) {
      console.error("[chief-fees] updateHashrate failed:", err);
      put(els.hashrateValue, () => "—");
      setDot("hashrate", false);
    }
  }

  // ---- Difficulty adjustment ----
  const DIFF_RING_CIRCUMFERENCE = 2 * Math.PI * 52; // r=52

  function updateDifficultyRing(progressPercent) {
    const clamped = Math.max(0, Math.min(100, progressPercent));
    const offset = DIFF_RING_CIRCUMFERENCE * (1 - clamped / 100);
    els.diffRingFg.style.strokeDasharray = String(DIFF_RING_CIRCUMFERENCE);
    els.diffRingFg.style.strokeDashoffset = String(offset);
  }

  async function updateDifficulty() {
    try {
      const data = await fetchJSON(API.difficulty);

      put(els.diffRemainingBlocks, () => fmtInt(data.remainingBlocks));

      const change = data.difficultyChange;
      const sign = change > 0 ? "+" : "";
      put(els.diffChange, () => `${sign}${fixed(change, 2)}%`);
      els.diffChange.classList.remove("positive", "negative");
      els.diffChange.classList.add(change > 0 ? "positive" : "negative");
      els.diffRingFg.style.stroke = change > 0 ? "var(--red)" : "var(--accent)";

      if (data.estimatedRetargetDate) {
        const d = new Date(data.estimatedRetargetDate);
        put(els.diffDate, () => isNl()
          ? d.toLocaleString("nl-BE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
          : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }));
      } else {
        put(els.diffDate, () => "—");
      }

      const progress = data.progressPercent ?? 0;
      put(els.diffProgress, () => `${fixed(progress, 1)}%`);
      updateDifficultyRing(progress);

      setDot("difficulty", true);
    } catch (err) {
      console.error("[chief-fees] updateDifficulty failed:", err);
      put(els.diffRemainingBlocks, () => "—");
      put(els.diffChange, () => "—");
      put(els.diffDate, () => "—");
      put(els.diffProgress, () => "—");
      updateDifficultyRing(0);
      setDot("difficulty", false);
    }
  }

  // ---- Prices ----
  async function updatePrices() {
    try {
      const data = await fetchJSON(API.prices);
      state.prices = data;
      setDot("prices", true);
      runCalculator();
    } catch (err) {
      console.error("[chief-fees] updatePrices failed:", err);
      state.prices = null;
      setDot("prices", false);
      runCalculator();
    }
  }

  // ---- Calculator ----
  function runCalculator() {
    const size = parseInt(els.calcSize.value, 10);
    const tier = els.calcTier.value;

    if (!state.fees || !size || size <= 0) {
      put(els.calcSats, () => "— sats");
      put(els.calcEur, () => "— €");
      return;
    }

    const rateMap = {
      fast: state.fees.fastestFee,
      medium: state.fees.halfHourFee,
      slow: state.fees.economyFee,
    };
    const rate = rateMap[tier];
    if (rate === undefined || rate === null) {
      put(els.calcSats, () => "— sats");
      put(els.calcEur, () => "— €");
      return;
    }

    const totalSats = Math.round(rate * size);
    put(els.calcSats, () => `${fmtInt(totalSats)} sats`);

    if (state.prices && state.prices.EUR) {
      const eur = (totalSats / 1e8) * state.prices.EUR;
      put(els.calcEur, () => `${eur < 0.01 ? "<" + fixed(0.01, 2) : fixed(eur, 2)} €`);
    } else {
      put(els.calcEur, () => "— €");
    }
  }

  function initCalculator() {
    els.calcSize.addEventListener("input", runCalculator);
    els.calcTier.addEventListener("change", runCalculator);

    els.presetBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        els.calcSize.value = btn.dataset.size;
        els.presetBtns.forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        runCalculator();
      });
    });
  }

  // ---- Mining scene ----
  // Everything the scene draws is derived from real API data already stored
  // in `state` by the functions above (or from the dedicated tip-height
  // poll below). Only cosmetic flourishes — particle scatter angles, idle
  // animation phase offsets — use Math.random(); queue length/composition,
  // block fill, hammer speed and the block-found event itself never do.

  // ---- Exact pixel-art sprites (verbatim data, not procedural) ----
  // Palette: fixed retro colors, independent of the site's CSS theme —
  // this is the complete color source for every sprite below. "." = transparent.
  const SPRITE_PALETTE = {
    K: "#f7931a", k: "#b56a10", // carried block: high fee + shade
    G: "#8a8a8a", g: "#5d5d5d", // carried block: low fee + shade
    C: "#d9484a", c: "#4caf50", O: "#f7931a", // cap colors: red / green / orange
    S: "#d8a878", E: "#1a1a1a", B: "#c8c8c8",
    J: "#6f6f6f", Z: "#1f1f1f", z: "#333333",
    L: "#4a4a4a", F: "#2b2b2b",
    H: "#f7931a", h: "#c4740f", W: "#ffffff",
    P: "#8b5a2b", X: "#c9c9c9", "*": "#ffd54f", "+": "#fff3c4",
    D: "#0d0d0d", R: "#f7931a", r: "#c4740f",
  };

  const QUEUE_FIGURE = [
    "..KKKK..",
    "..kKKk..",
    "........",
    ".CCCCCC.",
    "..SSSS..",
    "..ESSE..",
    "..SSSS..",
    ".JJJJJJ.",
    ".JJJJJJ.",
    "..JJJJ..",
    "..L..L..",
    "..L..L..",
    "..F..F..",
  ];

  // Exactly one figure per queue renders as Chief — see rebuildQueue().
  const CHIEF_FIGURE = [
    "..KKKK..",
    "..kKKk..",
    "........",
    "..SSSS..",
    "..SSSS..",
    "..ESSE..",
    "..BBBB..",
    ".ZBBBBZ.",
    ".ZZZZZZ.",
    "..ZzzZ..",
    "..L..L..",
    "..L..L..",
    "..F..F..",
  ];

  const MINER_UP = [
    "........XX..",
    ".......XXP..",
    "......PP....",
    ".....PP.....",
    ".HHHH.......",
    ".HWhH.......",
    "..SSSS......",
    "..ESSE......",
    ".JJJJJS.....",
    ".JJJJJ......",
    ".JJJJ.......",
    "..L..L......",
    "..F..F......",
  ];

  const MINER_DOWN = [
    "............",
    "............",
    "............",
    "............",
    ".HHHH.......",
    ".HWhH.......",
    "..SSSS......",
    "..ESSE......",
    ".JJJJJS.....",
    ".JJJJJPP....",
    ".JJJJ..PP...",
    "..L..L..XX*.",
    "..F..F..X+*.",
  ];

  const CHAIN_BLOCK = [
    "RRRRRRRRRRR",
    "RrDDDDDDDrR",
    "RDDKKKKDDDR",
    "RDDK..KK.DR",
    "RDDKKKKDDDR",
    "RDDK..KK.DR",
    "RDDKKKKDDDR",
    "RDD.KK.DDDR",
    "RDDDDDDDDDR",
    "RrDDDDDDDrR",
    "RRRRRRRRRRR",
  ];

  const LEG_ROW_START = 10; // row where "..L..L.." begins in both humanoid matrices
  const LEFT_LEG_COL = 2;
  const RIGHT_LEG_COL = 5;
  const CAP_COLOR_KEYS = ["C", "c", "O"]; // red / green / orange

  // ---- Scene geometry ----
  const LOGICAL_W = 240;
  const LOGICAL_H = 66; // chain strip sits right under the ground now — no empty basement band
  const GROUND_Y = 42;
  const GROUND_TEXTURE_H = 2;
  const SCENE_BAND_H = GROUND_Y + GROUND_TEXTURE_H; // 44 — thin rail divider right after the dirt strip
  const BLOCK_GRID_COLS = 8;
  const BLOCK_GRID_ROWS = 6;
  const BLOCK_BOX = { x: 102, y: 11, w: 56, h: 30 }; // ~15% smaller than the previous 64x36, evenly re-centered
  const CELL_W = BLOCK_BOX.w / BLOCK_GRID_COLS;
  const CELL_H = BLOCK_BOX.h / BLOCK_GRID_ROWS;
  const QUEUE_LANE = { xStart: 6, xEnd: 98 };
  const FIGURE_SPACING = 6;
  const MINER_COUNT = 4;
  const MINER_LANE = { xStart: 168, xEnd: 234 };
  const CHAIN_BLOCK_SIZE = 11;
  const CHAIN_Y = SCENE_BAND_H + 1; // sits right on the rail, no big gap below the ground
  const CHAIN_SPACING_BASE = 20; // floor — actual spacing grows to fit the widest visible label, see resolveChainLayout()
  const CHAIN_LABEL_GAP = 4; // logical px of breathing room on each side of a label before spacing grows further
  const CHAIN_LABEL_FONT_MULT = 6; // "normal" tier — matches the multiplier used since the sprite rewrite
  const CHAIN_LABEL_FONT_MULT_SMALL = 4.5; // one step down, tried only if normal can't fit CHAIN_MIN_VISIBLE_LABELS
  const CHAIN_LABEL_FONT_MIN_PX = 9;
  const CHAIN_LABEL_FONT_MIN_PX_SMALL = 7;
  const CHAIN_MIN_VISIBLE_LABELS = 3;
  const CHAIN_RIGHT_X = LOGICAL_W - 28; // wide margin so a 6-digit height label never clips the canvas edge
  const MAX_CHAIN = 8;
  const WALK_DURATION_MS = 900;
  const LEAVE_DURATION_MS = 500; // cosmetic walk-away-and-fade after delivery, decoupled from placement timing
  const FOUND_FLASH_MS = 180;
  const FOUND_SLIDE_MS = 420;
  const TIP_POLL_MS = 10000;
  const HASHRATE_SPEED_LO = 500; // EH/s -> slow hammer swing
  const HASHRATE_SPEED_HI = 1000; // EH/s -> frantic hammer swing
  const IDLE_BOB_PERIOD_MS = 900;
  const IMPATIENT_TAP_PERIOD_LO_MS = 700; // bob cadence right as fill crosses the impatience threshold
  const IMPATIENT_TAP_PERIOD_HI_MS = 350; // bob cadence once escalated (far past the threshold)
  const FILL_PCT_IMPATIENT_THRESHOLD = 95;

  // Deterministic "dirt" pattern for the ground strip, computed once at
  // script load (not per frame) — a simple integer hash, not Math.random,
  // so it's cheap and stable across the whole session.
  function groundHash(x) {
    let h = (x * 2654435761) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;
    return h % 100;
  }
  const GROUND_PATTERN = Array.from({ length: LOGICAL_W }, (_, x) => groundHash(x) < 55);

  const scene = {
    canvas: null,
    ctx: null,
    off: null,
    offCtx: null,
    colors: null,
    pixelScale: 1, // integer logical->device scale, recomputed in resizeSceneCanvas()
    reducedMotion: false,
    running: false,
    rafId: null,
    lastFrameTime: 0,
    maxQueue: 30,
    queue: [], // [{ tier: "high"|"low", walking, walkT, seed }], front = index 0
    departing: [], // [{ tier, seed, t }] cosmetic walk-off-and-fade only — never touches fillCells/mechanics
    fillCells: 0,
    fillTargetCells: 0,
    totalCells: BLOCK_GRID_COLS * BLOCK_GRID_ROWS,
    justFilledIdx: -1,
    justFilledAt: 0,
    nextPlacementAt: 0,
    hammerPhase: 0,
    lastKnownEHs: HASHRATE_SPEED_LO,
    debugHammerPeriodMs: null,
    chain: [], // real block heights, oldest first
    chainSpacing: 20, // resolved each frame in resolveChainLayout() — kept ≥ label width so adjacent labels never merge
    chainFontPx: 9,
    chainTruncate: false, // last-resort: older labels show "…" + last 3 digits
    tipHeight: null,
    lastBlockAt: null, // wall-clock ms of the most recent real block-found event (or seeded once from /v1/blocks)
    found: null, // { startedAt, height } while a block-found sequence plays
    particles: [],
  };

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function easeOutCubic(t) {
    const c = clamp(t, 0, 1);
    return 1 - Math.pow(1 - c, 3);
  }

  function debounce(fn, ms) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), ms);
    };
  }

  function shadeHex(hex, percent) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return hex;
    const num = parseInt(m[1], 16);
    const amt = Math.round(2.55 * percent);
    const r = clamp(((num >> 16) & 0xff) + amt, 0, 255);
    const g = clamp(((num >> 8) & 0xff) + amt, 0, 255);
    const b = clamp((num & 0xff) + amt, 0, 255);
    return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
  }

  function loadSceneColors() {
    const cs = getComputedStyle(document.documentElement);
    const pick = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
    return {
      bgElevated: pick("--bg-elevated", "#121212"),
      border: pick("--border", "#242424"),
      borderSoft: pick("--border-soft", "#1c1c1c"),
      text: pick("--text", "#ededed"),
      textDim: pick("--text-dim", "#8a8a8a"),
      textFaint: pick("--text-faint", "#565656"),
      accent: pick("--accent", "#f7931a"),
    };
  }

  function chainSlotX(indexFromRight) {
    return CHAIN_RIGHT_X - indexFromRight * scene.chainSpacing;
  }

  // Maps a queue position to an approximate real fee-rate by interpolating
  // across the real feeRange array from mempool-blocks (front of queue =
  // highest fee, matching real tx priority ordering) — no invented numbers.
  function feeRateForQueueIndex(i, total, feeRange) {
    if (!feeRange || feeRange.length < 2 || total <= 0) return null;
    const t = total <= 1 ? 1 : 1 - i / (total - 1);
    const idx = t * (feeRange.length - 1);
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    const frac = idx - lo;
    return feeRange[lo] + (feeRange[hi] - feeRange[lo]) * frac;
  }

  function rebuildQueue() {
    const nb = state.nextBlock;
    const count = clamp(nb ? nb.txCount ?? 0 : 0, 0, scene.maxQueue);
    const threshold = state.fees ? state.fees.halfHourFee : null;
    // Chief's queue slot is deterministic from the real block height, so he
    // moves to a different spot in line each time a new block is found —
    // not random, and exactly one per queue (none if the queue is empty).
    const chiefIdx = count > 0 && scene.tipHeight !== null ? scene.tipHeight % count : -1;
    const queue = [];
    for (let i = 0; i < count; i++) {
      const rate = nb && nb.feeRange ? feeRateForQueueIndex(i, count, nb.feeRange) : null;
      const tier = threshold != null && rate != null && rate >= threshold ? "high" : "low";
      // seed is fixed at creation (from the build-time loop index), not the
      // figure's current array index — stays stable as figures ahead of it
      // get shifted out, so its look doesn't flicker as the queue drains.
      queue.push({ tier, walking: false, walkT: 0, seed: i, isChief: i === chiefIdx });
    }
    scene.queue = queue;
  }

  function syncSceneFromState() {
    const pct = state.nextBlock ? state.nextBlock.fillPct : null;
    if (pct != null) {
      scene.fillTargetCells = Math.round((scene.totalCells * clamp(pct, 0, 100)) / 100);
      if (scene.fillCells > scene.fillTargetCells) scene.fillCells = scene.fillTargetCells;
    }
    rebuildQueue();
    if (scene.reducedMotion) renderSceneFrame(performance.now());
  }

  function noteTipHeight(height) {
    if (!Number.isFinite(height)) return;
    if (scene.tipHeight === null) {
      scene.tipHeight = height;
      scene.chain = [height];
      if (scene.reducedMotion) renderSceneFrame(performance.now());
      return;
    }
    if (height > scene.tipHeight) {
      triggerBlockFound(height);
    }
    scene.tipHeight = height;
  }

  function triggerBlockFound(height) {
    console.debug(`[chief-fees] block found: ${height}`);
    scene.lastBlockAt = Date.now();
    scene.found = { startedAt: performance.now(), height };
    spawnFoundParticles(BLOCK_BOX.x + BLOCK_BOX.w / 2, BLOCK_BOX.y + BLOCK_BOX.h / 2);
    scene.chain.push(height);
    if (scene.chain.length > MAX_CHAIN) scene.chain.shift();
    if (scene.reducedMotion) {
      scene.found = null;
      scene.fillCells = 0;
      const pct = state.nextBlock ? state.nextBlock.fillPct : 0;
      scene.fillTargetCells = Math.round((scene.totalCells * clamp(pct ?? 0, 0, 100)) / 100);
      renderSceneFrame(performance.now());
    }
  }

  function spawnFoundParticles(cx, cy) {
    const n = 16;
    for (let i = 0; i < n; i++) {
      // cosmetic flourish only — the event itself is 100% real-data-driven
      const angle = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.4;
      const speed = 20 + Math.random() * 30;
      scene.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0,
        maxLife: 400 + Math.random() * 200,
      });
    }
  }

  async function pollTipHeight() {
    try {
      const text = await fetchText(API.height);
      const height = parseInt(text.trim(), 10);
      noteTipHeight(height);
      setDot("scene", true);
    } catch (err) {
      console.error("[chief-fees] pollTipHeight failed:", err);
      setDot("scene", false);
    }
  }

  // One-time fetch (the only new network call in this pass) so the waiting
  // label reads a real elapsed time immediately on page load instead of
  // starting from 0. Never overwrites a value already set by a real
  // block-found event that beat this fetch to the punch.
  async function seedLastBlockTimestamp() {
    try {
      const blocks = await fetchJSON(API.blocksList);
      const latest = Array.isArray(blocks) ? blocks[0] : null;
      if (latest && Number.isFinite(latest.timestamp) && scene.lastBlockAt === null) {
        scene.lastBlockAt = latest.timestamp * 1000;
        if (scene.reducedMotion) renderSceneFrame(performance.now());
      }
    } catch (err) {
      console.error("[chief-fees] seedLastBlockTimestamp failed:", err);
    }
  }

  function minutesSinceLastBlock() {
    return scene.lastBlockAt === null ? null : Math.max(0, Math.floor((Date.now() - scene.lastBlockAt) / 60000));
  }

  function isImpatient() {
    return state.nextBlock ? state.nextBlock.fillPct >= FILL_PCT_IMPATIENT_THRESHOLD : false;
  }

  function impatienceLevel(mins) {
    if (!isImpatient()) return 0;
    return clamp(((mins ?? 0) - 10) / 20, 0, 1);
  }

  function placementIntervalMs(fillPct) {
    const lo = 4000;
    const hi = 400;
    const t = clamp(fillPct ?? 0, 0, 100) / 100;
    return lo + (hi - lo) * t;
  }

  function hammerPeriodMs(ehs) {
    const slow = 1400;
    const fast = 220;
    const c = clamp(ehs ?? HASHRATE_SPEED_LO, HASHRATE_SPEED_LO, HASHRATE_SPEED_HI);
    const t = (c - HASHRATE_SPEED_LO) / (HASHRATE_SPEED_HI - HASHRATE_SPEED_LO);
    return slow + (fast - slow) * t;
  }

  function updateFoundEffect(now) {
    const elapsed = now - scene.found.startedAt;
    if (elapsed >= FOUND_FLASH_MS + FOUND_SLIDE_MS) {
      scene.found = null;
      scene.fillCells = 0;
      const pct = state.nextBlock ? state.nextBlock.fillPct : 0;
      scene.fillTargetCells = Math.round((scene.totalCells * clamp(pct ?? 0, 0, 100)) / 100);
    }
  }

  function updateScene(dt, now) {
    // Hammer speed reads state.hashrateEHs live every frame (not a cached
    // snapshot) so a console override takes effect within one frame.
    if (state.hashrateEHs != null) scene.lastKnownEHs = state.hashrateEHs;
    const period = hammerPeriodMs(scene.lastKnownEHs);
    scene.debugHammerPeriodMs = period;
    scene.hammerPhase = (scene.hammerPhase + dt / period) % 1;

    if (scene.found) {
      updateFoundEffect(now);
    } else {
      if (scene.fillCells < scene.fillTargetCells && scene.queue.length > 0 && now >= scene.nextPlacementAt) {
        const front = scene.queue[0];
        if (!front.walking) {
          front.walking = true;
          front.walkT = 0;
        }
      }
      if (scene.queue.length > 0 && scene.queue[0].walking) {
        const front = scene.queue[0];
        front.walkT += dt / WALK_DURATION_MS;
        if (front.walkT >= 1) {
          // Mechanics unchanged: shift + fillCells++ + next-placement timing
          // happen at exactly the same moment as before. The push into
          // `departing` is purely cosmetic bookkeeping layered on top.
          const departed = scene.queue.shift();
          scene.fillCells = Math.min(scene.totalCells, scene.fillCells + 1);
          scene.justFilledIdx = scene.fillCells - 1;
          scene.justFilledAt = now;
          scene.departing.push({ tier: departed.tier, seed: departed.seed, isChief: departed.isChief, t: 0 });
          scene.nextPlacementAt = now + placementIntervalMs(state.nextBlock ? state.nextBlock.fillPct : 0);
        }
      }
    }

    if (scene.departing.length) {
      scene.departing = scene.departing.filter((d) => d.t < 1);
      scene.departing.forEach((d) => {
        d.t += dt / LEAVE_DURATION_MS;
      });
    }

    if (scene.particles.length) {
      scene.particles = scene.particles.filter((p) => p.life < p.maxLife);
      scene.particles.forEach((p) => {
        p.life += dt;
        p.x += (p.vx * dt) / 1000;
        p.y += (p.vy * dt) / 1000;
      });
    }
  }

  // Blits one exact sprite matrix, 1 matrix-char = 1 logical-canvas-pixel.
  // `overrides` remaps a char to a different palette color (fee-tier/cap
  // substitution). `hideCol`/`hideFromRow` skip one column from that row
  // downward — the walk-cycle "hide a leg" technique.
  function drawSprite(ctx, matrix, originX, originY, overrides, hideCol, hideFromRow) {
    const ox = Math.round(originX);
    const oy = Math.round(originY);
    for (let row = 0; row < matrix.length; row++) {
      const line = matrix[row];
      const skipCol = hideCol != null && hideFromRow != null && row >= hideFromRow ? hideCol : -1;
      for (let col = 0; col < line.length; col++) {
        if (col === skipCol) continue;
        const ch = line[col];
        if (ch === ".") continue;
        const color = (overrides && overrides[ch]) || SPRITE_PALETTE[ch];
        if (!color) continue;
        ctx.fillStyle = color;
        ctx.fillRect(ox + col, oy + row, 1, 1);
      }
    }
  }

  // Deterministic per-figure palette swap from a stable seed (fixed at
  // creation in rebuildQueue, never from Math.random) so the queue reads as
  // a crowd of distinct people rather than clones.
  function figureOverrides(fig) {
    const overrides = {};
    if (fig.tier === "low") {
      overrides.K = SPRITE_PALETTE.G;
      overrides.k = SPRITE_PALETTE.g;
    }
    if (!fig.isChief) {
      overrides.C = SPRITE_PALETTE[CAP_COLOR_KEYS[fig.seed % CAP_COLOR_KEYS.length]];
    }
    return overrides;
  }

  function drawQueueFigure(ctx, fig, x, footY, now) {
    const matrix = fig.isChief ? CHIEF_FIGURE : QUEUE_FIGURE;
    const overrides = figureOverrides(fig);
    let originX = x - 4;
    let originY = footY - matrix.length;
    let hideCol = null;
    let alpha = 1;

    if (fig.walking || fig.leaving) {
      const t = fig.walking ? fig.walkT : fig.t;
      // walk = alternate hiding the left/right leg column
      hideCol = Math.floor(t * 6) % 2 === 0 ? LEFT_LEG_COL : RIGHT_LEG_COL;
      if (fig.leaving) alpha = 1 - fig.t;
    } else {
      const level = impatienceLevel(minutesSinceLastBlock());
      if (level > 0) {
        // impatient = faster bob + occasional 1px horizontal shift
        const bobPeriod = IMPATIENT_TAP_PERIOD_LO_MS - (IMPATIENT_TAP_PERIOD_LO_MS - IMPATIENT_TAP_PERIOD_HI_MS) * level;
        if (Math.floor(now / bobPeriod + fig.seed * 0.5) % 2 === 1) originY += 1;
        if (Math.floor(now / (900 - level * 400) + fig.seed) % 6 === 0) {
          originX += fig.seed % 2 === 0 ? 1 : -1;
        }
      } else {
        // idle bob = draw the figure 1px lower on the alternate frame
        if (Math.floor(now / IDLE_BOB_PERIOD_MS + fig.seed * 0.37) % 2 === 1) originY += 1;
      }
    }

    ctx.globalAlpha = alpha;
    drawSprite(ctx, matrix, originX, originY, overrides, hideCol, LEG_ROW_START);
    ctx.globalAlpha = 1;
  }

  function drawMinerFigure(ctx, footX, footY, phase) {
    const matrix = phase >= 0.5 ? MINER_DOWN : MINER_UP; // swing frame swap, spark pixels baked into MINER_DOWN
    drawSprite(ctx, matrix, footX - 2, footY - matrix.length, null, null, null);
  }

  function drawGround(ctx, colors) {
    for (let x = 0; x < LOGICAL_W; x += 2) {
      ctx.fillStyle = GROUND_PATTERN[x] ? colors.borderSoft : colors.border;
      ctx.fillRect(x, GROUND_Y, 2, GROUND_TEXTURE_H);
    }
    ctx.strokeStyle = colors.border;
    ctx.beginPath();
    ctx.moveTo(0, SCENE_BAND_H + 0.5);
    ctx.lineTo(LOGICAL_W, SCENE_BAND_H + 0.5);
    ctx.stroke();
  }

  function drawQueue(ctx, now) {
    const n = scene.queue.length;
    // Back-to-front so nearer (lower-index) figures correctly overlap the
    // ones behind them in the line instead of being painted over.
    for (let i = n - 1; i >= 0; i--) {
      const fig = scene.queue[i];
      let x;
      if (fig.walking) {
        const startX = QUEUE_LANE.xEnd;
        const endX = BLOCK_BOX.x - 2;
        x = startX + (endX - startX) * easeOutCubic(fig.walkT);
      } else {
        x = QUEUE_LANE.xEnd - i * FIGURE_SPACING;
        if (x < QUEUE_LANE.xStart) continue;
      }
      drawQueueFigure(ctx, fig, x, GROUND_Y, now);
    }
  }

  function drawDeparting(ctx, now) {
    scene.departing.forEach((d) => {
      const startX = BLOCK_BOX.x + BLOCK_BOX.w + 2;
      const endX = MINER_LANE.xStart - 2;
      const x = startX + (endX - startX) * easeOutCubic(d.t);
      drawQueueFigure(ctx, { tier: d.tier, seed: d.seed, isChief: d.isChief, leaving: true, t: d.t }, x, GROUND_Y, now);
    });
  }

  function cellColor(colors, idx) {
    const variant = idx % 3;
    if (variant === 0) return shadeHex(colors.accent, -10);
    if (variant === 1) return colors.accent;
    return shadeHex(colors.accent, 12);
  }

  function drawScaffold(ctx, colors) {
    const { x, y, w, h } = BLOCK_BOX;
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 2.5, y - 2.5, w + 5, h + 5);
    ctx.strokeStyle = colors.borderSoft;
    const struts = [
      [x - 2, y - 2, x + 2, y + 2],
      [x + w + 2, y - 2, x + w - 2, y + 2],
      [x - 2, y + h + 2, x + 2, y + h - 2],
      [x + w + 2, y + h + 2, x + w - 2, y + h - 2],
    ];
    struts.forEach(([x1, y1, x2, y2]) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    });
  }

  function drawBlock(ctx, colors, now) {
    if (scene.found) {
      drawFoundBlock(ctx, colors, now);
      return;
    }
    const { x, y } = BLOCK_BOX;
    drawScaffold(ctx, colors);
    for (let r = 0; r < BLOCK_GRID_ROWS; r++) {
      for (let c = 0; c < BLOCK_GRID_COLS; c++) {
        const idx = r * BLOCK_GRID_COLS + c;
        const cx = x + c * CELL_W + 1;
        const cy = y + r * CELL_H + 1;
        const cw = CELL_W - 2;
        const ch = CELL_H - 2;
        if (idx < scene.fillCells) {
          const justPlaced = idx === scene.justFilledIdx && now - scene.justFilledAt < 250;
          ctx.fillStyle = justPlaced ? colors.text : cellColor(colors, idx);
          ctx.fillRect(cx, cy, cw, ch);
        } else {
          ctx.strokeStyle = colors.borderSoft;
          ctx.strokeRect(cx + 0.5, cy + 0.5, Math.max(1, cw - 1), Math.max(1, ch - 1));
        }
      }
    }
  }

  function drawFoundBlock(ctx, colors, now) {
    const elapsed = now - scene.found.startedAt;
    const { x, y, w, h } = BLOCK_BOX;
    if (elapsed < FOUND_FLASH_MS) {
      const flashT = elapsed / FOUND_FLASH_MS;
      ctx.fillStyle = colors.text;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1 - flashT * 0.3;
      ctx.fillStyle = colors.accent;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
    } else {
      // Position-only slide at the sprite's native size — a fixed-resolution
      // pixel matrix doesn't resize cleanly frame to frame, so the "shrink"
      // from the old rect-based version is gone; only the destination moves.
      const slideT = (elapsed - FOUND_FLASH_MS) / FOUND_SLIDE_MS;
      const eased = easeOutCubic(slideT);
      const startX = x + w / 2 - CHAIN_BLOCK_SIZE / 2;
      const startY = y + h / 2 - CHAIN_BLOCK_SIZE / 2;
      const targetX = chainSlotX(0);
      const targetY = CHAIN_Y;
      const curX = startX + (targetX - startX) * eased;
      const curY = startY + (targetY - startY) * eased;
      drawSprite(ctx, CHAIN_BLOCK, curX, curY, null, null, null);
    }
  }

  function drawMiners(ctx) {
    const span = MINER_LANE.xEnd - MINER_LANE.xStart;
    for (let i = 0; i < MINER_COUNT; i++) {
      const x = MINER_LANE.xStart + (span * (i + 0.5)) / MINER_COUNT;
      const phase = (scene.hammerPhase + i * 0.17) % 1;
      drawMinerFigure(ctx, x, GROUND_Y, phase);
    }
  }

  function drawParticles(ctx, colors) {
    if (!scene.particles.length) return;
    ctx.fillStyle = colors.accent;
    scene.particles.forEach((p) => {
      ctx.globalAlpha = Math.max(0, 1 - p.life / p.maxLife);
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 2, 2);
    });
    ctx.globalAlpha = 1;
  }

  function drawChainIcons(ctx) {
    const n = scene.chain.length;
    for (let i = 0; i < n; i++) {
      const indexFromRight = n - 1 - i;
      const x = chainSlotX(indexFromRight);
      if (x < -CHAIN_BLOCK_SIZE || x > LOGICAL_W) continue;
      drawSprite(ctx, CHAIN_BLOCK, x, CHAIN_Y, null, null, null);
    }
  }

  // How many block slots fit between the canvas's left edge and the fixed
  // right anchor at a given spacing — used to decide whether a font tier
  // keeps at least CHAIN_MIN_VISIBLE_LABELS legible.
  function chainSlotsThatFit(spacing) {
    return Math.floor(CHAIN_RIGHT_X / spacing) + 1;
  }

  // Measures the widest currently-visible height at a candidate font tier
  // and returns the spacing that guarantees no two labels can ever render
  // into each other — this is what makes CHAIN_SPACING self-adjusting for
  // 7-digit heights too, not just today's 6-digit ones.
  function measureChainTier(ctx, scale, fontMult, fontMinPx) {
    const fontPx = Math.max(fontMinPx, Math.round(fontMult * scale));
    ctx.font = `${fontPx}px ui-monospace, monospace`;
    const n = scene.chain.length;
    const labelCount = Math.min(n, 4);
    let widestPx = 0;
    for (let k = 0; k < labelCount; k++) {
      const w = ctx.measureText(String(scene.chain[n - 1 - k])).width;
      if (w > widestPx) widestPx = w;
    }
    const widestLogical = widestPx / scale;
    const spacing = Math.max(CHAIN_SPACING_BASE, widestLogical + CHAIN_LABEL_GAP);
    return { fontPx, spacing };
  }

  // Resolves font size + spacing for this frame's chain strip, in
  // preference order: (1) normal font with spacing grown to fit the widest
  // label, (2) one font size down if that's what it takes to keep at least
  // 3 blocks visible, (3) if even that can't fit 3, fall back to truncated
  // labels on everything but the newest block. Runs on the real canvas
  // context with the real font, so the decision exactly matches what gets
  // drawn — no separate approximation to drift out of sync.
  function resolveChainLayout(ctx, scale) {
    const normal = measureChainTier(ctx, scale, CHAIN_LABEL_FONT_MULT, CHAIN_LABEL_FONT_MIN_PX);
    if (chainSlotsThatFit(normal.spacing) >= CHAIN_MIN_VISIBLE_LABELS) {
      return { fontPx: normal.fontPx, spacing: normal.spacing, truncate: false };
    }
    const small = measureChainTier(ctx, scale, CHAIN_LABEL_FONT_MULT_SMALL, CHAIN_LABEL_FONT_MIN_PX_SMALL);
    return { fontPx: small.fontPx, spacing: small.spacing, truncate: chainSlotsThatFit(small.spacing) < CHAIN_MIN_VISIBLE_LABELS };
  }

  // Chain grows leftward from CHAIN_RIGHT_X (a fixed right margin). Spacing
  // and font come from resolveChainLayout() (already resolved earlier this
  // frame, before the icons were positioned) so labels and blocks always
  // agree; each label is additionally clamped to the canvas by its own
  // measured width so it can never fall outside the visible area either.
  function drawChainLabels(ctx, colors) {
    const n = scene.chain.length;
    if (n === 0) return;
    const scale = scene.pixelScale;
    ctx.font = `${scene.chainFontPx}px ui-monospace, monospace`;
    ctx.fillStyle = colors.textFaint;
    ctx.textAlign = "center";
    const labelCount = Math.min(n, 4);
    for (let k = 0; k < labelCount; k++) {
      const height = scene.chain[n - 1 - k];
      const full = String(height);
      const label = scene.chainTruncate && k > 0 ? `…${full.slice(-3)}` : full;
      const rawX = (chainSlotX(k) + CHAIN_BLOCK_SIZE / 2) * scale;
      const halfW = ctx.measureText(label).width / 2 + 2;
      const x = clamp(rawX, halfW, scene.canvas.width - halfW);
      const topY = (CHAIN_Y + CHAIN_BLOCK_SIZE + 2) * scale;
      ctx.fillText(label, x, topY);
    }
  }

  // Fixed top-center position with a dark backdrop plate + 1px border so the
  // text stays legible over the ground/queue, and never drifts over sprites
  // the way the block-anchored version used to.
  function drawWaitingLabel(ctx, colors) {
    if (scene.found) return;
    const mins = minutesSinceLastBlock();
    if (mins === null) return;
    const scale = scene.pixelScale;
    const fontPx = Math.max(8, Math.round(4.4 * scale));
    ctx.font = `${fontPx}px ui-monospace, monospace`;
    ctx.textAlign = "center";
    const label = T("waiting", { min: mins });
    const textW = ctx.measureText(label).width;
    const padX = 3 * scale;
    const padY = Math.max(1, Math.round(scale));
    const boxW = textW + padX * 2;
    const boxH = fontPx + padY * 2;
    const cx = (LOGICAL_W / 2) * scale;
    const boxX = clamp(cx - boxW / 2, 0, scene.canvas.width - boxW);

    ctx.fillStyle = colors.bgElevated;
    ctx.fillRect(boxX, 0, boxW, boxH);
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = 1;
    ctx.strokeRect(boxX + 0.5, 0.5, boxW - 1, boxH - 1);

    ctx.fillStyle = colors.textDim;
    ctx.fillText(label, boxX + boxW / 2, padY);
  }

  function renderSceneFrame(now) {
    if (!scene.ctx || !scene.offCtx || !scene.colors) return;
    const octx = scene.offCtx;
    const colors = scene.colors;

    // Resolved first, on the real canvas context, so chainSlotX() already
    // has this frame's spacing before the icons below are positioned with it.
    if (scene.chain.length > 0) {
      const layout = resolveChainLayout(scene.ctx, scene.pixelScale);
      scene.chainSpacing = layout.spacing;
      scene.chainFontPx = layout.fontPx;
      scene.chainTruncate = layout.truncate;
    }

    octx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);
    octx.fillStyle = colors.bgElevated;
    octx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    drawGround(octx, colors);
    drawQueue(octx, now);
    drawBlock(octx, colors, now);
    drawDeparting(octx, now);
    drawMiners(octx);
    drawParticles(octx, colors);
    drawChainIcons(octx);

    const ctx = scene.ctx;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, scene.canvas.width, scene.canvas.height);
    ctx.drawImage(scene.off, 0, 0, LOGICAL_W, LOGICAL_H, 0, 0, scene.canvas.width, scene.canvas.height);

    ctx.textBaseline = "top";
    drawWaitingLabel(ctx, colors);
    drawChainLabels(ctx, colors);
  }

  function sceneLoop(ts) {
    if (!scene.running) return;
    const dt = scene.lastFrameTime ? Math.min(ts - scene.lastFrameTime, 100) : 16;
    scene.lastFrameTime = ts;
    try {
      updateScene(dt, ts);
      renderSceneFrame(ts);
    } catch (err) {
      console.error("[chief-fees] scene render failed:", err);
    }
    scene.rafId = requestAnimationFrame(sceneLoop);
  }

  function startSceneLoop() {
    if (scene.running || scene.reducedMotion) return;
    scene.running = true;
    scene.lastFrameTime = 0;
    scene.rafId = requestAnimationFrame(sceneLoop);
  }

  function stopSceneLoop() {
    scene.running = false;
    if (scene.rafId) cancelAnimationFrame(scene.rafId);
    scene.rafId = null;
  }

  function resizeSceneCanvas() {
    if (!scene.canvas) return;
    const wrap = scene.canvas.parentElement;
    const wrapWidth = wrap.clientWidth || 300;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Integer-only logical->device scale so every sprite pixel lands on a
    // whole device pixel at any width/DPR combination — no fractional blur.
    const scale = Math.max(1, Math.floor((wrapWidth * dpr) / LOGICAL_W));
    scene.pixelScale = scale;
    scene.canvas.width = LOGICAL_W * scale;
    scene.canvas.height = LOGICAL_H * scale;
    scene.canvas.style.width = `${(LOGICAL_W * scale) / dpr}px`;
    scene.canvas.style.height = `${(LOGICAL_H * scale) / dpr}px`;
    scene.maxQueue = wrapWidth < 480 ? 10 : wrapWidth < 800 ? 20 : 30;
    renderSceneFrame(performance.now());
  }

  function initScene() {
    scene.canvas = document.getElementById("mining-scene");
    if (!scene.canvas) return;
    scene.ctx = scene.canvas.getContext("2d");
    scene.off = document.createElement("canvas");
    scene.off.width = LOGICAL_W;
    scene.off.height = LOGICAL_H;
    scene.offCtx = scene.off.getContext("2d");
    scene.offCtx.imageSmoothingEnabled = false;
    scene.colors = loadSceneColors();

    const reducedMotionMQ = window.matchMedia("(prefers-reduced-motion: reduce)");
    scene.reducedMotion = reducedMotionMQ.matches;
    reducedMotionMQ.addEventListener("change", (e) => {
      scene.reducedMotion = e.matches;
      if (scene.reducedMotion) stopSceneLoop();
      else startSceneLoop();
      renderSceneFrame(performance.now());
    });

    resizeSceneCanvas();
    window.addEventListener("resize", debounce(resizeSceneCanvas, 150));

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        stopSceneLoop();
      } else if (!scene.reducedMotion) {
        scene.lastFrameTime = 0;
        startSceneLoop();
      }
    });

    pollTipHeight();
    setInterval(() => {
      pollTipHeight().catch((err) => console.error("[chief-fees] periodic tip-height poll failed:", err));
    }, TIP_POLL_MS);
    seedLastBlockTimestamp();

    if (!scene.reducedMotion) startSceneLoop();
    else renderSceneFrame(performance.now());
  }

  // ---- Refresh cycle ----
  async function refreshAll() {
    console.debug(`[chief-fees] refresh cycle start ${new Date().toISOString()}`);
    try {
      await Promise.allSettled([
        updateBlockHeight(),
        updateFees(),
        updateNextBlock(),
        updateHashrate(),
        updateDifficulty(),
        updatePrices(),
      ]);
      syncSceneFromState();
      const now = new Date();
      if (els.lastUpdated) {
        put(els.lastUpdated, () => fmtTime(now));
      }
      console.debug(`[chief-fees] refresh cycle complete ${now.toISOString()}`);
    } catch (err) {
      // Promise.allSettled itself never rejects, but this guards against
      // any unexpected error in the DOM update below so a single bad tick
      // can never silently stop future refreshes.
      console.error("[chief-fees] refresh cycle failed unexpectedly:", err);
    }
  }

  ToolLang.on(() => {
    painted.forEach((text, el) => { el.textContent = text(); });
    renderSceneFrame(performance.now()); // reduced motion has no frame loop
  });

  function init() {
    if (ToolLang.leaving()) return; // on the way to the address of the saved language: no requests
    initCalculator();
    initScene();
    refreshAll();
    setInterval(() => {
      refreshAll().catch((err) => console.error("[chief-fees] periodic refresh failed:", err));
    }, REFRESH_MS);

    window.addEventListener("resize", () => {
      // redraw sparkline from last known hashrate fetch on resize
      updateHashrate();
    });

    // Debug hook for manual console testing (hashrate override, tip-height
    // decrement to force a block-found event) — see README for usage.
    window.chiefFeesDebug = { state, scene };
  }

  document.addEventListener("DOMContentLoaded", init);
})();
