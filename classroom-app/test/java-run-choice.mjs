/* Guard which files a Java run compiles when a project holds several programs.

   A student's project held day.java and daysofweek.java, two separate
   programs. daysofweek.java had its main misnamed. Pressing Run on it pulled
   day.java in, because "a day of the week" in a println "named" the class
   day, and the compiler, finding no main in daysofweek, started day's main
   instead. The student typed 9 into the wrong program and read its "Error".

   A run now finds its files the way javac does: start from the open file, and
   for each class the code uses that nothing declares, add the file named after
   it (class Hour lives in Hour.java). A string, a comment or a variable that
   happens to share a class's name brings nothing along, and a missing main is
   reported as missing.

       node test/java-run-choice.mjs
*/
import { loadJava, runJava } from "./java-load.mjs";

let failures = 0;
const check = (label, passed, detail) => {
  if (passed) console.log("  ok    " + label);
  else { failures++; console.log("  FAIL  " + label + (detail !== undefined ? "\n        -> " + JSON.stringify(detail) : "")); }
};

const java = await loadJava();
const lines = (...source) => source.join("\n") + "\n";

const sources = {
  "Main.java": lines(
    "public class Main {",
    "  public static void main(String[] args) {",
    '    System.out.println("Main program");',
    "  }",
    "}"),
  "Hour.java": lines(
    "public class Hour {",
    "  public static void main(String[] args) {",
    '    System.out.println("Hour program");',
    "  }",
    "  public int minutes() { return 60; }",
    "}"),
  "Clock.java": lines(
    "public class Clock {",
    "  // Each Hour has sixty minutes.",
    "  public static void tick(String[] args) {",
    '    System.out.println("One Hour passes, then another Hour");',
    "    char hour = 'H';",
    "  }",
    "}"),
  "Timer.java": lines(
    "public class Timer {",
    "  public static void main(String[] args) {",
    "    Hour.main(args);",
    '    System.out.println("Timer program");',
    "  }",
    "}"),
  "Alarm.java": lines(
    "public class Alarm {",
    "  public static void main(String[] args) {",
    "    Timer.main(args);",
    "    Hour first = new Hour();",
    '    System.out.println("Alarm after " + first.minutes());',
    "  }",
    "}"),
  "Shadow.java": lines(
    "public class Shadow {",
    "  public static void main(String[] args) {",
    "    int Hour = 3;",
    "    String day = \"Monday\";",
    '    System.out.println(Hour + " " + day);',
    "  }",
    "}"),
  "Typo.java": lines(
    "public class Typo {",
    "  public static void main(String[] args) {",
    "    int hours = 3;",
    "    System.out.println(huors);",
    "  }",
    "}"),
  "Undeclared.java": lines(
    "public class Undeclared {",
    "  public static void main(String[] args) {",
    "    System.out.println(day);",
    "  }",
    "}"),
  "Pair.java": lines(
    "public class Pair {",
    "  public static void helper() {}",
    "}",
    "class PairRunner {",
    "  public static void main(String[] args) {",
    '    System.out.println("PairRunner program");',
    "  }",
    "}"),
  // The student's project, as it was: a misnamed main beside a program called day.
  "day.java": lines(
    "import java.util.Scanner;",
    "public class day {",
    "  public static void main(String[] args) {",
    "    Scanner input = new Scanner(System.in);",
    "    int number = input.nextInt();",
    '    System.out.println("Error");',
    "  }",
    "}"),
  "daysofweek.java": lines(
    "import java.util.Scanner;",
    "public class daysofweek {",
    "  public static void daysofweek(String[] args) {",
    "    Scanner sc = new Scanner(System.in);",
    '    System.out.println("Enter a number from 1-7 for the corresponding day of the week");',
    "    int weekNumber = sc.nextInt();",
    "  }",
    "}"),
  "Broken.java": lines(
    "public class Broken {",
    "  public static void main(String[] args) {",
    "    Hour.main(args)",
    "  }",
    "}"),
  "NOTES.md": "Hour Timer day\n",
};
const files = Object.entries(sources).map(([name, source]) => ({ name, source }));
const chosen = (start) => java.programFiles(files, start).map((file) => file.name);
const expectFiles = (label, start, expected) => {
  const got = chosen(start);
  check(label, JSON.stringify(got) === JSON.stringify(expected), got);
};

expectFiles("a class named only in a string or a comment is not pulled in", "Clock.java", ["Clock.java"]);
expectFiles("a variable named like a file's class is not pulled in", "Shadow.java", ["Shadow.java"]);
expectFiles("a misspelled variable fetches no file", "Typo.java", ["Typo.java"]);
expectFiles("an undeclared variable named like a file's class fetches no file", "Undeclared.java", ["Undeclared.java"]);
expectFiles("the file named after a class the code uses is pulled in", "Timer.java", ["Timer.java", "Hour.java"]);
expectFiles("and the files those use, in turn", "Alarm.java", ["Alarm.java", "Timer.java", "Hour.java"]);
expectFiles("\"a day of the week\" does not pull in day.java", "daysofweek.java", ["daysofweek.java"]);
expectFiles("a file that does not parse runs alone, to show its error", "Broken.java", ["Broken.java"]);
expectFiles("with no .java file open, the run starts at Main.java", "NOTES.md", ["Main.java"]);
check("a project with no .java file has nothing to run", java.programFiles([{ name: "NOTES.md", source: "" }], "NOTES.md").length === 0);

const compileFrom = (start) => java.compileJava(java.programFiles(files, start));
const runFrom = async (start, typed = []) => {
  const compiled = compileFrom(start);
  return compiled.ok ? (await runJava(java, compiled.code, typed)).output : compiled.text;
};

const misnamed = compileFrom("Clock.java");
check("a file whose main is missing says so", !misnamed.ok && misnamed.text.includes("can't find main(String[]) method in class: Clock"), misnamed.text);
const student = compileFrom("daysofweek.java");
check("the student's misnamed main is reported, not day's main started", !student.ok && student.text.includes("class: daysofweek"), student.text);

// Even handed another program's file, the compiler does not start that one's main.
const handedBoth = java.compileJava([{ name: "Clock.java", source: sources["Clock.java"] }, { name: "Hour.java", source: sources["Hour.java"] }]);
check("another file's main is never started instead", !handedBoth.ok && handedBoth.text.includes("class: Clock"), handedBoth);

check("a program that calls another file's class runs its own main", await runFrom("Timer.java") === "Hour program\nTimer program\n", await runFrom("Timer.java"));
check("a program three files deep runs", await runFrom("Alarm.java") === "Hour program\nTimer program\nAlarm after 60\n", await runFrom("Alarm.java"));
check("a variable may share a class's name", await runFrom("Shadow.java") === "3 Monday\n", await runFrom("Shadow.java"));
check("a main in a second class of the same file still runs", await runFrom("Pair.java") === "PairRunner program\n", await runFrom("Pair.java"));
const typo = compileFrom("Typo.java");
check("a misspelled variable is still a compile error", !typo.ok && typo.text.includes("huors"), typo.text);

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
