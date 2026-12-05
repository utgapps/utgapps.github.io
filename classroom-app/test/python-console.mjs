/* Guard the Python console: a program runs as `python main.py` runs it in a
   terminal, through the real session code and the real Pyodide (the npm copy
   of the version the browser downloads).

   input() waiting for typing needs JavaScript Promise Integration, which
   Chrome and Edge have and Node keeps behind a flag, so this script restarts
   itself with the flag. It then runs once more without it, to prove a
   browser without the feature still runs programs and says plainly why
   input() cannot wait.

       node test/python-console.mjs
*/
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const here = fileURLToPath(new URL(".", import.meta.url));
const pausing = typeof WebAssembly.Suspending === "function";
const mode = process.argv[2];

if (!mode) {
  let failed = false;
  for (const [label, flags, which] of [["with JSPI (Chrome, Edge)", ["--experimental-wasm-jspi"], "pausing"], ["without JSPI", [], "plain"]]) {
    console.log(`\n${label}`);
    const child = spawnSync(process.execPath, [...flags, fileURLToPath(import.meta.url), which], { stdio: "inherit" });
    if (child.status !== 0) failed = true;
  }
  console.log(failed ? "\nFAILED" : "\nall passed");
  process.exit(failed ? 1 : 0);
}
if ((mode === "pausing") !== pausing) { console.log(`  FAIL  expected JSPI ${mode === "pausing" ? "on" : "off"}`); process.exit(1); }

let failures = 0;
const check = (label, passed, detail) => {
  if (passed) console.log("  ok    " + label);
  else { failures++; console.log("  FAIL  " + label + (detail !== undefined ? "\n        -> " + JSON.stringify(detail) : "")); }
};

const bundled = buildSync({ entryPoints: [here + "../src/lib/python/session.ts"], bundle: true, format: "esm", write: false, external: ["pyodide"] });
const { startPython } = await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"));
const { loadPyodide } = await import("pyodide");

/* One program, one fresh Python, as the console does it. `typed` are the lines
   the student types, each sent only when the program is waiting. */
async function run(files, { start = "main.py", typed = [] } = {}) {
  const runner = await startPython(loadPyodide);
  const shown = [];
  const queue = [...typed];
  let waits = 0;
  const io = {
    write: (stream, text) => shown.push({ stream, text }),
    nextLine: () => { waits++; return new Promise((resolve) => setTimeout(() => {
      const line = queue.length ? queue.shift() : null;
      if (line !== null) shown.push({ stream: "in", text: line + "\n" });
      resolve(line);
    }, 5)); },
  };
  const list = Object.entries(files).map(([name, source]) => ({ name, source }));
  const status = await runner.run(list, start, io);
  const text = (stream) => shown.filter((chunk) => chunk.stream === stream).map((chunk) => chunk.text).join("");
  return { status, out: text("out"), err: text("err"), all: shown.map((chunk) => chunk.text).join(""), waits };
}

const hello = await run({ "main.py": 'print("Hello, UTG!")\nprint(7 / 2, 7 // 2, 2 ** 100)\n' });
check("prints, with real Python numbers", hello.out === "Hello, UTG!\n3.5 3 1267650600228229401496703205376\n" && hello.status === 0, hello);

const stdlib = await run({ "main.py": "import random, json, collections, datetime\nrandom.seed(1)\nprint(collections.Counter('banana').most_common(1), json.dumps({'a': [1, 2]}), type(datetime.date.today()).__name__)\n" });
check("the standard library imports", stdlib.out === "[('a', 3)] {\"a\": [1, 2]} date\n", stdlib);

const modules = await run({ "main.py": "from helpers import greet\nprint(greet('Ada'))\n", "tools/__init__.py": "", "tools/maths.py": "def double(n):\n  return n * 2\n", "helpers.py": "from tools.maths import double\ndef greet(name):\n  return f'Hi {name} x{double(2)}'\n" });
check("a project's own modules and packages import", modules.out === "Hi Ada x4\n", modules);

const files = await run({ "main.py": "with open('words.txt') as words:\n  print(len(words.read().split()))\nwith open('out.txt', 'w') as out:\n  out.write('saved')\nprint(open('out.txt').read())\n", "words.txt": "one two three\n" });
check("a program reads the project's files and writes its own", files.out === "3\nsaved\n", files);

const crash = await run({ "main.py": "def divide(a, b):\n  return a / b\n\nprint('before')\nprint(divide(1, 0))\n" });
check("an error ends the run with status 1", crash.status === 1, crash);
check("the traceback names the student's file and lines", crash.err.startsWith("Traceback (most recent call last):\n  File \"main.py\", line 5, in <module>") && crash.err.includes('File "main.py", line 2, in divide') && crash.err.trim().endsWith("ZeroDivisionError: division by zero"), crash.err);
check("the traceback hides the runner's own frames", !/runpy|_run_code|<frozen|pyodide/.test(crash.err), crash.err);
check("output before the error still shows", crash.out === "before\n", crash);

const helperCrash = await run({ "main.py": "import helpers\nhelpers.boom()\n", "helpers.py": "def boom():\n  raise ValueError('nope')\n" });
check("an error in another file names that file, not a folder path", helperCrash.err.includes('File "helpers.py", line 2, in boom') && !helperCrash.err.includes("/home/pyodide"), helperCrash.err);

const syntax = await run({ "main.py": "print('fine')\nprint('oops'\n" });
check("a syntax error is shown the way Python shows it", syntax.status === 1 && /File "main.py", line 2/.test(syntax.err) && /SyntaxError: '\(' was never closed/.test(syntax.err) && !syntax.err.includes("Traceback"), syntax.err);
check("nothing runs when the file does not parse", syntax.out === "", syntax);

const exits = await run({ "main.py": "import sys\nprint('bye')\nsys.exit(3)\nprint('never')\n" });
check("sys.exit(3) ends with status 3", exits.status === 3 && exits.out === "bye\n", exits);
const exitText = await run({ "main.py": "import sys\nsys.exit('Game over')\n" });
check("sys.exit with a message prints it and ends with 1", exitText.status === 1 && exitText.err === "Game over\n", exitText);

const other = await run({ "main.py": "print('main')\n", "game.py": "print('the game')\n" }, { start: "game.py" });
check("runs whichever file it is started on", other.out === "the game\n", other);

if (pausing) {
  const asks = await run({ "main.py": "name = input('Name? ')\nage = int(input('Age? '))\nprint(f'Hi {name}, next year you are {age + 1}')\n" }, { typed: ["Ada", "7"] });
  check("input() waits for each typed line", asks.status === 0 && asks.waits === 2, asks);
  check("the prompt shows before the typing, as in a terminal", asks.all === "Name? Ada\nAge? 7\nHi Ada, next year you are 8\n", asks.all);

  const ended = await run({ "main.py": "while True:\n  line = input('> ')\n  print(line.upper())\n" }, { typed: ["a", "b"] });
  check("Ctrl+D ends input with EOFError", ended.status === 1 && ended.out.includes("A\n") && ended.out.includes("B\n") && /EOFError: EOF when reading a line/.test(ended.err), ended);

  const stdin = await run({ "main.py": "import sys\nfor line in sys.stdin:\n  print(len(line.strip()))\n" }, { typed: ["four", "sixsix"] });
  check("sys.stdin reads typed lines to the end", stdin.status === 0 && stdin.out === "4\n6\n", stdin);

  const started = Date.now();
  const sleeps = await run({ "main.py": "import time\nfor n in range(3):\n  print(n)\n  time.sleep(0.1)\nprint('done')\n" });
  check("time.sleep pauses without freezing", sleeps.out === "0\n1\n2\ndone\n" && Date.now() - started >= 300, sleeps);
} else {
  const asks = await run({ "main.py": "print('start')\nname = input('Name? ')\n" });
  check("without JSPI, input() says to use Chrome or Edge", asks.status === 1 && /Chrome or Edge/.test(asks.err) && asks.out.startsWith("start\n"), asks);
}

process.exit(failures ? 1 : 0);
