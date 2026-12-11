"""Write src/test/coverage/skill-scoped.json from the coverage skill's own code (k-0689).

The editor's topic-scoped coverage report must count exactly as the skill's `--scope` does
(dse-econ-skills: skills/dse-econ-coverage/dsecov.py `build_report(..., scope=...)`). This
runs the skill on three of its editor cases with three scopes and freezes what it says;
`src/coverage/coverage.test.ts` builds the same reports in the editor and compares.

    python3 -I scripts/emit-skill-scoped-coverage.py [<dse-econ-skills checkout>]

Read only: it imports the skill, never writes there. Re-run only when the skill's scoped
rule changes on purpose; never to make the editor's test pass.
"""
import json
import sys
from pathlib import Path

repo = Path(sys.argv[1] if len(sys.argv) > 1 else "/home/workspace/dse-econ-skills")
skill = repo / "skills" / "dse-econ-coverage"
sys.path.insert(0, str(skill))
import dsecov  # noqa: E402

syl = dsecov.load_syllabus()
cases = {c["name"]: c for c in json.loads((skill / "tests" / "fixtures" / "editor-cases.json").read_text(encoding="utf-8"))["cases"]}
PLAN = [
    ("one-paper", "A-E"),
    ("electives-auto", "compulsory,-J"),
    ("set-combined", "C.ped,C.pes,EL1"),
]
out = {"note": "Written by scripts/emit-skill-scoped-coverage.py from the coverage skill's dsecov.build_report. Never edit by hand.", "cases": []}
for name, spec in PLAN:
    case = cases[name]
    _, scope = dsecov.parse_scope(spec, syl)
    report = dsecov.build_report(case["results"], case["sent"], syl, "auto", scope)
    out["cases"].append({"name": name, "spec": spec, "scope": sorted(scope), "results": case["results"], "sent": case["sent"], "report": report})
dest = Path(__file__).resolve().parent.parent / "src" / "test" / "coverage" / "skill-scoped.json"
dest.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print(f"wrote {dest} ({len(out['cases'])} cases)")
