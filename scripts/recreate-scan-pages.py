"""Render every page of each scanned corpus PDF that has saved text recognition (k-0670c).

    python3 -I scripts/recreate-scan-pages.py <corpus root> <ocr root> <out dir>

For each finished OCR folder (`done`, `path.txt`, `pNN.json` with its `dpi`), writes
`<out>/scanpages/<folder>/pNN.png` at that page's dpi, the pixels the recognition read, for
`scripts/recreate-corpus.test.ts` to find and crop the drawings as the desktop import does.
Local only: the corpus and the renders never enter the repo.
"""
import json
import os
import sys

import pymupdf

root, ocr, out = sys.argv[1], sys.argv[2], sys.argv[3]
done = 0
for name in sorted(os.listdir(ocr)):
    folder = os.path.join(ocr, name)
    if not os.path.isdir(folder) or not os.path.exists(os.path.join(folder, "done")):
        continue
    rel = open(os.path.join(folder, "path.txt")).read().strip()
    target = os.path.join(out, "scanpages", name)
    os.makedirs(target, exist_ok=True)
    doc = pymupdf.open(os.path.join(root, rel))
    for f in sorted(os.listdir(folder)):
        if not (f.startswith("p") and f.endswith(".json")):
            continue
        n = int(f[1:-5])
        png = os.path.join(target, f"p{n:02d}.png")
        if os.path.exists(png) or n > doc.page_count:
            continue
        dpi = json.load(open(os.path.join(folder, f))).get("dpi", 200)
        doc[n - 1].get_pixmap(dpi=dpi).save(png)
    done += 1
print(done, "scanned files")
