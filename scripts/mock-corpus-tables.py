"""
Hand-run (k-0661): score the PDF importer's question tables against a hand truth, as
`scripts/mock-corpus-score.py` scores questions. Reads the per-file output of
`scripts/mock-corpus.test.ts` (each question's `tables`, `stemShape`, `optionTexts`); the
papers and the truth stay outside the repo (`/root/mock-corpus/analysis/tables-truth.json`).

  python3 -I scripts/mock-corpus-tables.py <truth.json> <after-out> [<before-out>] [--list]

Truth, per file id: {"rel", "kind": "text"|"ocr", "tables": [{n, occ, where, rows, cols, before,
after, mc, statements, last, taccount, pictureOptions, unsure, notes}], "notTables": [{n, what}]}.
`where` is "stem" | "options" | "partN" | "stimulus". For "options" (an MC's options laid out as
a table) `cols` counts the entry columns, not the letter, and `header` says a row of column
heads sits above A. Rows and columns are the table as a teacher would rebuild it in Word: a
cell's wrapped text is one row. A balance sheet (`taccount`) has no one right count; an entry
marked `unsure` is left out. `--list` prints each table that is wrong, before and after.
"""
import json, os, sys
from collections import Counter, defaultdict

args = [a for a in sys.argv[1:] if not a.startswith('--')]
listing = '--list' in sys.argv
truth = json.load(open(args[0]))
outs = args[1:]


def load(out, fid):
    p = os.path.join(out, 'files', f'{fid}.json')
    return json.load(open(p)) if os.path.exists(p) else None


def pick(qs, n, occ):
    found = [q for q in qs if q.get('n') == n]
    return found[occ - 1] if len(found) >= occ else None


def judge(t, d, f_tables=()):
    """Each check for one truth table: True/False."""
    qs = (d or {}).get('questions') or []
    q = pick(qs, t['n'], t.get('occ', 1))
    r = {'found': q is not None}
    if not q:
        return {k: False for k in ('found', 'table', 'whole', 'before', 'after', 'options', 'next', 'right')}
    where = t['where']
    tabs = q.get('tables') or []
    if where == 'stimulus':
        tabs = [x for x in (d.get('stimulusTables') or [])] + tabs
    if where == 'options':
        texts = q.get('optionTexts') or []
        cols = t['cols']
        ok = len(texts) == 4 and all(len([c for c in x.split('\t') if c.strip()]) == cols for x in texts)
        r['table'] = ok
        # the column heads, kept above the options (a one-row table or a line in the stem)
        r['whole'] = ok and (not t.get('header') or any(x['where'] == 'stem' and x['rows'] == 1 and x['cols'] in (cols, cols + 1) for x in tabs) or 'p' in (q.get('stemShape') or ''))
    else:
        mine = [x for x in tabs if x['where'] == where or (where.startswith('part') and x['where'].startswith(where)) or where == 'stimulus']
        if t.get('taccount'):
            # A balance sheet (T-account) has no one right count: one block holding both sides.
            r['table'] = any(x['cols'] in (2, 4) and 2 <= x['rows'] <= 5 for x in mine)
        else:
            r['table'] = any(x['rows'] == t['rows'] and x['cols'] == t['cols'] for x in mine)
        # one block, not split or spilt into lines: exactly one table there, with all its rows
        same_q = sum(1 for x in f_tables if x['n'] == t['n'] and x.get('occ', 1) == t.get('occ', 1) and x['where'] == where)
        r['whole'] = len(mine) == same_q and (t.get('taccount') or any(t['rows'] <= x['rows'] <= t['rows'] + 1 for x in mine))
    shape = (q.get('stemShape') or '').split()
    if where == 'stem':
        ti = next((k for k, s in enumerate(shape) if s.startswith('t')), None)
        r['before'] = (not t.get('before')) or (ti is not None and any(s == 'p' for s in shape[:ti]))
        r['after'] = (not t.get('after')) or (ti is not None and any(s == 'p' for s in shape[ti + 1:]))
    else:
        r['before'] = r['after'] = True
    if t.get('mc', where in ('stem', 'options')):
        # Picture options (letters in the picture) are k-0655's open question, not a table's.
        r['options'] = q['kind'] == 'mc' and q['options'] == 4 and (q['emptyOptions'] == 0 or t.get('pictureOptions')) and q['statements'] == t.get('statements', 0)
    else:
        r['options'] = q['kind'] == 'written'
    r['next'] = t.get('last', False) or any(x.get('n') == t['n'] + 1 for x in qs)
    r['right'] = all(r[k] for k in ('found', 'table', 'whole', 'before', 'after', 'options', 'next'))
    return r


KEYS = ('found', 'table', 'whole', 'before', 'after', 'options', 'next', 'right')
results = []
for out in outs:
    tot = defaultdict(Counter)
    per = {}
    for fid, f in truth.items():
        d = load(out, fid)
        kind = f.get('kind', 'text')
        for t in f['tables']:
            if t.get('unsure'):
                continue  # the checker could not settle it from the page
            j = judge(t, d, f['tables'])
            per[(fid, t['n'], t.get('occ', 1), t['where'])] = j
            for clus in (kind, f'{kind}:{"options" if t["where"] == "options" else "table"}'):
                tot[clus]['n'] += 1
                for k in KEYS:
                    tot[clus][k] += j[k]
        for nt in f.get('notTables') or []:
            if nt.get('n') is None:
                continue
            qs = [q for q in ((d or {}).get('questions') or []) if q.get('n') == nt['n']]
            # Tables the importer made in that question beyond the true ones it matched.
            mine = (qs[0].get('tables') or []) if qs else []
            true_here = [x for x in f['tables'] if x['n'] == nt['n']]
            matched = sum(1 for x in true_here if any(m['rows'] == x['rows'] and m['cols'] == x['cols'] or x.get('taccount') for m in mine))
            ok = bool(qs) and len(mine) - matched <= 0
            tot[f'{kind}:not-table']['n'] += 1
            tot[f'{kind}:not-table']['right'] += ok
            per[(fid, nt['n'], 1, 'NOT:' + nt['what'][:30])] = {k: ok for k in KEYS}
    results.append((out, tot, per))

clusters = sorted({c for _, tot, _ in results for c in tot})
print(f"{'cluster':18} {'n':>4} " + ' '.join(f'{k:>8}' for k in KEYS))
for c in clusters:
    for out, tot, _ in results:
        n = tot[c]['n']
        # A not-table entry has one check: no table made of it.
        cols = ['right'] if c.endswith('not-table') else KEYS
        print(f"{c:18} {n:4} " + ' '.join(f"{100 * tot[c][k] / max(1, n):7.0f}%" if k in cols else f"{'':>8}" for k in KEYS) + f"  {os.path.basename(out.rstrip('/'))}")
if listing and len(results) >= 1:
    last = results[0][2]
    base = results[1][2] if len(results) > 1 else {}
    for key, j in sorted(last.items()):
        b = base.get(key)
        bad = [k for k in KEYS[:-1] if not j[k]]
        was = [k for k in KEYS[:-1] if b and not b[k]]
        if bad or was:
            print(key, 'now:', ','.join(bad) or 'ok', '| before:', ','.join(was) or ('ok' if b else '-'))
