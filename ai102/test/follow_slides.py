"""Be a student who does exactly what the slides say, and nothing else.

Starts each week from last week's files, types every line a slide shows at the
line number it shows, deletes what it says to delete, and requires:

  - each "this goes just above ..." to name a line that is really in the file,
    once, at that moment
  - each slide's code to match the student's own screen, line numbers included
  - the files at the checkpoint to be that week's working project, exactly

    python follow_slides.py
"""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import build
import course

problems = []
checked = 0


def expect(ok, message):
    global checked
    checked += 1
    if not ok:
        problems.append(message)
        print("  FAIL  " + message)


def follow(week, seen, files):
    number = week["n"]
    given = {(name, block) for kind, name, block, _ in week["ops"] if kind == "give"}
    for name, block in given:
        files[name] = dict(build.blocks_at(number)[name])[block][:]
    typed_to = {}                      # file:first line -> how far down it is typed

    for index, (kind, slide) in enumerate(build.slide_plan(week, seen), start=2):
        here = f"week {number} slide {index}"
        if kind in ("linectx", "block"):
            name, start, lines, marks = slide["file"], slide["start"], slide["lines"], slide["marks"]
            mine = files[name]
            where = slide.get("where", "")
            if "just above" in where:
                anchor = where.split("just above ", 1)[1].rstrip("\u2026")
                found = [n for n, line in enumerate(mine, start=1) if line.strip().startswith(anchor)]
                expect(len(found) == 1, f"{here}: 'just above {anchor}' is in {name} {len(found)} times")
                # A piece that opens with a blank line goes above the gap that is
                # already there, so its first real line lands on the anchor's.
                opens = start + next(n for n, line in enumerate(lines) if line.strip())
                expect(found[:1] == [opens], f"{here}: says just above line {found}, but types at line {opens}")
            elif "the end of" in where:
                expect(start == len(mine) + 1, f"{here}: says the end of {name} (line {len(mine) + 1}), types at {start}")
            elif "the very top" in where or "the first thing" in where:
                expect(start == 1, f"{here}: says the top of {name}, types at {start}")
            for offset, line in enumerate(lines):
                at = start + offset
                if at not in marks or (name, at) in typed_to:
                    continue
                typed_to[(name, at)] = line
                if "You already have this line" in slide.get("note", "") and mine[at - 1].strip() == line.strip():
                    mine[at - 1] = line          # only pushed along, not typed again
                else:
                    mine.insert(at - 1, line)
            expect(mine[start - 1:start - 1 + len(lines)] == lines,
                   f"{here}: the slide does not match the student's {name} from line {start}:\n"
                   f"          slide:   {lines[-3:]}\n          student: {mine[start - 1:start - 1 + len(lines)][-3:]}")
        elif kind == "delete":
            name, at, dropped = slide["file"], slide["at"], slide["dropped"]
            mine = files[name]
            expect(mine[at - 1:at - 1 + len(dropped)] == dropped,
                   f"{here}: says to delete {dropped} at line {at} of {name}, but there it says {mine[at - 1:at - 1 + len(dropped)]}")
            del mine[at - 1:at - 1 + len(dropped)]
        elif kind == "checkpoint":
            for name, text in build.state_at(number).items():
                # Blank lines at the end of a piece are nobody's business.
                wanted = [line for line in text.split("\n") if line.strip()]
                got = [line for line in files[name] if line.strip()]
                expect(got == wanted, f"{here}: following the slides does not make the checkpoint's {name}")
        # The line numbers in later pieces are counted afresh from this state.
        if slide.get("completes"):
            typed_to = {}
    for name, text in build.state_at(number).items():
        files[name] = text.split("\n") if text else []


files = {name: [] for name in build.FILES}
seen = set()
for week in course.WEEKS:
    follow(week, seen, files)
print(f"\n{checked} checks on the slides, {len(problems)} failed")
sys.exit(1 if problems else 0)
