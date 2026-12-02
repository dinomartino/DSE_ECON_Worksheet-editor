"""Crop each picture `scripts/recreate-corpus.test.ts` listed (k-0670), as the importer crops it.

    python3 -I scripts/recreate-corpus-crop.py <corpus root> <out dir>

Reads `<out>/figures.json`, writes `<out>/png/<id>.png`: the figure's box (PDF points, origin at
the bottom left) with 4 pt of padding, rendered at 2x, like `src/import/readPdf.ts:cropFigures`.
Local only: the corpus and the crops never enter the repo.
"""
import json
import os
import sys

import pymupdf

root, out = sys.argv[1], sys.argv[2]
rows = json.load(open(os.path.join(out, "figures.json")))
os.makedirs(os.path.join(out, "png"), exist_ok=True)
docs = {}
for row in rows:
    target = os.path.join(out, "png", row["id"] + ".png")
    if os.path.exists(target):
        continue
    doc = docs.get(row["file"]) or pymupdf.open(os.path.join(root, row["file"]))
    docs[row["file"]] = doc
    page = doc[row["page"] - 1]
    height = page.mediabox.height
    b, pad = row["box"], 4
    clip = pymupdf.Rect(b["x"] - pad, height - (b["y"] + b["h"]) - pad, b["x"] + b["w"] + pad, height - b["y"] + pad)
    clip = clip & page.rect
    # A box off the page (a rotated or cropped page) has nothing to crop.
    if clip.is_empty or clip.width < 2 or clip.height < 2:
        continue
    page.get_pixmap(matrix=pymupdf.Matrix(2, 2), clip=clip).save(target)
print(len(rows), "pictures")
