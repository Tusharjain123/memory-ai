#!/bin/bash
# Usage: shoot.sh <base-url> <out-dir> [session]
# Full-page screenshots of every page at 3 widths x 2 themes, reduced motion on.
BASE=$1; OUT=$2; S=${3:-parity}
mkdir -p "$OUT"
AB="agent-browser --session $S"
$AB open "$BASE/" >/dev/null
for theme in dark light; do
  $AB eval "localStorage.setItem('theme','$theme')" >/dev/null
  $AB set media dark reduced-motion >/dev/null
  for w in 390 768 1440; do
    $AB set viewport $w 900 >/dev/null
    while read -r p; do
      name=$(echo "$p" | sed 's#^/$#home#; s#^/##; s#/#_#g')
      $AB open "$BASE$p" >/dev/null
      $AB wait 1200 >/dev/null
      # Scroll through so lazy/reveal content settles, then back to top.
      $AB eval "(async()=>{for(let y=0;y<document.body.scrollHeight;y+=600){scrollTo(0,y);await new Promise(r=>setTimeout(r,60))}scrollTo(0,0)})()" >/dev/null
      $AB wait 800 >/dev/null
      $AB screenshot --full "$OUT/${name}__${w}__${theme}.png" >/dev/null
    done < "$(dirname "$0")/pages.txt"
  done
done
$AB close >/dev/null
