import type { ReactNode } from "react";

/* What the Java and Python consoles share: how a program's output is held and
   drawn - its streams, the ANSI colours a console game prints, and a clear
   screen (ESC[2J) wiping what came before. The classes keep their java- names
   because the stylesheet already draws them. */

export type Stream = "out" | "err" | "in" | "note" | "system";
export type Segment = { stream: Stream; text: string };

/** A program that prints forever keeps only the tail, as a terminal's scrollback does. */
export const MAX_CONSOLE_CHARACTERS = 200_000;

export function endsWithNewline(segments: Segment[]) {
  const last = segments[segments.length - 1];
  return !last || last.text.endsWith("\n");
}

// ---- ANSI colours: the escapes a Java console game uses --------------------------
type Style = { bold: boolean; foreground: number | null; background: number | null };
const PLAIN: Style = { bold: false, foreground: null, background: null };

function applyCodes(style: Style, codes: number[]): Style {
  let next = { ...style };
  if (!codes.length) codes = [0];
  for (const code of codes) {
    if (code === 0) next = { ...PLAIN };
    else if (code === 1) next.bold = true;
    else if (code === 22) next.bold = false;
    else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) next.foreground = code;
    else if (code === 39) next.foreground = null;
    else if ((code >= 40 && code <= 47) || (code >= 100 && code <= 107)) next.background = code;
    else if (code === 49) next.background = null;
  }
  return next;
}

function styleClass(stream: Stream, style: Style) {
  const classes = [`java-${stream}`];
  if (style.bold) classes.push("ansi-bold");
  if (style.foreground !== null) classes.push(`ansi-fg-${style.foreground}`);
  if (style.background !== null) classes.push(`ansi-bg-${style.background}`);
  return classes.join(" ");
}

// eslint-disable-next-line no-control-regex
const ESCAPE = /\u001B\[([0-9;?]*)([A-Za-z])/g;

export function renderSegments(segments: Segment[]): ReactNode[] {
  const nodes: ReactNode[] = [];
  let style = PLAIN;
  let key = 0;
  // A program that clears the screen (ESC[2J) gets a clear console: only what follows is shown.
  let start = 0;
  segments.forEach((segment, index) => {
    if ((segment.stream === "out" || segment.stream === "err") && /\u001B\[2J/.test(segment.text)) start = index;
  });
  for (const segment of segments.slice(start)) {
    let text = segment.text.replace(/\r\n/g, "\n");
    if (segment.stream !== "out" && segment.stream !== "err") {
      nodes.push(<span key={key++} className={`java-${segment.stream}`}>{text}</span>);
      continue;
    }
    if (segment === segments[start]) {
      const clearAt = text.lastIndexOf("\u001B[2J");
      if (clearAt >= 0) text = text.slice(clearAt);
    }
    let last = 0;
    ESCAPE.lastIndex = 0;
    for (let match = ESCAPE.exec(text); match; match = ESCAPE.exec(text)) {
      if (match.index > last) nodes.push(<span key={key++} className={styleClass(segment.stream, style)}>{text.slice(last, match.index)}</span>);
      if (match[2] === "m") style = applyCodes(style, match[1].split(";").filter(Boolean).map(Number));
      last = ESCAPE.lastIndex;
    }
    if (last < text.length) nodes.push(<span key={key++} className={styleClass(segment.stream, style)}>{text.slice(last)}</span>);
  }
  return nodes;
}
