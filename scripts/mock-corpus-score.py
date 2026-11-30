"""Score a mock-corpus run (k-0655), local only. Run with `python3 -I`.

    python3 -I scripts/mock-corpus-score.py <corpus-root> <out> [<baseline-out>] [--catalogue <json>] [--truth <json>] [--ocr <dir>]

Reads `<out>/files/*.json` (written by `scripts/mock-corpus.test.ts`) and, for each PDF,
counts the paper's own question numbers independently of the importer (PyMuPDF text lines
that start with a number, the longest run 1..N with at most two gaps). Prints a per-cluster
table (Markdown) and writes `<out>/scores.json`. No question text is printed.

`--ocr`: the OCR folders the run read scans from; a scan's own count then comes from the OCR's lines.
`--truth`: hand counts by file id or relative path ({"questions", "mc", "mcText", "keys"}); they replace
the estimate where given, and a file whose hand count is 0 questions (not a paper) leaves the paper rows.

Clusters: P1 (multiple choice) / P2 (written) / answers, by language and text vs scan,
from the catalogue when given, else guessed from the file name and what was read.
"""

import json
import os
import re
import sys
import unicodedata

import pymupdf  # noqa: E402

FULLWIDTH = str.maketrans("０１２３４５６７８９．（）", "0123456789.()")
LABEL = re.compile(r"^\s*(?:Q\.?\s*|第\s*)?(\d{1,2})\s*(?:[.)、．題]|\s{1,}|$)")
CJK = re.compile(r"[㐀-鿿]")


def line_starts(path):
    """Every text line's start, in PyMuPDF's block order (columns come out as blocks)."""
    out = []
    try:
        doc = pymupdf.open(path)
    except Exception:
        return None, 0, 0
    chars = 0
    cjk = 0
    for page in doc:
        d = page.get_text("dict")
        h = page.rect.height or 842
        for b in d.get("blocks", []):
            for ln in b.get("lines", []):
                text = "".join(s.get("text", "") for s in ln.get("spans", []))
                y0, y1 = ln["bbox"][1], ln["bbox"][3]
                # Page numbers sit alone in the top and bottom bands.
                if (y1 < h * 0.07 or y0 > h * 0.92) and re.match(r"^\s*(?:page\s*)?[-–(]?\s*\d{1,3}\s*[-–)]?\s*(?:of\s*\d+)?\s*$", text, re.I):
                    chars += len(text.strip())
                    continue
                chars += len(text.strip())
                cjk += len(CJK.findall(text))
                text = unicodedata.normalize("NFKC", text).translate(FULLWIDTH)
                if text.strip():
                    out.append(text)
    pages = len(doc)
    doc.close()
    return out, chars / max(pages, 1), cjk / max(chars, 1)


def ocr_starts(folder):
    out = []
    for f in sorted(os.listdir(folder)):
        if not re.match(r"^p\d+\.json$", f):
            continue
        page = json.load(open(os.path.join(folder, f)))
        h = page.get("height") or 1
        rows = []
        for ln in page.get("lines", []):
            box = ln.get("box") or [[0, 0]] * 4
            x, y = min(p[0] for p in box), min(p[1] for p in box)
            text = unicodedata.normalize("NFKC", ln.get("text", "")).translate(FULLWIDTH)
            if (y < h * 0.05 or y > h * 0.95) and re.match(r"^\s*[-–(]?\s*\d{1,3}\s*[-–)]?\s*$", text):
                continue
            rows.append((y, x, text))
        out.extend(t for _, _, t in sorted(rows))
    return out


def expected_count(starts):
    nums = set()
    for t in starts:
        m = LABEL.match(t)
        if m:
            n = int(m.group(1))
            if 1 <= n <= 80:
                nums.add(n)
    best = 0
    for n in range(1, 81):
        missing = sum(1 for k in range(1, n + 1) if k not in nums)
        if n in nums and missing <= 2:
            best = n
    return best


ANSWER_NAME = re.compile(r"((?<![a-z])ans(?![a-z])|answer|(?<![a-z])key(?![a-z])|solution|(?<![a-z])ms(?![a-z])|marking|scheme|suggest|答案|評卷|評分|題解)", re.I)
P1_NAME = re.compile(r"(p(aper)?[\s_-]*1\b|paper\s*i\b|\bmc\b|\bmcq\b|卷一|_p1|-p1|m1)", re.I)
P2_NAME = re.compile(r"(p(aper)?[\s_-]*2\b|paper\s*ii\b|卷二|_p2|-p2)", re.I)


def cluster_of(rel, row, cat, ex):
    c = cat.get(rel, {})
    name = os.path.basename(rel)
    role = c.get("role")
    if role in (None, "unknown"):
        cls = (row.get("classify") or {}).get("role")
        role = "answer" if ANSWER_NAME.search(name) or cls == "answers" else "question"
    if role in ("answer", "scheme", "mixed"):
        role = "answers"
    elif role == "answer_sheet":
        role = "question"
    paper = c.get("paper")
    if not paper:
        paper = "P1" if P1_NAME.search(name) else "P2" if P2_NAME.search(name) else None
    if not paper and row.get("questions"):
        mc = sum(1 for q in row["questions"] if q["kind"] == "mc")
        paper = "P1" if mc > len(row["questions"]) / 2 else "P2"
    lang = c.get("language") or ("zh" if ex["cjk"] > 0.5 else "en")
    kind = "scan" if row.get("kind") == "scan" or ex["cpp"] < 60 else "text"
    if role == "answers":
        return f"answers/{kind}"
    return f"{paper or 'P?'}/{lang}/{kind}"


def score_file(row, n, truth=None):
    truth = truth or {}
    if truth.get("questions") is not None:
        n = truth["questions"]
    qs = row.get("questions") or []
    # Questions found: distinct numbers, at most the paper's count (a section may start at 9);
    # anything more the importer made counts against it as extra.
    numbered = {q["n"] for q in qs if q.get("n") is not None}
    mc4 = {q["n"] for q in qs if q["kind"] == "mc" and q["options"] == 4 and q["emptyOptions"] == 0 and q.get("n") is not None}
    numbered = set(sorted(numbered)[: n or 0])
    mc4 = mc4 & numbered
    sheet = row.get("sheet") or {}
    return {
        "expected": n,
        "mcExpected": truth.get("mcText", truth.get("mc", n)),
        "keysTrue": truth.get("keys"),
        "keys": sheet.get("keys", 0),
        "got": len(qs),
        "found": len(numbered),
        "extra": max(0, len(qs) - len(numbered)),
        "mc4": len(mc4),
        "mc": sum(1 for q in qs if q["kind"] == "mc"),
        "stmts": sum(1 for q in qs if q["statements"] > 0),
        "parts": sum(1 for q in qs if q["parts"] > 0),
    }


def main(argv):
    args = [a for a in argv if not a.startswith("--")]
    cat_path = None
    if "--catalogue" in argv:
        cat_path = argv[argv.index("--catalogue") + 1]
        args = [a for a in args if a != cat_path]
    truth = {}
    if "--truth" in argv:
        tp = argv[argv.index("--truth") + 1]
        args = [a for a in args if a != tp]
        truth = json.load(open(tp))
    root, out = args[0], args[1]
    base = args[2] if len(args) > 2 else None
    cat = {}
    if cat_path and os.path.exists(cat_path):
        for c in json.load(open(cat_path)):
            cat[c["path"].removeprefix("raw/")] = c
    ocr_dirs = {}
    if "--ocr" in argv:
        od = argv[argv.index("--ocr") + 1]
        args = [a for a in args if a != od]
        for d in os.listdir(od):
            pt = os.path.join(od, d, "path.txt")
            if os.path.exists(pt) and os.path.exists(os.path.join(od, d, "done")):
                ocr_dirs[open(pt).read().strip()] = os.path.join(od, d)
    cache_path = os.path.join(os.path.dirname(out.rstrip("/")), "expected-cache.json")
    cache = json.load(open(cache_path)) if os.path.exists(cache_path) else {}
    rows = {}
    for f in sorted(os.listdir(os.path.join(out, "files"))):
        if f.endswith(".json"):
            r = json.load(open(os.path.join(out, "files", f)))
            rows[r["rel"]] = r
    brows = {}
    if base:
        for f in os.listdir(os.path.join(base, "files")):
            if f.endswith(".json"):
                r = json.load(open(os.path.join(base, "files", f)))
                brows[r["rel"]] = r
    scores = {}
    for rel, row in rows.items():
        if rel not in cache:
            starts, cpp, cjk = line_starts(os.path.join(root, rel))
            n = expected_count(starts) if starts else 0
            if cpp < 60 and rel in ocr_dirs:
                # A scan: the same count over the OCR's own lines (page by page, top down), not the importer's.
                n = expected_count(ocr_starts(ocr_dirs[rel]))
            cache[rel] = {"n": n, "cpp": cpp, "cjk": cjk}
        ex = cache[rel]
        cl = cluster_of(rel, row, cat, ex)
        t = truth.get(row["id"]) or truth.get(rel)
        if t and t.get("questions") == 0 and not cl.startswith("answers"):
            cl = "not a paper"
        s = score_file(row, ex["n"], t)
        s["cluster"] = cl
        s["status"] = row["status"]
        s["checked"] = bool(t)
        if rel in brows:
            s["before"] = score_file(brows[rel], ex["n"], t)
        scores[rel] = s
    json.dump(cache, open(cache_path, "w"))
    json.dump(scores, open(os.path.join(out, "scores.json"), "w"), indent=1)

    clusters = {}
    for rel, s in scores.items():
        clusters.setdefault(s["cluster"], []).append(s)

    def pct(a, b):
        return f"{100 * a / b:.0f}%" if b else "–"

    def acc(ss, key):
        # Questions found in order over max(expected, got): extra questions cost as much as missing ones.
        num = sum(x[key]["found"] for x in ss)
        den = sum(max(x[key]["expected"], x[key]["got"]) for x in ss)
        return num, den

    def side(s, which):
        return s if which == "after" else s.get("before", s)

    def mc_acc(ss, which):
        num = sum(min(side(x, which)["mc4"], x["mcExpected"]) for x in ss)
        den = sum(x["mcExpected"] for x in ss)
        return num, den

    def key_acc(ss, which):
        rows = [x for x in ss if x["keysTrue"]]
        num = sum(min(side(x, which)["keys"], x["keysTrue"]) for x in rows)
        den = sum(max(side(x, which)["keys"], x["keysTrue"]) for x in rows)
        return num, den, len(rows)

    print("| Cluster | Files (hand-checked) | Expected Qs | Questions right (before → after) | Complete MC, 4 text options (before → after) |")
    print("|---|---:|---:|---|---|")
    for cl in sorted(clusters):
        ss = clusters[cl]
        if cl.startswith("answers") or cl == "not a paper":
            continue
        for x in ss:
            x["after"] = x
        exp = sum(x["expected"] for x in ss)
        an, ad = acc([{"k": x} for x in ss], "k")
        if base:
            bn, bd = acc([{"k": x.get("before", x)} for x in ss], "k")
            q_cell = f"{pct(bn, bd)} → {pct(an, ad)}"
        else:
            q_cell = pct(an, ad)
        m_cell = "–"
        if cl.startswith("P1"):
            mn, md = mc_acc(ss, "after")
            m_cell = (f"{pct(*mc_acc(ss, 'before'))} → " if base else "") + pct(mn, md)
        print(f"| {cl} | {len(ss)} ({sum(1 for x in ss if x['checked'])}) | {exp} | {q_cell} | {m_cell} |")
    print()
    print("| Answer files | Files with a hand key count | MC keys right (before → after) |")
    print("|---|---:|---|")
    for cl in sorted(clusters):
        if not cl.startswith("answers"):
            continue
        ss = clusters[cl]
        an, ad, n = key_acc(ss, "after")
        cell = (f"{pct(*key_acc(ss, 'before')[:2])} → " if base else "") + pct(an, ad)
        print(f"| {cl} | {n} | {cell} |")
    nap = clusters.get("not a paper", [])
    if nap:
        print(f"\nNot a question paper (hand check): {len(nap)} files, left out of the rows above.")


if __name__ == "__main__":
    main(sys.argv[1:])
