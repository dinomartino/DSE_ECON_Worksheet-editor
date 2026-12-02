"""Crop each picture `scripts/recreate-corpus.test.ts` listed (k-0670), as the importer crops it.

    python3 -I scripts/recreate-corpus-crop.py <corpus root> <out dir>

Reads `<out>/figures.json`, writes `<out>/png/<id>.png`: the figure's box (PDF points, origin at
the bottom left) with 4 pt of padding, rendered as `src/import/readPdf.ts:cropFigures` does (2x, or
finer for a small figure, up to 4x, until its longer side reaches 768 px: `cropScale`, k-0670c);
and `<out>/page/<id>.jpg`: its whole page, the longer side 1024 px, JPEG at 70 (k-0670b, as
`src/import/pagePicture.ts` keeps it).
Local only: the corpus and the crops never enter the repo.
"""
import json
import os
import sys

import pymupdf

root, out = sys.argv[1], sys.argv[2]
rows = json.load(open(os.path.join(out, "figures.json")))
os.makedirs(os.path.join(out, "png"), exist_ok=True)
os.makedirs(os.path.join(out, "page"), exist_ok=True)
PAGE_SIDE = 1024
docs = {}
for row in rows:
    target = os.path.join(out, "png", row["id"] + ".png")
    whole = os.path.join(out, "page", row["id"] + ".jpg")
    if os.path.exists(target) and os.path.exists(whole):
        continue
    doc = docs.get(row["file"]) or pymupdf.open(os.path.join(root, row["file"]))
    docs[row["file"]] = doc
    page = doc[row["page"] - 1]
    if not os.path.exists(whole):
        scale = PAGE_SIDE / max(page.rect.width, page.rect.height)
        page.get_pixmap(matrix=pymupdf.Matrix(scale, scale)).save(whole, jpg_quality=70)
    if os.path.exists(target):
        continue
    height = page.mediabox.height
    b, pad = row["box"], 4
    clip = pymupdf.Rect(b["x"] - pad, height - (b["y"] + b["h"]) - pad, b["x"] + b["w"] + pad, height - b["y"] + pad)
    clip = clip & page.rect
    # A box off the page (a rotated or cropped page) has nothing to crop.
    if clip.is_empty or clip.width < 2 or clip.height < 2:
        continue
    scale = min(4, max(2, 768 / max(b["w"] + pad * 2, b["h"] + pad * 2)))
    page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), clip=clip).save(target)
print(len(rows), "pictures")
