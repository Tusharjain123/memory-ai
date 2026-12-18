"""Pixel-diff old vs new screenshots. Usage: python3 diff.py shots-old shots-new out-dir"""
import sys, os
from PIL import Image, ImageChops
import numpy as np
old, new, out = sys.argv[1:4]
os.makedirs(out, exist_ok=True)
rows = []
for name in sorted(os.listdir(old)):
    a = Image.open(os.path.join(old, name)).convert("RGB")
    p = os.path.join(new, name)
    if not os.path.exists(p):
        rows.append((1.0, name, "MISSING")); continue
    b = Image.open(p).convert("RGB")
    note = "" if a.size == b.size else f"size {a.size} vs {b.size}"
    h = max(a.height, b.height); w = max(a.width, b.width)
    A = Image.new("RGB", (w, h), (255, 0, 255)); A.paste(a)
    B = Image.new("RGB", (w, h), (255, 0, 255)); B.paste(b)
    d = np.asarray(ImageChops.difference(A, B)).max(axis=2)
    mask = d > 24
    ratio = mask.mean()
    if ratio > 0:
        ys = np.where(mask.any(axis=1))[0]
        note += f" rows {ys.min()}-{ys.max()}"
        vis = np.asarray(B).copy(); vis[mask] = [255, 0, 0]
        Image.fromarray(vis).save(os.path.join(out, name))
    rows.append((ratio, name, note))
for ratio, name, note in sorted(rows, reverse=True):
    print(f"{ratio*100:7.3f}%  {name}  {note}")
