import { useEffect, useRef, useState } from "react";
import type { FromWorker, ToWorker } from "./lib/python/worker";
import { MAX_CONSOLE_CHARACTERS, endsWithNewline, renderSegments, type Segment, type Stream } from "./ConsoleText";

/* The Python console: a terminal, the way `python main.py` is run in one.
   Python (Pyodide) runs in a worker (src/lib/python/worker.ts), so a
   `while True:` never freezes the editor and Stop throws the worker away.

   Starting Python takes a second or two (and the first time ever, a download),
   so a worker is always kept started and waiting: Run hands the program to it,
   and the moment that program ends a fresh one starts for the next run. Each
   run gets a fresh Python, as each `python main.py` does. */

type Status = "idle" | "starting" | "running" | "waiting" | "finished" | "failed" | "stopped";
type ProjectFile = { name: string; source: string };

/** The file Run starts: the .py file open in the editor, else main.py, else the first .py file. */
export function startFile(files: Record<string, string>, active?: string): string | null {
  const python = Object.keys(files).filter((name) => name.endsWith(".py")).sort();
  if (active && python.includes(active)) return active;
  if (python.includes("main.py")) return "main.py";
  return python[0] ?? null;
}

function projectFiles(files: Record<string, string>): ProjectFile[] {
  return Object.keys(files).sort().map((name) => ({ name, source: files[name] }));
}

function sameFiles(first: ProjectFile[], second: ProjectFile[]) {
  return first.length === second.length
    && first.every((file, index) => file.name === second[index].name && file.source === second[index].source);
}

/** `active` is the file open in the editor: Run starts there when it is a .py file. */
export function PythonRunPanel({ files, active }: { files: Record<string, string>; active?: string }) {
  const workerRef = useRef<Worker | null>(null);
  const readyRef = useRef(false);        // the current worker has Python started
  const usedRef = useRef(false);         // the current worker has been given a program
  const segmentsRef = useRef<Segment[]>([]);
  const lengthRef = useRef(0);
  const frameRef = useRef(0);
  const [, setVersion] = useState(0);
  const [status, setStatus] = useState<Status>("idle");
  const [exitStatus, setExitStatus] = useState(0);
  const [ran, setRan] = useState<{ start: string; files: ProjectFile[] } | null>(null);
  const [typed, setTyped] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const live = status === "starting" || status === "running" || status === "waiting";
  const start = startFile(files, active);
  const current = projectFiles(files);
  const ranThis = ran !== null && ran.start === start;
  const stale = ranThis && !sameFiles(ran!.files, current);

  function redraw() {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => { frameRef.current = 0; setVersion((version) => version + 1); });
  }
  function append(stream: Stream, text: string) {
    if (!text) return;
    const segments = segmentsRef.current;
    const last = segments[segments.length - 1];
    if (last && last.stream === stream) last.text += text;
    else segments.push({ stream, text });
    lengthRef.current += text.length;
    while (lengthRef.current > MAX_CONSOLE_CHARACTERS && segments.length) {
      const extra = lengthRef.current - MAX_CONSOLE_CHARACTERS;
      const first = segments[0];
      if (first.text.length <= extra) { segments.shift(); lengthRef.current -= first.text.length; }
      else { first.text = first.text.slice(extra); lengthRef.current -= extra; }
    }
    redraw();
  }
  function clear() { segmentsRef.current = []; lengthRef.current = 0; redraw(); }
  function send(message: ToWorker) { workerRef.current?.postMessage(message); }

  /** Start a Python that waits for its program. */
  function warmUp() {
    workerRef.current?.terminate();
    const worker = new Worker(new URL("./lib/python/worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    readyRef.current = false;
    usedRef.current = false;
    worker.onmessage = (event: MessageEvent<FromWorker>) => {
      if (workerRef.current !== worker) return;     // one already replaced
      const message = event.data;
      if (message.type === "ready") {
        readyRef.current = true;
        if (usedRef.current) setStatus((now) => now === "starting" ? "running" : now);
      } else if (message.type === "failed") {
        if (usedRef.current) { append("err", message.text); setStatus("failed"); setExitStatus(0); }
        worker.terminate();
        workerRef.current = null;                    // the next Run tries again
      } else if (message.type === "output") {
        for (const chunk of message.chunks) append(chunk.stream, chunk.text);
      } else if (message.type === "waiting") {
        setStatus("waiting");
      } else if (message.type === "exit") {
        setExitStatus(message.status);
        setStatus(message.status === 0 ? "finished" : "failed");
        warmUp();                                    // ready for the next run
      }
    };
    worker.onerror = (event) => {
      if (workerRef.current !== worker) return;
      if (usedRef.current) { append("err", `The Python runner could not start: ${event.message || "unknown error"}\n`); setStatus("failed"); }
      worker.terminate();
      workerRef.current = null;
    };
  }

  function run() {
    if (!workerRef.current || usedRef.current) warmUp();
    clear();
    setTyped("");
    setRan({ start: start ?? "", files: current });
    if (!start) {
      append("err", "There is no .py file in this project to run.\n");
      setStatus("failed");
      setExitStatus(0);
      return;
    }
    usedRef.current = true;
    if (!readyRef.current) append("note", "Starting Python... (the very first time, this downloads it)\n");
    setStatus(readyRef.current ? "running" : "starting");
    send({ type: "run", files: current, start });
  }

  function stop() {
    if (!live) return;
    append("system", (endsWithNewline(segmentsRef.current) ? "" : "\n") + "Stopped.\n");
    setStatus("stopped");
    warmUp();
  }

  function submitLine() {
    if (!live) return;
    append("in", typed + "\n");
    send({ type: "input", text: typed + "\n" });
    setTyped("");
    setStatus((now) => now === "waiting" ? "running" : now);
  }

  useEffect(() => {
    warmUp();
    return () => { workerRef.current?.terminate(); workerRef.current = null; cancelAnimationFrame(frameRef.current); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); run(); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Keep the newest line in view, and the cursor where the program is asking.
  useEffect(() => {
    const body = bodyRef.current;
    if (body) body.scrollTop = body.scrollHeight;
  });
  useEffect(() => {
    if (status === "waiting") inputRef.current?.focus({ preventScroll: true });
  }, [status]);

  const segments = segmentsRef.current;
  const statusText = status === "starting" ? "Starting Python"
    : status === "running" ? "Running"
    : status === "waiting" ? "Waiting for you to type"
    : status === "finished" ? "Finished"
    : status === "failed" ? (exitStatus === 0 ? "Did not run" : exitStatus === 1 ? "Ended with an error" : `Ended with exit status ${exitStatus}`)
    : status === "stopped" ? "Stopped" : "";
  const statusClass = status === "starting" ? "running" : status;

  return <section className="preview-panel java-panel">
    <div className="preview-top">
      <strong>Python console</strong>
      {start && <span className="java-file" title="Run starts this file">{start}</span>}
      {stale && <span className="stale-hint">Your code changed since you last ran it</span>}
      {statusText && <span className={`java-status ${statusClass}`}>{statusText}</span>}
      <button className={stale || !ranThis || !live ? "primary compact" : "text-button"} onClick={run}
              title={`Run ${start ?? "main.py"} (Ctrl+Enter)`}>{ranThis ? "Run again" : "▶ Run"}</button>
      {live && <button className="text-button" onClick={stop}>Stop</button>}
      {!live && segments.length > 0 && <button className="text-button" onClick={clear}>Clear</button>}
    </div>
    <div className="java-console" ref={bodyRef}
         onMouseUp={() => { if (live && !window.getSelection()?.toString()) inputRef.current?.focus({ preventScroll: true }); }}>
      {!ran && segments.length === 0
        ? <div className="java-idle">
            <p>Press <strong>{"▶"} Run</strong> (or Ctrl+Enter) to run <code>{start ?? "main.py"}</code>, the file open in the editor.</p>
            <p className="muted">Anything your program prints appears here. When it calls <code>input()</code>, type your answer here and press Enter.</p>
          </div>
        : <pre className="java-output">
            {renderSegments(segments)}
            {live && <input ref={inputRef} className="java-stdin" value={typed} spellCheck={false} autoComplete="off"
                            aria-label="Type input for your program" size={Math.max(typed.length + 1, 2)}
                            onChange={(event) => setTyped(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") { event.preventDefault(); submitLine(); }
                              // Ctrl+D (Ctrl+Z on Windows) ends the input, as it does in a terminal.
                              else if (event.ctrlKey && (event.key === "d" || event.key === "z") && !typed) {
                                event.preventDefault(); send({ type: "eof" });
                              }
                            }} />}
          </pre>}
    </div>
  </section>;
}
