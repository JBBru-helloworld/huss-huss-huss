#!/bin/sh
# Copies the MediaPipe runtime and hand model into public/vendor so the site never depends on a CDN.
set -e
cd "$(dirname "$0")/.."
OUT=public/vendor/mediapipe
mkdir -p "$OUT/wasm"
cp node_modules/@mediapipe/tasks-vision/vision_bundle.mjs "$OUT/vision_bundle.mjs"
cp node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm "$OUT/wasm/"
if [ ! -f "$OUT/hand_landmarker.task" ]; then
  curl -fsSL -o "$OUT/hand_landmarker.task" \
    https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task
fi
ls -la "$OUT" "$OUT/wasm"
