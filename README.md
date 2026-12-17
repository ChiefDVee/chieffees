# CHIEF FEES

Static, single-page Bitcoin fees & mempool dashboard. Dark theme, Bitcoin orange
accents, no frameworks. Pure HTML/CSS/vanilla JS. English on `/`, Dutch on `/nl/`.

Shows:
- Live BTC block height
- A pixel-art animated mining scene (see below)
- Recommended fees (Fast / Medium / Slow, sat/vB)
- Next block projection (median fee, tx count, fill %)
- Network hashrate (EH/s) with a canvas sparkline
- Difficulty adjustment countdown with an animated progress ring
- Sat/vB fee calculator (size in vBytes × fee tier → sats + EUR)

All data comes from the public [mempool.space API](https://mempool.space/docs/api/rest).
The page refreshes every 30 seconds. If an endpoint fails, the affected section
shows `—` and a red status dot — the rest of the page keeps working.

## Live mining scene

A `<canvas>` hero section, rendered pixel-art style (low-res offscreen buffer
blitted with `imageSmoothingEnabled = false`), driven entirely by real data —
no invented numbers for the core mechanics:

- **TX queue** — figure count/composition from the real next-block tx count
  and fee range; orange = high fee, grey = low fee
- **Block under construction** — fill level from the real block fill %;
  figures walk over and place their tx at a rate proportional to that fill %
- **Miners** — hammer swing speed maps linearly from real network hashrate
  (500 EH/s = slow, 1000 EH/s = frantic, clamped)
- **Chain strip** — real block heights, appended only on a real tip-height
  increase (polled every 10s, separate from the main 30s cycle)
- **Block found** — flash + particle burst + slide-to-chain sequence, fires
  only when the polled tip height actually increases; never simulated

Respects `prefers-reduced-motion` (renders a static frame, no rAF loop) and
pauses the animation loop when the tab is hidden. Only cosmetic flourishes
(particle scatter angles, idle timing) use `Math.random()` — never the queue
composition, fill level, hammer speed, or the block-found event itself.

**Manual testing hook:** `window.chiefFeesDebug = { state, scene }` is
exposed in the browser console for local testing —
`chiefFeesDebug.state.hashrateEHs = 1000` forces frantic hammers instantly,
`chiefFeesDebug.scene.tipHeight -= 1` forces the next real 10s poll to look
like a new block was found.

## Files

- `index.html` — markup / structure
- `style.css` — all styling (CSS variables, responsive, monospace numerics)
- `app.js` — vanilla JS: fetches, rendering, calculator logic, sparkline
  canvas, and the mining scene engine

- `tool-lang.js` — language switch in place (EN | NL), no request
- `build.py` — writes `nl/index.html` and the meta block of both pages

No dependencies, no `npm install`. All texts (EN + NL) live in the JSON block
`id="i18n"` in `index.html`. After changing that file run
`/usr/bin/python3 build.py` (`--check` only compares); never edit
`nl/index.html` by hand.

## Local preview

Open `index.html` directly in a browser, or serve the folder with any static
server, e.g.:

```zsh
/usr/bin/python3 -m http.server 8000
```

Then visit `http://localhost:8000`.

## Deploying

The site is served by the chiefke app on `https://www.chiefke.com/chieffees/`
(sitebuild in `21_CHIEFKE`, deployed with `chief-deploy.command fees`).
GitHub Pages is off (retired 2026-12-10); there is no `CNAME` and
`fees.chiefke.com` is no longer used. All asset paths are relative.

No CI, no secrets, no server-side code — it's just static files calling
a public API directly from the browser.
