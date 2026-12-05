/* The Python console's engine room. It starts Python the moment it is created,
   so a worker can be started ahead of time and Run is instant; it runs one
   program and is then thrown away. Stop is the page terminating it, which is
   the only stop that also works on `while True: pass`.

   page -> worker   { type: "run", files, start }   { type: "input", text }   { type: "eof" }
   worker -> page   { type: "ready" }                      Python has started
                    { type: "output", chunks }             [{ stream: "out" | "err" | "note", text }]
                    { type: "waiting" }                    the program is reading the keyboard
                    { type: "exit", status }
                    { type: "failed", text }               Python itself could not start
*/
import type { PyodideAPI } from "pyodide";
import { startPython, type PythonFile, type PythonRunner, type PythonStream } from "./session";

/* Pyodide comes from the CDN, pinned to the version in package.json (the npm
   copy is only there for the tests and the types). The browser keeps it for a
   year, so only a student's first run downloads it. */
export const PYODIDE_VERSION = "314.0.8";
const PYODIDE_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

export type ToWorker = { type: "run"; files: PythonFile[]; start: string } | { type: "input"; text: string } | { type: "eof" };
export type OutputChunk = { stream: PythonStream; text: string };
export type FromWorker =
  | { type: "ready" }
  | { type: "output"; chunks: OutputChunk[] }
  | { type: "waiting" }
  | { type: "exit"; status: number }
  | { type: "failed"; text: string };

const scope = self as unknown as {
  postMessage(message: FromWorker): void;
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
};

// ---- output, batched: one message per burst rather than one per print ----
const FLUSH_BYTES = 4096;
const FLUSH_MS = 30;
let pending: OutputChunk[] = [];
let pendingBytes = 0;
let lastFlush = Date.now();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  if (flushTimer !== null) { clearTimeout(flushTimer); flushTimer = null; }
  if (!pending.length) return;
  scope.postMessage({ type: "output", chunks: pending });
  pending = [];
  pendingBytes = 0;
  lastFlush = Date.now();
}

function write(stream: PythonStream, text: string) {
  if (!text) return;
  const last = pending[pending.length - 1];
  if (last && last.stream === stream) last.text += text;
  else pending.push({ stream, text });
  pendingBytes += text.length;
  // A long computation never returns to the event loop, so the clock is checked here too.
  if (pendingBytes >= FLUSH_BYTES || Date.now() - lastFlush >= FLUSH_MS) flush();
  else if (flushTimer === null) flushTimer = setTimeout(flush, FLUSH_MS);
}

// ---- the keyboard: lines typed ahead wait here until the program asks ----
const typedLines: string[] = [];
let inputEnded = false;
let waitingFor: ((line: string | null) => void) | null = null;

function nextLine(): Promise<string | null> {
  if (typedLines.length) return Promise.resolve(typedLines.shift()!);
  if (inputEnded) return Promise.resolve(null);
  flush();
  scope.postMessage({ type: "waiting" });
  return new Promise((resolve) => { waitingFor = resolve; });
}

function deliver() {
  if (!waitingFor) return;
  if (typedLines.length) { const resolve = waitingFor; waitingFor = null; resolve(typedLines.shift()!); }
  else if (inputEnded) { const resolve = waitingFor; waitingFor = null; resolve(null); }
}

// ---- start Python now; run when asked ----
const ready: Promise<PythonRunner | null> = (async () => {
  try {
    const { loadPyodide } = await import(/* @vite-ignore */ `${PYODIDE_URL}pyodide.mjs`) as { loadPyodide: (options: object) => Promise<PyodideAPI> };
    const runner = await startPython(loadPyodide, { indexURL: PYODIDE_URL });
    scope.postMessage({ type: "ready" });
    return runner;
  } catch (error) {
    scope.postMessage({ type: "failed", text: `Python could not start: ${error instanceof Error ? error.message : String(error)}\nCheck the internet connection, then press Run again.\n` });
    return null;
  }
})();

scope.onmessage = async (event) => {
  const message = event.data;
  if (message.type === "input") {
    // The console sends what was typed with its newline; a paste may hold several lines.
    const lines = message.text.split("\n");
    if (lines[lines.length - 1] === "") lines.pop();
    typedLines.push(...lines);
    deliver();
  } else if (message.type === "eof") {
    inputEnded = true;
    deliver();
  } else if (message.type === "run") {
    const runner = await ready;
    if (!runner) return;
    let status = 1;
    try {
      status = await runner.run(message.files, message.start, { write, nextLine });
    } catch (error) {
      write("err", `${error instanceof Error ? error.message : String(error)}\n`);
    }
    flush();
    scope.postMessage({ type: "exit", status });
  }
};
