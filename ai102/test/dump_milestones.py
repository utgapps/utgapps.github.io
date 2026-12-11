"""Write every state the class's project passes through, for run.mjs.

  weeks   {"1": {file: text}, ...}          what a student has at each checkpoint
  steps   [{week, label, files}, ...]       what they have after each piece they
                                            type on the way there

Both are replayed out of course_ops.py, so the tests run exactly what is taught.
"""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))          # the ai102 folder above this one
import build
import course

weeks = {str(number): build.state_at(number) for number in range(1, 16)}

steps = []
typed = {name: {} for name in build.FILES}         # file -> block -> its lines so far
for week in course.WEEKS:
    for kind, filename, block, lines in week["ops"]:
        typed[filename][block] = lines
        files = {name: "\n".join(line for part in course.ORDER[name] if part in typed[name]
                                 for line in typed[name][part]) + "\n"
                 for name in build.FILES if typed[name]}
        if kind != "give":
            steps.append({"week": week["n"], "label": f"{filename}:{block}", "files": files})

# The replay above has to land exactly where the build does, or it proves nothing.
for number in range(1, 16):
    last = [step for step in steps if step["week"] == number][-1]["files"]
    assert {name: text.strip() for name, text in last.items()} == \
           {name: text.strip() for name, text in weeks[str(number)].items()}, f"week {number} drifted"

path = os.path.join(HERE, "milestones.json")
with open(path, "w", encoding="utf-8") as out:
    json.dump({"weeks": weeks, "steps": steps}, out)
print(f"wrote {path}: 15 weeks, {len(steps)} steps")
