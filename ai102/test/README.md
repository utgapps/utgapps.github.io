# AI102 tests

Proves that every week's code **works at its checkpoint**, and that a student who
types exactly what the slides show ends up with exactly that code.

```bash
cd ai102/test
npm install                   # only jsdom; AI101's copy is used if there is one
python dump_milestones.py     # replay the fifteen weeks out of course_ops.py
node run.mjs                  # open every week in a pretend browser and play it
python follow_slides.py       # type what the slides say, and nothing else
node mutate.mjs               # break one line at a time (about ten minutes)
python build_guards.py        # break the course, and require the build to refuse
```

Run all of it after any change to the course.

## The stand-in AI

`harness.mjs` answers in the shapes the school gateway uses and keeps every
request. So the checks look at what was *sent*, and at the grey facts and the
panel. They never look at the wording of a story, because only the code decides
what is true.

It is stricter than it looks. It refuses a message list over 4000 characters, as
the gateway does, and it answers `null` where the gateway answers `null`.

## What these do NOT cover

- **Whether the real AI picks the right tool.** It is a small, fast model and it
  does not always. `tool_choice: "required"` is only a suggestion to it. Two bugs
  got past every check here and were found only by playing whole games against the
  real gateway: the catch-all tool stealing *unlock the door with the key*, and
  the AI announcing that a locked door was open. If you reword a tool, or the
  school changes its model, play it for real, several times.
- Where the page puts things. Only that a story line is not drawn as a box.
- Whether a thirteen-year-old can follow it.
