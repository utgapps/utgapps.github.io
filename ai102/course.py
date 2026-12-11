"""AI102 - The Game Master. Fifteen weeks building one text adventure.

The course is split up so that each file stays readable:

  course_ops.py      the code students type, week by week, with its line notes
  lessons_*.py       what is said, shown and set each week
  course.py          this file: the words on the cover, the quizzes, and the
                     explainer slides shown the first time an idea turns up
  starter/           style.css and world.js, pasted in ready-made in week 1
  build.py           turns all of it into pages, decks and milestones

Never edit the generated HTML. Change these and run:  python build.py
"""

import re

import lessons_1_5
import lessons_6_10
import lessons_11_15
from course_ops import CSS, HTML, JS, LINE_NOTES, ORDER, WORLD  # noqa: F401 (build.py reads these)

WEEKS = lessons_1_5.LESSONS + lessons_6_10.LESSONS + lessons_11_15.LESSONS
EXPANDED_WEEKS = set(range(1, 16))
DELETE_NOTES = {}

COURSE_TITLE = "AI102 · The Game Master"
COURSE_BLURB = (
    "Fifteen weeks building a text adventure where you can type anything at all, and an AI "
    "tells the story. You will learn how to let an AI do things, how to stop it cheating, "
    "and why your code, and never the AI, decides what is true."
)
PROJECT_BLURB = (
    "The Lamp on Gull Rock: a game about an island with a dark lighthouse. It has places to "
    "walk to, things to take, dice to roll, people who remember you, a shop, a referee, and "
    "an ending. It all lives in one data file, so by week 15 it is a game about your own world "
    "instead. Plain HTML, CSS and JavaScript - no libraries."
)

INDEX_NOTE = """
<p><strong>Do AI101 first.</strong> You already need to know what a system message is, what
<code>fetch</code> does, and what an API key is for.</p>
<p><strong>The school AI only answers on the school network.</strong> At home or on a phone, your
game will still start, but nobody will tell the story. That is expected - it is not a bug in
your code.</p>
"""

DISCLAIMER = """
<p><strong>The school AI only answers on the school network.</strong> The address in
<code>AI_BASE</code> is a machine in this building. At home, requests to it fail to connect.
That is expected, and it is not a bug in anybody's code. The homework in this book is written so
that none of it needs the AI.</p>

<p><strong>Forty requests a minute.</strong> Each student key allows forty. From week 8 a single
turn of the game uses three or four of them, and by week 14 it can use five. Playing at a normal
speed never gets near the limit. Holding down Enter does. Your code handles it: it waits as long
as it is told to, and tries once more.</p>

<p><strong>Everything here is written to the OpenAI standard.</strong> The tools, the agent loop
and the JSON you write in this course are the same ones a real product uses.</p>

<p><strong>One honest warning.</strong> A key written into a web page can be read by anyone who
opens that page. That is fine for a class key on a school network, with a request limit and no
bill attached. It is <em>not</em> fine for a key of your own with a card behind it.</p>
"""

TEACHER_PREAMBLE = """
<p><strong>Everyone should have done AI101.</strong> This course assumes a system message,
<code>fetch</code>, <code>await</code>, an array of messages, and reading the Console. It does not
teach them again beyond one reminder slide each.</p>
<p><strong>Where students write code.</strong> The browser editor at
<a href="../classroom/">/classroom/</a>. They make one new <em>HTML / CSS / JavaScript</em> project
in week 1 and keep it for all fifteen weeks.</p>
<p><strong>Two files are pasted, not typed.</strong> <code>style.css</code> and
<code>world.js</code> are on the <a href="week-01.html">week 1 page</a> with Copy buttons. Nothing
in <code>style.css</code> is taught. Students change <code>world.js</code> all term, and in week
15 they replace it with a world of their own.</p>
<p><strong>One idea runs through the whole course.</strong> The AI tells the story, and the code
decides what is true. When a student asks why something works the way it does, that sentence is
nearly always the answer.</p>
<p><strong>Keys are per student.</strong> Use the same slips as AI101. This matters more here than
it did there: two students sharing a key share forty requests a minute, and from week 8 a turn
uses three or four.</p>
<p><strong>The first thing to say is still "what does the Console say?"</strong> The second thing,
from week 5 on, is "what do the facts say?" The plain lines are the truth. The story is only
the story.</p>
<p><strong>Your own copy to demo.</strong> In the classroom, open the <em>Course</em>
panel, pick the week under <em>Weeks</em>, and press <em>Copy to my projects</em>. Put your own
key in <code>script.js</code>, and play it once before the lesson.</p>
<p><strong>Pacing.</strong> Most weeks are 20 to 40 new lines. If a week runs long, drop the
bonus; nothing later depends on any of them. Weeks 13, 14 and 15 are short on purpose, to leave
room for playing, attacking and showing off.</p>
"""


# ==========================================================================
# Explainer slides. The first time an idea turns up in the code students type,
# one slide says what it is. AI101 ideas get a one-slide reminder; everything
# else is new in this course.
# ==========================================================================

_HTML_IDEAS = [
    ("html:tag", r"<[a-z]"),
    ("html:id", r'\bid="'),
    ("html:aside", r"<aside"),
    ("html:ul", r"<ul"),
    ("html:footer", r"<footer"),
]

_JS_IDEAS = [
    ("js:call", r"console\.log\("),
    ("js:dot", r"WORLD\.places"),
    ("js:objectkeys", r"Object\.keys"),
    ("js:const", r"^\s*const\b"),
    ("js:getelement", r"getElementById"),
    ("js:function", r"^(async )?function "),
    ("js:return", r"^\s*return\b"),
    ("js:lookup", r"\w\[(?!\d)[\w.]+\]"),
    ("js:object", r"= \{$"),
    ("js:let", r"^\s*let\b"),
    ("js:pluseq", r"\+= "),
    ("js:join", r"\.join\("),
    ("js:default", r"\|\| ('|\[|\{|5)"),
    ("js:if", r"\bif \("),
    ("js:not", r"\(!\w"),
    ("js:lower", r"toLowerCase"),
    ("js:split", r"\.split\("),
    ("js:async", r"\basync function"),
    ("js:await", r"\bawait "),
    ("js:forof", r"\bfor \(const \w+ of"),
    ("js:listener", r"addEventListener"),
    ("js:spread", r"\[\.\.\.|, \.\.\."),
    ("js:map", r"\.map\("),
    ("js:push", r"\.push\("),
    ("js:find", r"\.find\("),
    ("js:includes", r"\.includes\("),
    ("js:splice", r"\.splice\("),
    ("js:fetch", r"\bfetch\("),
    ("js:stringify", r"JSON\.stringify"),
    ("js:throw", r"\bthrow "),
    ("js:newline", r"'\\n"),
    ("js:temperature", r"temperature: 0\.8"),
    ("js:or", r"\|\| sendButton"),
    ("js:try", r"\btry \{"),
    ("js:indexof", r"text\.indexOf"),
    ("js:parse", r"JSON\.parse"),
    ("js:null", r"return null"),
    ("js:typeof", r"\btypeof "),
    ("js:isarray", r"Array\.isArray"),
    ("js:slice", r"\.slice\("),
    ("js:enum", r"\benum: "),
    ("js:toolcalls", r"reply\.tool_calls"),
    ("js:toolchoice", r"tool_choice: 'required'"),
    ("js:forcount", r"\bfor \(let "),
    ("js:ternary", r" \? "),
    ("js:and", r"&&"),
    ("js:break", r"\bbreak;"),
    ("js:continue", r"\bcontinue;"),
    ("js:callid", r"tool_call_id"),
    ("js:429", r"=== 429"),
    ("js:timeout", r"setTimeout"),
    ("js:minuseq", r"-= "),
    ("js:random", r"Math\.random"),
    ("js:sort", r"\.sort\("),
]


def line_concepts(filename, line):
    """Keys of the ideas on one line, in the order to explain them. Only a key's
    first appearance in the whole course gets a slide."""
    ideas = {HTML: _HTML_IDEAS, JS: _JS_IDEAS}.get(filename, [])
    if line.strip().startswith("//"):
        return []
    return [key for key, pattern in ideas if re.search(pattern, line)]


# key -> (html | js, title, [what it is], example)
CONCEPTS = {
    "html:tag": ("html", "Reminder: a tag",
                 ["A tag names a piece of the page: it opens, holds something, and closes.",
                  "Tags go inside tags. That is all a page is."], "<h1>Gull Rock</h1>"),
    "html:id": ("html", "Reminder: an id",
                ["An id is a name tag for one thing on the page.",
                 "Your code uses it to find that thing again."], 'id="story"'),
    "html:aside": ("html", "The <aside> tag",
                   ["A box for something beside the main thing.",
                    "Ours is the truth panel."], '<aside class="panel"> ... </aside>'),
    "html:ul": ("html", "The <ul> tag",
                ["ul is short for unordered list: a list with no numbers.",
                 "Each thing in it goes in an <li>. Your code makes those."], '<ul id="goals"></ul>'),
    "html:footer": ("html", "The <footer> tag",
                    ["The strip along the bottom of a page."], "<footer> ... </footer>"),

    "js:call": ("js", "Reminder: calling a function",
                ["Its name, then round brackets. What it needs goes inside.",
                 "This one prints to the Console."], "console.log('hello');"),
    "js:dot": ("js", "Reminder: the dot",
               ["A dot goes inside something, and fetches what has that name.",
                "Read it as 'the places, in the world'."], "WORLD.places"),
    "js:objectkeys": ("js", "Object.keys( )",
                      ["Gives you a list of every label in an object.",
                       "Give it the places, and you get their names."],
                      "Object.keys({ cave: 1, cliff: 2 })  gives  ['cave', 'cliff']"),
    "js:const": ("js", "Reminder: const",
                 ["Makes a label for something, so you can use it again.",
                  "const means the label never moves to anything else."], "const first = 'beach';"),
    "js:getelement": ("js", "Reminder: getElementById",
                      ["Finds one thing on the page by its id."],
                      "document.getElementById('story')"),
    "js:function": ("js", "Reminder: writing a function",
                    ["Some instructions, with a name.",
                     "The words in round brackets are what it needs to be told.",
                     "Nothing inside runs until somebody calls it."],
                    "function addLine(who, text) { ... }"),
    "js:return": ("js", "Reminder: return",
                  ["Hands an answer back to whoever called the function.",
                   "The function stops right there."], "return line;"),
    "js:lookup": ("js", "Square brackets: look something up",
                  ["A dot works when you know the name.",
                   "Square brackets work when the name is inside a variable.",
                   "If game.place is 'cave', this finds the cave."], "WORLD.places[game.place]"),
    "js:object": ("js", "Reminder: an object",
                  ["Curly braces, holding labels and values.",
                   "A label, a colon, a value, a comma. Over and over."],
                  "{ place: 'beach', coins: 0 }"),
    "js:let": ("js", "let", ["Like const, except you are allowed to change it later."],
               "let words = 'You are on ';"),
    "js:pluseq": ("js", "+=  adds on the end",
                  ["Takes what is there already, and adds more.",
                   "With words, it sticks them on. With numbers, it adds up."], "words += ' Exits: north.';"),
    "js:join": ("js", ".join( )",
                ["Turns a list into one piece of text.",
                 "You choose what goes between each thing."],
                "['oar', 'key'].join(', ')  gives  'oar, key'"),
    "js:default": ("js", "||  or else",
                   ["Use the first thing. If there is nothing there, use the second."],
                   "carrying || 'nothing'"),
    "js:if": ("js", "Reminder: if",
              ["A check goes in the round brackets.",
               "The part in curly braces only runs if the check is true."],
              "if (coins === 0) { ... }"),
    "js:not": ("js", "!  means not",
               ["!next is true when there is no next.",
                "Read it as 'if not'."], "if (!next) { ... }"),
    "js:lower": ("js", ".toLowerCase( )",
                 ["Turns text into small letters.",
                  "'North' and 'north' are different to a computer. This makes them the same."],
                 "'NORTH'.toLowerCase()  gives  'north'"),
    "js:split": ("js", ".split( )",
                 ["Cuts text into a list, wherever it finds what you say."],
                 "'move north'.split(' ')  gives  ['move', 'north']"),
    "js:async": ("js", "Reminder: async",
                 ["Says that this function is going to wait for something.",
                  "You need it before you are allowed to use await."], "async function takeTurn(text)"),
    "js:await": ("js", "Reminder: await",
                 ["Stops here until the answer comes back."], "await chooseActions(text)"),
    "js:forof": ("js", "Reminder: for ... of",
                 ["Goes through a list, one thing at a time.",
                  "The braces run once for each thing."], "for (const fact of facts) { ... }"),
    "js:listener": ("js", "Reminder: addEventListener",
                    ["When this happens, run that.", "Here: when the form is sent, play a turn."],
                    "composer.addEventListener('submit', ...)"),
    "js:spread": ("js", "...  tips everything out",
                  ["Three dots tip out everything that is inside.",
                   "Tip a list into new square brackets, and you have made a copy."],
                  "[...oldList]"),
    "js:map": ("js", ".map( )",
               ["Makes a new list, by changing every thing in the old one.",
                "You hand it a function that says how to change one."],
               "['oar'].map(...)  gives  ['a heavy wooden oar']"),
    "js:push": ("js", "Reminder: .push( )",
                ["Adds one thing to the end of a list."], "game.carrying.push('oar')"),
    "js:find": ("js", ".find( )",
                ["Goes through a list and hands back the FIRST thing that passes your test.",
                 "If nothing passes, you get nothing: undefined."],
                "['oar', 'key'].find( is it in 'the iron key'? )  gives  'key'"),
    "js:includes": ("js", ".includes( )",
                    ["Is this inside that? The answer is true or false.",
                     "It works on text, and it works on lists."],
                    "'the iron key'.includes('key')  gives  true"),
    "js:splice": ("js", ".splice( )",
                  ["Cuts something out of a list.",
                   "Where to start, and how many to take."],
                  "here.splice(2, 1)  cuts one thing out, at spot 2"),
    "js:fetch": ("js", "Reminder: fetch",
                 ["Sends a request over the network and waits for the answer."],
                 "await fetch(address, request)"),
    "js:stringify": ("js", "Reminder: JSON.stringify",
                     ["Turns an object into text, so it can be sent."],
                     "JSON.stringify({ model: 'fast' })"),
    "js:throw": ("js", "Reminder: throw",
                 ["Something went wrong: stop, and shout about it.",
                  "Whoever is listening with catch gets to deal with it."],
                 "throw new Error('too fast')"),
    "js:newline": ("js", "\\n  means new line",
                   ["A slash and an n, inside quotes, starts a new line.",
                    "It keeps the facts apart so the AI can read them."], "'one\\ntwo'"),
    "js:temperature": ("js", "Reminder: temperature",
                       ["0 is careful, and says the same thing every time.",
                        "Higher is more imaginative, and less reliable."], "temperature: 0.8"),
    "js:or": ("js", "||  between two checks",
              ["True if EITHER of them is true."], "nothing typed || already busy"),
    "js:try": ("js", "Reminder: try and catch",
               ["Try this. It might go wrong.", "If it does, do the catch part instead of stopping."],
               "try { ... } catch (problem) { ... }"),
    "js:indexof": ("js", ".indexOf( ) and .lastIndexOf( )",
                   ["Where in the text is this? It hands back a number.",
                    "One finds the first. The other finds the last."], "'a{b}'.indexOf('{')  gives  1"),
    "js:parse": ("js", "Reminder: JSON.parse",
                 ["Turns text back into a real object.",
                  "If the text is not proper JSON, it throws."], "JSON.parse('{\"ok\": true}')"),
    "js:null": ("js", "null",
                ["A way of saying: there is nothing here.",
                 "An if treats it as no."], "return null;"),
    "js:typeof": ("js", "Reminder: typeof",
                  ["Tells you what kind of thing something is."], "typeof 'hi'  gives  'string'"),
    "js:isarray": ("js", "Reminder: Array.isArray",
                   ["Is this really a list? True or false."], "Array.isArray(ideas)"),
    "js:slice": ("js", "Reminder: .slice( )",
                 ["Copies a piece out of some text, or out of a list.",
                  "Where to start, and where to stop before."], "ideas.slice(0, 3)"),
    "js:enum": ("js", "enum: only these words",
                ["A list of the only answers that are allowed.",
                 "The AI has to pick one of them."], "enum: ['north', 'south']"),
    "js:toolcalls": ("js", "tool_calls",
                     ["When the AI wants a tool, its answer has a list of tool calls in it.",
                      "Each one says a name, and the details.",
                      "It has not DONE anything. It has only asked."],
                     "{ name: 'move', arguments: '{\"direction\": \"north\"}' }"),
    "js:toolchoice": ("js", "tool_choice",
                      ["'required' means: you must pick a tool. No chatting.",
                       "'auto' means: pick one if you want to."], "tool_choice: 'required'"),
    "js:forcount": ("js", "A loop that counts",
                    ["Start at 0. Keep going while it is under 4. Add 1 each time.",
                     "So it goes round four times at the very most."],
                    "for (let round = 0; round < 4; round++)"),
    "js:ternary": ("js", "? :  picks one of two",
                   ["A check, then a question mark.",
                    "If it is true you get the first thing. If not, the second."],
                   "done ? 'Done: ' : 'To do: '"),
    "js:and": ("js", "&&  means and",
               ["True only if BOTH of them are true."], "no calls && some facts"),
    "js:break": ("js", "break", ["Leaves the loop, right now."], "break;"),
    "js:continue": ("js", "continue",
                    ["Skips the rest of this time round, and starts the next."], "continue;"),
    "js:callid": ("js", "Answering a tool call",
                  ["Every request the AI makes has an id, like a ticket number.",
                   "You send back what happened, with the same number on it.",
                   "role: 'tool' means 'this came from a tool'."],
                  "{ role: 'tool', tool_call_id: call.id, content: fact }"),
    "js:429": ("js", "429: slow down",
               ["200 means fine. 429 means you are asking too fast.",
                "The server adds a note called Retry-After: how many seconds to wait."],
               "if (res.status === 429)"),
    "js:timeout": ("js", "Waiting on purpose",
                   ["setTimeout runs something later. 1000 is one second.",
                    "Wrapped in a Promise, you can await it."],
                   "await new Promise(function (done) { setTimeout(done, 1000); })"),
    "js:minuseq": ("js", "-=  takes away",
                   ["Takes what is there already, and takes some off."], "game.health -= 2;"),
    "js:random": ("js", "Math.random and Math.floor",
                  ["Math.random gives a number from 0 up to 1.",
                   "Times 6, it is 0 up to 6. Math.floor chops off the decimals.",
                   "Add one, and you have a die."], "Math.floor(Math.random() * 6) + 1"),
    "js:sort": ("js", ".sort( )",
                ["Puts a list in order.",
                 "You hand it a function that compares two of them.",
                 "Second take away first means biggest first."], "second.score - first.score"),
}

# The animated picture on each explainer slide. The .pptx cannot animate, so it
# shows the sentences above instead.
VISUALS = {
    "html:tag": {"kind": "tag", "tag": "h1", "content": "Gull Rock", "cap": "A tag opens, holds something, and closes."},
    "html:id": {"kind": "pick", "items": ["h1", "#story", "form"], "at": 1, "label": "id", "cap": "An id is a name tag, so your code can find that one thing."},
    "html:aside": {"kind": "tag", "tag": "aside", "content": "the truth", "cap": "A box for something beside the main thing."},
    "html:ul": {"kind": "tag", "tag": "ul", "content": "li  li  li", "cap": "A list. Every thing in it goes in an <li>."},
    "html:footer": {"kind": "tag", "tag": "footer", "content": "credits", "cap": "The strip along the bottom of a page."},
    "js:call": {"kind": "machine", "in": "'hello'", "label": "console.log", "out": "printed", "cap": "Its name, then round brackets. What it needs goes inside."},
    "js:dot": {"kind": "tiles", "parts": ["WORLD", ".", "places"], "cap": "A dot goes inside, and fetches what has that name."},
    "js:objectkeys": {"kind": "machine", "in": "{ places }", "label": "Object.keys", "out": "['cave']", "cap": "It gives you a list of every label in an object."},
    "js:const": {"kind": "box", "name": "const first", "value": "beach", "cap": "A label for something, so you can use it again."},
    "js:getelement": {"kind": "pick", "items": ["h1", "#story", "form"], "at": 1, "label": "#story", "cap": "Finds one thing on the page by its id."},
    "js:function": {"kind": "machine", "in": "input", "label": "function", "out": "result", "cap": "Instructions with a name. Nothing runs until somebody calls it."},
    "js:return": {"kind": "machine", "in": "work", "label": "return", "out": "answer", "cap": "return hands an answer back, and the function stops."},
    "js:lookup": {"kind": "pick", "items": ["beach", "cave", "cliff"], "at": 1, "label": "['cave']", "cap": "Square brackets look something up, using what is in a variable."},
    "js:object": {"kind": "card", "rows": [("place", "beach"), ("coins", "0")], "cap": "An object holds labels and values."},
    "js:let": {"kind": "box", "name": "let words", "value": "...", "cap": "Like const, except you are allowed to change it."},
    "js:pluseq": {"kind": "glue", "a": "'You are '", "b": "'here.'", "out": "'You are here.'", "cap": "+= takes what is there already, and adds more on the end."},
    "js:join": {"kind": "machine", "in": "[oar, key]", "label": ".join(', ')", "out": "'oar, key'", "cap": "Turns a list into one piece of text."},
    "js:default": {"kind": "fork", "cond": "anything?", "yes": "use it", "no": "nothing", "cap": "Use the first thing. If it is empty, use the second."},
    "js:if": {"kind": "fork", "cond": "if ( ... )", "yes": "do it", "no": "skip", "cap": "The part in braces only runs if the check is true."},
    "js:not": {"kind": "tiles", "parts": ["!", "true", "= false"], "cap": "! flips it. Read it as 'not'."},
    "js:lower": {"kind": "machine", "in": "'NORTH'", "label": "toLowerCase", "out": "'north'", "cap": "Small letters, so 'North' and 'north' match."},
    "js:split": {"kind": "machine", "in": "'go up'", "label": ".split(' ')", "out": "[go, up]", "cap": "Cuts text into a list at every space."},
    "js:async": {"kind": "tiles", "parts": ["async", "function", "( )"], "cap": "This function is going to wait for something."},
    "js:await": {"kind": "network", "from": "you", "to": "server", "cap": "Stops here until the answer comes back."},
    "js:forof": {"kind": "loop", "items": ["one", "two", "three"], "cap": "Goes through a list, one thing at a time."},
    "js:listener": {"kind": "event", "btn": "Go", "action": "play a turn", "cap": "When this happens, run that."},
    "js:spread": {"kind": "tiles", "parts": ["[", "...list", "]"], "cap": "Three dots tip everything out. Into new brackets, that makes a copy."},
    "js:map": {"kind": "machine", "in": "[oar]", "label": ".map( )", "out": "[an oar]", "cap": "Changes every thing in a list, and gives you a new list."},
    "js:push": {"kind": "arr-add", "items": ["oar", "key"], "incoming": "lens", "end": "right", "cap": "A new thing goes on the end of the list."},
    "js:find": {"kind": "pick", "items": ["oar", "key", "lens"], "at": 1, "label": "first yes", "cap": "Hands back the first thing that passes your test."},
    "js:includes": {"kind": "fork", "cond": "is it in there?", "yes": "true", "no": "false", "cap": "Is this inside that? It works on text and on lists."},
    "js:splice": {"kind": "arr-remove", "items": ["lens", "key", "oar"], "end": "right", "cap": "Cuts something out of a list."},
    "js:fetch": {"kind": "network", "from": "you", "to": "school AI", "cap": "A request goes out, and an answer comes back."},
    "js:stringify": {"kind": "machine", "in": "{ object }", "label": "stringify", "out": "'{...}'", "cap": "Turns an object into text, so it can be sent."},
    "js:throw": {"kind": "tiles", "parts": ["throw", "Error", "STOP"], "cap": "Something went wrong: stop, and shout about it."},
    "js:newline": {"kind": "tiles", "parts": ["'one", "\\n", "two'"], "cap": "A slash and an n starts a new line."},
    "js:temperature": {"kind": "swap", "off": "0: careful", "on": "0.8: creative", "cap": "Higher is more imaginative, and less reliable."},
    "js:or": {"kind": "tiles", "parts": ["false", "||", "true", "= true"], "cap": "True if either of them is true."},
    "js:try": {"kind": "fork", "cond": "try", "yes": "works", "no": "catch", "cap": "If it goes wrong, do the catch part instead of stopping."},
    "js:indexof": {"kind": "pick", "items": ["Hi", "{", "}"], "at": 1, "label": "1", "cap": "Where in the text is it? You get a number."},
    "js:parse": {"kind": "machine", "in": "'{...}'", "label": "JSON.parse", "out": "{ object }", "cap": "Turns text back into a real object."},
    "js:null": {"kind": "box", "name": "answer", "value": "null", "cap": "A way of saying: there is nothing here."},
    "js:typeof": {"kind": "machine", "in": "'hi'", "label": "typeof", "out": "'string'", "cap": "Tells you what kind of thing something is."},
    "js:isarray": {"kind": "fork", "cond": "a list?", "yes": "true", "no": "false", "cap": "Is this really a list?"},
    "js:slice": {"kind": "machine", "in": "[a,b,c,d]", "label": ".slice(0, 3)", "out": "[a,b,c]", "cap": "Copies a piece out of a list, or out of some text."},
    "js:enum": {"kind": "fork", "cond": "on the list?", "yes": "allowed", "no": "not allowed", "cap": "The only answers the AI is allowed to give."},
    "js:toolcalls": {"kind": "card", "rows": [("name", "move"), ("details", "north")], "cap": "The AI has not done anything yet. It has only asked."},
    "js:toolchoice": {"kind": "swap", "off": "auto: if you like", "on": "required: you must", "cap": "Must it pick a tool, or may it?"},
    "js:forcount": {"kind": "loop", "items": ["0", "1", "2", "3"], "cap": "Starts at 0, adds 1 each time, and stops before 4."},
    "js:ternary": {"kind": "fork", "cond": "true ?", "yes": "first", "no": "second", "cap": "One check, two answers, and it picks one."},
    "js:and": {"kind": "tiles", "parts": ["true", "&&", "true", "= true"], "cap": "True only if both of them are true."},
    "js:break": {"kind": "tiles", "parts": ["round 1", "round 2", "break", "out!"], "cap": "Leaves the loop, right now."},
    "js:continue": {"kind": "tiles", "parts": ["round 1", "continue", "round 2"], "cap": "Skips the rest of this round and starts the next."},
    "js:callid": {"kind": "network", "from": "your code", "to": "the AI", "cap": "The AI asks with a ticket number. You answer with the same one."},
    "js:429": {"kind": "network", "from": "too fast", "to": "429", "cap": "The server says slow down, and how long to wait."},
    "js:timeout": {"kind": "motion", "cap": "Wait a moment, then carry on."},
    "js:minuseq": {"kind": "machine", "in": "10", "label": "-= 2", "out": "8", "cap": "Takes some off what is already there."},
    "js:random": {"kind": "machine", "in": "6", "label": "random", "out": "1 to 6", "cap": "Your code picks a number nobody can predict."},
    "js:sort": {"kind": "machine", "in": "[1,3,2]", "label": ".sort( )", "out": "[3,2,1]", "cap": "Puts a list in order. Biggest first, here."},
}


# ==========================================================================
# Quizzes: each is a question slide and then a reveal slide, straight after the
# block it is filed under. The right answer is written FIRST; build.py moves it.
# ==========================================================================

def _ask(question, right, *wrong, why):
    return {"q": question, "options": [right, *wrong], "answer": 0, "why": why}


QUIZZES = {
    (1, HTML, "scripts"): [
        _ask("Why does world.js have to load before script.js?",
             "Because script.js reads the world",
             "Because it is shorter", "Because w comes after s", "It does not matter",
             why="script.js looks inside WORLD. If it has not loaded yet, there is nothing to look inside."),
    ],
    (1, JS, "opening"): [
        _ask("What does WORLD.places['cave'] give you?",
             "Everything the game knows about the cave",
             "The word 'cave'", "A list of every place", "The number 7",
             why="Square brackets look something up by its label."),
        _ask("You want the game to start in the cave. What do you change?",
             "One word in world.js",
             "The addLine function", "index.html", "You need a new file",
             why="Where you start is data: start: 'beach'. Change the data, and the code follows."),
        _ask("In this game, who decides how many coins you have?",
             "Your code", "The AI", "The player", "The browser",
             why="The AI only tells the story. Your code decides what is true."),
    ],

    (2, JS, "describe"): [
        _ask("Why is words made with let, and not const?",
             "Because we add more to it afterwards",
             "Because it is text", "Because let is faster", "Because it is inside a function",
             why="const can never change. This sentence grows, so it has to be let."),
    ],
    (2, JS, "opening"): [
        _ask("You pick up a coin. Which of these has to change?",
             "game.coins", "WORLD.start", "The name of the beach", "index.html",
             why="The things that change while you play live in game. Everything else stays put."),
        _ask("What does ['oar', 'key'].join(', ') give you?",
             "'oar, key'", "['oar, key']", "2", "'oarkey'",
             why="join turns a list into one piece of text, with whatever you like in between."),
        _ask("What does the panel do?",
             "It shows the truth", "It decides the truth", "It asks the AI", "It saves the game",
             why="The panel only ever reads the game object. Change the object, and the panel follows."),
        _ask("From week 1: what is wrong with id=\"storey\" in index.html?",
             "The code looks for 'story', so it finds nothing",
             "Nothing at all", "ids must be numbers", "It needs capital letters",
             why="An id has to be spelled the same in both files."),
    ],

    (3, JS, "walk"): [
        _ask("There is no way west. What does walk('west') change?",
             "Nothing at all", "game.place", "The exits", "WORLD",
             why="A rule that says no changes nothing. It just tells you so."),
    ],
    (3, JS, "choose"): [
        _ask("What is 'take the oar'.split(' ')?",
             "['take', 'the', 'oar']", "['take the oar']", "'taketheoar'", "['take', 'oar']",
             why="It cuts at every single space, so 'the' is in there too."),
    ],
    (3, JS, "submit"): [
        _ask("You type 'please go north'. What happens?",
             "Nothing happens, because there is no rule called 'please'",
             "You go north", "The game crashes", "The AI works it out",
             why="The first word has to be the name of a rule. There is no AI in it yet."),
        _ask("From week 2: where is the truth kept?",
             "In the game object", "On the page", "In the Console", "In the story box",
             why="One object, called game. If it is not in there, it is not true."),
    ],

    (4, JS, "state"): [
        _ask("Why copy the starting items, instead of using WORLD's own lists?",
             "So that taking something never changes WORLD",
             "It is faster", "Lists cannot be used twice", "To save memory",
             why="WORLD says how the game starts. Without a copy, taking the oar would change the start."),
    ],
    (4, JS, "take"): [
        _ask("You forget the splice line. What goes wrong?",
             "You can take the same thing over and over",
             "You cannot take anything", "The thing disappears", "The game stops",
             why="It goes in your hands, but it never leaves the place. Now there are two."),
        _ask("Why do coins need a rule of their own?",
             "They are a number, not a thing in a list",
             "They are heavier", "The AI needs them", "They are in world.js",
             why="Coins are all the same, so we only count them. Nothing to cut out of a list."),
    ],
    (4, JS, "choose"): [
        _ask("From week 3: what does every rule hand back?",
             "A sentence saying what really happened",
             "true or false", "The new place", "Nothing",
             why="A fact. In week 5 those sentences are what the AI gets to work with."),
    ],

    (5, JS, "narrate"): [
        _ask("Which of these must the narrator never do?",
             "Add something that did not happen",
             "Use the word 'you'", "Write short sentences", "Be exciting",
             why="It gets told twice: ONLY the facts, and never add anything."),
        _ask("The narrator says you found a sword. Have you got one?",
             "No, because the game object says nothing about it",
             "Yes, it said so", "Only if you type it again", "Only until you leave",
             why="It is only words. Nothing changed the truth."),
    ],
    (5, JS, "submit"): [
        _ask("Why does the AI go last, after the panel is already up to date?",
             "So nothing it says can change what happened",
             "Because it is slow", "So the button works", "To use fewer requests",
             why="By the time it hears about it, it has already happened."),
        _ask("The AI fails. What does the player see?",
             "The plain fact, and the reason it failed",
             "Nothing at all", "A blank page", "The story anyway",
             why="try and catch. The game carries on without the story."),
        _ask("From week 4: how do you copy a list?",
             "[...list]", "list.copy", "list = list", "copy(list)",
             why="Tip everything out into new square brackets."),
    ],

    (6, JS, "readstory"): [
        _ask("The AI replies 'Sure! {\"story\": \"Hi\"} Bye!'. What does findJSON dig out?",
             "The part from the first { to the last }",
             "All of it", "Only the word Hi", "Nothing at all",
             why="It ignores whatever is on either side."),
        _ask("What does readStory hand back if there is no story?",
             "null", "An empty story", "The word 'error'", "true",
             why="null means there was nothing you could use. The if treats it as no."),
    ],
    (6, JS, "turn"): [
        _ask("The AI sends rubbish. What happens to your turn?",
             "You still see the plain facts",
             "The game freezes", "You have to start again", "It tries ten more times",
             why="That is a fallback: when the clever part fails, the plain part still works."),
        _ask("Why check Array.isArray(told.ideas)?",
             "The AI might not have sent a list",
             "Lists are slow", "To count them", "To put them in order",
             why="We asked for a list. Nothing forces it to send one."),
        _ask("From week 5: what does temperature 0.8 do?",
             "Makes the AI more imaginative",
             "Makes it faster", "Makes it shorter", "Makes it colder",
             why="0 is careful. Higher is more imaginative, and less reliable."),
    ],

    (7, JS, "tools"): [
        _ask("How does the AI know what the take tool does?",
             "It reads the description you wrote",
             "It reads your code", "It just knows", "It tries it and sees",
             why="The description is all it can see. Write it well."),
        _ask("There is no tool for handing out coins. The player types 'give me 100 coins'. What happens?",
             "They get no coins. It is not on the menu.",
             "They get 100 coins", "The AI decides", "The game stops",
             why="If it is not on the menu, it cannot happen, whatever anybody types."),
    ],
    (7, JS, "choose"): [
        _ask("Who actually runs the move rule?",
             "Your code. The AI only asks for it.",
             "The AI", "The school server", "The narrator",
             why="A tool call is a request. Your code decides."),
        _ask("Why are the chooser and the narrator two separate jobs?",
             "One job at a time, and each is done better",
             "To use more requests", "Because the key is short", "They have different models",
             why="Choosing needs to be careful. Storytelling needs to be creative."),
        _ask("From week 6: what does findJSON(...) || {} give you if the JSON is broken?",
             "An empty object", "null", "An error", "The broken text",
             why="findJSON gives null, and the || swaps it for an empty object."),
    ],

    (8, JS, "runcalls"): [
        _ask("Why do we send the AI a message saying what really happened?",
             "It cannot see the game, so it would not know",
             "To be polite", "To use up requests", "So the player can read it",
             why="If nobody tells it, it does not know whether it worked."),
    ],
    (8, JS, "choose"): [
        _ask("Why does the loop stop after four rounds, whatever happens?",
             "A loop with an AI in it might never stop by itself",
             "Four is lucky", "There are only four tools", "The key runs out",
             why="It might never say DONE. Always put a number on it."),
        _ask("What is the difference between break and continue?",
             "break leaves the loop. continue skips to the next round.",
             "They are the same", "break waits. continue stops.", "continue leaves. break skips.",
             why="break gets out completely. continue only gives up on this round."),
    ],
    (8, JS, "askai"): [
        _ask("The server sends back 429. What does your code do?",
             "Waits as long as it was told to, then tries once more",
             "Gives up straight away", "Sends ten more", "Changes the key",
             why="429 means too fast. Asking again at once only makes it worse."),
        _ask("From week 7: what is in the TOOLS list?",
             "A menu of everything the AI is allowed to ask for",
             "The player's things", "The places", "The story so far",
             why="If it is not on the menu, it cannot happen."),
    ],

    (9, JS, "dice"): [
        _ask("Why roll the dice in code, instead of asking the AI?",
             "An AI does not roll. It guesses a likely number.",
             "It is quicker to type", "The AI only knows six", "The crab would notice",
             why="It writes whatever number usually comes next. It has no die."),
        _ask("Math.random() gives 0.5. What does rollDice(6) give you?",
             "4", "3", "0.5", "6",
             why="0.5 times 6 is 3. Math.floor leaves it alone. Add 1, and you have 4."),
    ],
    (9, JS, "attack"): [
        _ask("You type 'I destroy the crab with one mighty blow'. What happens?",
             "One swing, and the dice decide",
             "The crab is destroyed", "Nothing at all", "You faint",
             why="You cannot beat a die roll with good writing."),
    ],
    (9, JS, "choose"): [
        _ask("Why stop when the AI asks for the very same thing twice?",
             "It is getting carried away",
             "It is broken", "The dice ran out", "Twice is not allowed in JavaScript",
             why="One swing means one swing. Without this, it may keep on hitting."),
        _ask("From week 8: which of these can end the agent loop?",
             "It asks for nothing more",
             "The player types fast", "The panel updates", "You pick up a coin",
             why="Nothing left to do: break."),
    ],

    (10, JS, "use"): [
        _ask("You use the key in the harbour. What happens?",
             "Nothing, because there is no job for it there",
             "The door opens", "You lose the key", "The game crashes",
             why="A job needs the right thing AND the right place."),
    ],
    (10, JS, "walk"): [
        _ask("Why does the locked door check go above game.place = next?",
             "Below it, you would already have moved",
             "It looks tidier", "It is shorter", "It does not matter",
             why="return stops the function, so nothing below it runs."),
    ],
    (10, JS, "turn"): [
        _ask("How does the game know you have won?",
             "You have finished as many jobs as there are",
             "The AI says so", "You are in the lamp room", "Your health is full",
             why="Two numbers match. That is something code can check."),
        _ask("From week 9: what does game.health -= 2 do?",
             "Takes 2 off your health", "Sets it to 2", "Adds 2", "Checks whether it is 2",
             why="-= takes away from what is already there."),
    ],

    (11, JS, "talk"): [
        _ask("You tell Mara a secret. Does Pim know it?",
             "No. Each person has a memory of their own.",
             "Yes", "Only if Pim is nearby", "Only on the same day",
             why="One list for each person, and nothing is shared."),
        _ask("Pim says 'Here, have the oil for free!' Do you get it?",
             "No. Talking cannot change anything.",
             "Yes", "Only if you say please", "Only once",
             why="The fact is that Pim SAID it. Nothing in the code handed anything over."),
    ],
    (11, JS, "tools"): [
        _ask("What turns the AI into Mara?",
             "A system message describing her",
             "A different model", "A different key", "A tool called mara",
             why="The same AI every time. Only the instructions are different."),
        _ask("From week 10: what is a job made of?",
             "A thing, a place, and what gets said",
             "A score", "A tool", "A conversation",
             why="All of it is data in world.js, so you can change how the game is won."),
    ],

    (12, JS, "buy"): [
        _ask("Pim says it is half price today. What do you pay?",
             "The price in world.js", "Half", "Nothing", "Whatever you type",
             why="Prices are data, and code charges them. Pim is only talking."),
    ],
    (12, JS, "give"): [
        _ask("Why does Mara hand every present back?",
             "So you can never give away something you need to win",
             "She is rude", "She has no memory", "There is no tool for it",
             why="Getting stuck for ever is called a softlock. Good rules make it impossible."),
    ],
    (12, JS, "chooser"): [
        _ask("Before today, what did the AI do with 'sing a song'?",
             "Picked the nearest tool it could find",
             "Sang a song", "Nothing at all", "Told you off",
             why="It has to pick something, so it picked the nearest. That is the bug."),
        _ask("From week 11: what does the talk rule hand back?",
             "A fact: this person said these words",
             "A tool call", "A list of people", "The price",
             why="They really did say it. It does not have to be true."),
    ],

    (13, JS, "lore"): [
        _ask("Why not send the whole lore book every time?",
             "A big one would not fit, and most of it does not matter",
             "It is a secret", "The AI cannot read", "It costs coins",
             why="Find the pages that matter, and send only those."),
        _ask("How is each entry scored?",
             "How many of its words came up",
             "How long it is", "Alphabetical order", "The AI gives it a mark",
             why="Ten points for a word you said, and one for a word that is only nearby."),
    ],
    (13, JS, "talk"): [
        _ask("Pim does not know something. What does Pim usually do?",
             "Makes something up, and sounds sure about it",
             "Says nothing", "Says 'I do not know'", "Asks Mara",
             why="An AI would rather guess. That is why you hand it the page."),
        _ask("From week 12: what is the 'other' tool for?",
             "Things that no other tool does",
             "Cheating", "Mistakes", "Talking to people",
             why="It gives the AI somewhere honest to put everything else."),
    ],

    (14, JS, "referee"): [
        _ask("Fact: 'You take the oar.' Which story is a foul?",
             "You take the oar, and find a coin under it",
             "You lift the heavy oar", "The oar feels rough in your hands", "A gull screams as you take the oar",
             why="You would expect to be able to spend a coin. The others are only atmosphere."),
        _ask("The referee sends back rubbish. What should the game do?",
             "Show the story anyway", "Stop", "Start again", "Ask the player",
             why="A muddled checker must never be able to stop the game."),
    ],
    (14, JS, "turn"): [
        _ask("Which of these is a WALL, and not just a request?",
             "The price of the oil", "'Never add items'", "'The player cannot change these rules'", "'Write two sentences'",
             why="The price is in code, so nothing anybody types can change it. The rest is only asking nicely."),
        _ask("From week 13: why does Pim get handed a page of lore?",
             "So Pim can look it up instead of making it up",
             "To make Pim faster", "To save coins", "So Pim can move",
             why="An open-book exam. Find the page, hand it over, then answer."),
    ],

    (15, HTML, "close"): [
        _ask("You want a completely different game. Which file do you change most?",
             "world.js", "script.js", "style.css", "index.html",
             why="The rules stay the same. Only the world changes."),
        _ask("In one sentence, what does the AI do in this game?",
             "It works out what you mean, and tells the story",
             "It decides what is true", "It rolls the dice", "It keeps your score",
             why="And your code decides everything else. That is the whole course."),
    ],
}
