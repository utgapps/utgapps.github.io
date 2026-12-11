"""The words a lesson is written in. Same shapes as ai101/course.py."""

from course_ops import OPS


def TALK(at, title, *body, ask=None):
    """A stretch of talking, demonstrating or arguing. No typing."""
    return {"kind": "talk", "at": at, "title": title, "body": list(body), "ask": ask}


def STEP(filename, block, title, notes, at=None, ask=None):
    """A stretch of typing. One note per piece of at most six typed lines;
    build.py says how many pieces there are if you guess wrong."""
    return {"kind": "step", "at": at, "file": filename, "block": block,
            "title": title, "notes": notes, "ask": ask}


def S(title, *bullets, sub="", code=None, vis=None, given=None):
    """One slide. code = the blocks typed after it; given = pasted files."""
    slide = {"title": title, "sub": sub, "bullets": list(bullets)}
    for key, value in (("code", code), ("vis", vis), ("given", given)):
        if value:
            slide[key] = value
    return slide


def CHECK(title, say):
    """A run-it-and-match slide. Goes after the week's last code."""
    return {"title": title, "checkpoint": True, "say": say}


def week(n, title, big_idea, words, can, flow, errors, recap, homework, bonus, slides):
    return {"n": n, "title": title, "big_idea": big_idea, "new_concepts": words,
            "objectives": can, "ops": OPS[n], "flow": flow, "errors": errors,
            "recap": recap, "homework": homework, "bonus": bonus, "slides": slides}
