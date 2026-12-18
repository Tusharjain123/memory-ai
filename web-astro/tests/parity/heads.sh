#!/bin/bash
# Usage: heads.sh <base-url> <out-file> — dumps SEO-relevant head tags per page.
BASE=$1; OUT=$2; : > "$OUT"
while read -r p; do
  echo "=== $p" >> "$OUT"
  curl -s "$BASE$p" | python3 -c '
import sys,re,html
s=sys.stdin.read()
head=s
for m in re.findall(r"<title>.*?</title>|<meta [^>]*(?:name|property)=\"(?:description|keywords|robots|og:[^\"]*|twitter:[^\"]*)\"[^>]*>|<link [^>]*rel=\"(?:canonical|alternate|icon|apple-touch-icon|manifest)\"[^>]*>",head):
    print(m)
for m in re.findall(r"<script type=\"application/ld\+json\">(.*?)</script>",s,re.S):
    print("JSONLD",m)
' >> "$OUT"
done < "$(dirname "$0")/pages.txt"
