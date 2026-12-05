/* Guard which program the Java console runs when a project holds several.

   A student's project held day.java and daysofweek.java, two separate
   programs. daysofweek.java had its main misnamed. Pressing Run on it pulled
   day.java in, because "a day of the week" in a println "named" the class
   day, and the compiler, finding no main in daysofweek, started day's main
   instead. The student typed 9 into the wrong program and read its "Error".

   Run starts the open file's program and nothing else's: other files come
   along only when code (not a string, not a comment) uses their class, and a
   missing main is reported as missing.

       node test/java-run-choice.mjs
*/
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { loadJava, runJava } from "./java-load.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
let failures = 0;
const check = (label, passed, detail) => {
  if (passed) console.log("  ok    " + label);
  else { failures++; console.log("  FAIL  " + label + (detail !== undefined ? "\n        -> " + JSON.stringify(detail) : "")); }
};

const bundled = buildSync({ entryPoints: [here + "../src/JavaRunPanel.tsx"], bundle: true, format: "esm", write: false, jsx: "automatic", logLevel: "silent" });
const { runnableFiles } = await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"));
const java = await loadJava();

const files = {
  "Hour.java": 'public class Hour {\n  public static void main(String[] args) {\n    System.out.println("Hour program");\n  }\n}\n',
  "Clock.java": [
    "public class Clock {",
    "  // Each Hour has sixty minutes.",
    "  public static void tick(String[] args) {",
    '    System.out.println("One Hour passes, then another Hour");',
    "    char hour = 'H';",
    "  }",
    "}",
  ].join("\n") + "\n",
  "Timer.java": [
    "public class Timer {",
    "  public static void main(String[] args) {",
    "    Hour.main(args);",
    '    System.out.println("Timer program");',
    "  }",
    "}",
  ].join("\n") + "\n",
  "Pair.java": [
    "public class Pair {",
    "  public static void helper() {}",
    "}",
    "class PairRunner {",
    "  public static void main(String[] args) {",
    '    System.out.println("PairRunner program");',
    "  }",
    "}",
  ].join("\n") + "\n",
};
const names = (list) => list.map((file) => file.name);

check("a class named only in a string or a comment is not pulled in", JSON.stringify(names(runnableFiles(files, "Clock.java"))) === '["Clock.java"]', names(runnableFiles(files, "Clock.java")));
check("a class the code uses is pulled in", JSON.stringify(names(runnableFiles(files, "Timer.java"))) === '["Timer.java","Hour.java"]', names(runnableFiles(files, "Timer.java")));

const misnamed = java.compileJava(runnableFiles(files, "Clock.java"));
check("a file whose main is missing says so", !misnamed.ok && misnamed.text.includes("can't find main(String[]) method in class: Clock"), misnamed.text);

// Even handed another program's file, the compiler does not start that one's main.
const handedBoth = java.compileJava([{ name: "Clock.java", source: files["Clock.java"] }, { name: "Hour.java", source: files["Hour.java"] }]);
check("another file's main is never started instead", !handedBoth.ok && handedBoth.text.includes("class: Clock"), handedBoth);

const timer = java.compileJava(runnableFiles(files, "Timer.java"));
const timerRun = timer.ok ? await runJava(java, timer.code) : { output: timer.text };
check("a program that calls another file's class runs its own main", timerRun.output === "Hour program\nTimer program\n", timerRun.output);

const pair = java.compileJava(runnableFiles(files, "Pair.java"));
const pairRun = pair.ok ? await runJava(java, pair.code) : { output: pair.text };
check("a main in a second class of the same file still runs", pairRun.output === "PairRunner program\n", pairRun.output);

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
