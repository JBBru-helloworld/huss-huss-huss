# Huss Huss Huss

A webcam toy: slash your arm down, hear a *huss*. Hand tracking runs in your browser — your camera never leaves your device.

Live at https://huss.jbbru.com

## Run locally

```sh
npm install
npm run vendor   # copies MediaPipe wasm + model into public/vendor
npm run dev      # wrangler dev → http://localhost:8787
npm test
```

## Deploy

```sh
npx wrangler login
npm run deploy   # serves ./public at huss.jbbru.com
```

## Tuning

Slash thresholds live in `public/src/slash.js` (`DEFAULTS`). Press `D` on the page for a live debug readout; the sensitivity slider scales drop and speed together.
