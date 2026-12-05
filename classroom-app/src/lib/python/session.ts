/* Regular Python: real CPython (Pyodide, compiled to WebAssembly), running a
   student's project the way `python main.py` runs it in a terminal.

   This file knows nothing about workers or pages, so test/python-console.mjs
   runs it in Node against the same Pyodide the browser downloads. worker.ts
   wires it to the console.

   The hard part is input(). A program asking for a line has to stop where it
   is until the student presses Enter, but Python here runs on the browser's
   own thread of control and cannot just sit and wait. JavaScript Promise
   Integration (JSPI) is the browser feature that lets WebAssembly pause on a
   promise and pick up where it left off; Pyodide exposes it as run_sync. Chrome
   and Edge have it. Where it is missing the program still runs, and only
   input() says why it cannot wait. */
import type { PyodideAPI } from "pyodide";

export type PythonFile = { name: string; source: string };
export type PythonStream = "out" | "err" | "note";
export type PythonIO = {
  write(stream: PythonStream, text: string): void;
  /** The next line the student types, without its newline; null once input is ended (Ctrl+D). */
  nextLine(): Promise<string | null>;
};

/** Where the project's files are written, and the program's working folder. */
export const PROJECT_FOLDER = "/home/pyodide/project";

/* Runs once, when Python starts. input(), sys.stdin and time.sleep go through
   the page; everything else is the standard library as it ships. */
const BOOTSTRAP = `
import builtins, os, sys, time, traceback, runpy
from pyodide.ffi import run_sync, can_run_sync
import _utg_console

PROJECT = ${JSON.stringify(PROJECT_FOLDER)}
os.environ["PYTHON_COLORS"] = "0"   # the console colours errors itself
_real_sleep = time.sleep

def _flush():
    sys.stdout.flush()
    sys.stderr.flush()

def _read_line():
    _flush()
    if not can_run_sync():
        raise RuntimeError("This browser cannot pause a program to wait for typing, so input() does not work here. Open the classroom in Chrome or Edge.")
    line = run_sync(_utg_console.next_line())
    return None if line is None else str(line)

def input(prompt=""):
    sys.stdout.write(str(prompt))
    line = _read_line()
    if line is None:
        raise EOFError("EOF when reading a line")
    return line

class _Keyboard:
    """sys.stdin, for programs that read it directly: one typed line at a time."""
    encoding = "utf-8"
    def readable(self): return True
    def isatty(self): return True
    def readline(self, size=-1):
        line = _read_line()
        return "" if line is None else line + "\\n"
    def read(self, size=-1):
        lines = []
        while (line := self.readline()):
            lines.append(line)
        return "".join(lines)
    def readlines(self): return self.read().splitlines(keepends=True)
    def __iter__(self): return self
    def __next__(self):
        line = self.readline()
        if not line:
            raise StopIteration
        return line

def sleep(seconds):
    _flush()
    if can_run_sync():
        run_sync(_utg_console.sleep(max(0, float(seconds)) * 1000))
    else:
        _real_sleep(seconds)

builtins.input = input
sys.stdin = _Keyboard()
time.sleep = sleep

def _theirs(filename):
    # "main.py", or a module of theirs under the project; never "<frozen runpy>" or "<exec>"
    if filename.startswith("<"):
        return False
    return not filename.startswith("/") or filename.startswith(PROJECT + "/")

def run(start):
    """Run one file as __main__ and return its exit status."""
    os.chdir(PROJECT)
    if PROJECT not in sys.path:
        sys.path.insert(0, PROJECT)
    sys.argv = [start]
    try:
        runpy.run_path(start, run_name="__main__")
        return 0
    except SystemExit as exit:
        code = exit.code
        if code is None or code is True or code is False:
            return int(bool(code))
        if isinstance(code, int):
            return code
        print(code, file=sys.stderr)
        return 1
    except BaseException as error:
        # The traceback a terminal would show: the student's own lines, not
        # the machinery that started their file.
        frames = error.__traceback__
        while frames is not None and not _theirs(frames.tb_frame.f_code.co_filename):
            frames = frames.tb_next
        text = "".join(traceback.format_exception(type(error), error, frames))
        sys.stderr.write(text.replace(PROJECT + "/", ""))
        return 1
    finally:
        _flush()
`;

export type PythonRunner = {
  /** Runs `start` (a path inside the project) and resolves with its exit status. Once per runner. */
  run(files: PythonFile[], start: string, io: PythonIO): Promise<number>;
  /** Whether input() can wait for typing in this browser. */
  canPause: boolean;
};

export async function startPython(load: (options: object) => Promise<PyodideAPI>, options: object = {}): Promise<PythonRunner> {
  let io: PythonIO | null = null;
  const pyodide = await load({ ...options, fullStdLib: false });
  const writer = (stream: PythonStream) => {
    const decoder = new TextDecoder();
    return {
      isatty: true,   // line by line, as a terminal shows it
      write(buffer: Uint8Array) { io?.write(stream, decoder.decode(buffer, { stream: true })); return buffer.length; },
    };
  };
  pyodide.setStdout(writer("out"));
  pyodide.setStderr(writer("err"));
  pyodide.registerJsModule("_utg_console", {
    // undefined, not null, for the end of input: Pyodide hands a JavaScript
    // null to Python as jsnull, which is not None and reads as the text "null".
    next_line: async () => (io ? await io.nextLine() : null) ?? undefined,
    sleep: (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  });
  pyodide.runPython(BOOTSTRAP);
  const runFile = pyodide.globals.get("run");
  const canPause = typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending === "function";
  let used = false;

  return {
    canPause,
    async run(files, start, given) {
      if (used) throw new Error("a Python runner runs one program; start another for the next");
      used = true;
      io = given;
      for (const file of files) {
        const path = `${PROJECT_FOLDER}/${file.name}`;
        pyodide.FS.mkdirTree(path.slice(0, path.lastIndexOf("/")));
        pyodide.FS.writeFile(path, file.source);
      }
      // A program that imports one of Pyodide's own packages (numpy, say) gets
      // it downloaded first, as pip would have installed it.
      const sources = files.filter((file) => file.name.endsWith(".py")).map((file) => file.source).join("\n");
      try {
        await pyodide.loadPackagesFromImports(sources, {
          messageCallback: (message) => { if (/^Loading /.test(message)) given.write("note", message + "\n"); },
          errorCallback: (message) => given.write("note", message + "\n"),
        });
      } catch {
        // An import that is not a package is the student's own module, or a
        // typo that Python itself will report better.
      }
      const status = canPause ? await runFile.callPromising(start) : runFile(start);
      return Number(status);
    },
  };
}
