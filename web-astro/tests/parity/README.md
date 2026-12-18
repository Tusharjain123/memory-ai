# UI + SEO parity checks

Used to prove the Astro site matches the old Next.js site before the swap.

```sh
./shoot.sh http://localhost:8080 shots-old old   # old site (cd ../../../web && npm run build && npm start)
./shoot.sh http://localhost:4321 shots-new new   # this site (npm run build && npm run preview)
python3 diff.py shots-old shots-new diffs         # % of changed pixels per page, red overlays in diffs/
./heads.sh http://localhost:4321 new-heads.txt    # compare with baseline-heads.txt (old site, 2026-12-18)
```

`shoot.sh` takes full-page screenshots of every page in `pages.txt` at 390/768/1440px, dark and light, with reduced motion so animations rest on their final frame.
