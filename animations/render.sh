#!/usr/bin/env bash
# Regenera las animaciones de la app en static/demon/.
set -euo pipefail
cd "$(dirname "$0")"
OUT="$PWD/../static/demon"
(cd remotion && npm install --no-fund --no-audit && npx remotion render src/index.ts Intro "$OUT/intro.webm" --codec=vp9 --muted)
cp "$OUT/demon.js" hyperframes/demon.js
(cd hyperframes && npx --yes hyperframes@0.9.67 lint && npx --yes hyperframes@0.9.67 render --format webm --output "$OUT/summon.webm")
