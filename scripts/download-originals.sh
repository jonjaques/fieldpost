#!/usr/bin/env bash
# Download the lossless full-resolution masters for the Roman first-images
# release from NASA's asset server into data/originals/<key>/.
#
# Resumable: rerun after an interruption and curl continues each partial file.
# The Milky Way core is only published as a TIFF at 50% scale. Its 100% pixels
# exist only as Deep Zoom tiles, which scripts/mirror-dzi.ts fetches.
#
# Usage: scripts/download-originals.sh [key ...]   (default: all six)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/data/originals"
BASE="https://assets.science.nasa.gov/content/dam/science/missions/rst/releases/2026/12"
PARALLEL="${PARALLEL:-3}"

# key | asset id | rendition | expected bytes
SOURCES="
fornax|STScI-01M90ZZTSTZEH4SZN6SVCJZVN4|Full-Res-For-Print.tif|1134078538
abell|STScI-01M8YEM6DKGDVYNZAXYC0F3DBX|Full-Res-For-Print.tif|1953021750
carina|STScI-01M9127D0NP9VQR3GVYXKY7AYM|Full-Res-For-Print.tif|2229179222
lmc|STScI-01M912A0QA0JKBN3A99GAVHWZQ|Full-Res-For-Print.tif|2835509388
orion|STScI-01M912197P56F57W76FA1F75HH|Full-Res-For-Print.tif|5021126673
mwcore|STScI-01M91239P2E7R443PXVB8R7Y3H|50-Full-Res-For-Print.tif|6431889220
"

fetch_one() {
  local key="$1" id="$2" rendition="$3" expected="$4"
  local dir="$DEST/$key" out="$DEST/$key/$rendition"
  mkdir -p "$dir"
  # wc, not stat, for the size: stat's flags differ between BSD and GNU.
  local have=0
  [ -f "$out" ] && have=$(wc -c < "$out" | tr -d '[:space:]')
  if [ "$have" = "$expected" ]; then
    echo "[$key] already complete ($expected bytes)"
    return 0
  fi
  echo "[$key] downloading $rendition (have $have of $expected bytes)"
  curl --fail --location --silent --show-error \
    --continue-at - --retry 8 --retry-delay 5 --retry-all-errors \
    --user-agent "roman-viewer-mirror/0.1" \
    --output "$out" \
    "$BASE/$id.jpg/jcr:content/renditions/$rendition"
  have=$(wc -c < "$out" | tr -d '[:space:]')
  if [ "$have" != "$expected" ]; then
    echo "[$key] SIZE MISMATCH: got $have, expected $expected" >&2
    return 1
  fi
  echo "[$key] done ($have bytes)"
}
export -f fetch_one
export DEST BASE

wanted="$*"
echo "$SOURCES" | while IFS='|' read -r key id rendition expected; do
  [ -z "$key" ] && continue
  if [ -n "$wanted" ] && ! echo " $wanted " | grep -q " $key "; then continue; fi
  printf '%s\0%s\0%s\0%s\0' "$key" "$id" "$rendition" "$expected"
done | xargs -0 -n 4 -P "$PARALLEL" bash -c 'fetch_one "$@"' _

echo "all requested downloads finished"
