/* Guard which file names "+ File" accepts, per kind of project.

   A Java project refused every .java file, because the list of allowed
   endings was the web project's: a student could not add a second class.
   Java also names a public class after its file, so a .java name that no
   class can have is refused up front rather than failing at every Run.

       node test/file-names.mjs
*/
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const here = fileURLToPath(new URL(".", import.meta.url));
let failures = 0;
const check = (label, passed, detail) => {
  if (passed) console.log("  ok    " + label);
  else { failures++; console.log("  FAIL  " + label + (detail ? "\n        -> " + detail : "")); }
};

/* The real module, with React bundled in (the tree's component is never rendered here). */
const bundled = buildSync({ entryPoints: [here + "../src/FileTree.tsx"], bundle: true, format: "esm", write: false, jsx: "automatic", logLevel: "silent" });
const { checkPath } = await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"));

const existing = ["Main.java", "NOTES.md"];
const accepts = (path, kind) => check(`${kind} project accepts ${path}`, checkPath(path, existing, kind) === null, checkPath(path, existing, kind));
const refuses = (path, kind) => check(`${kind} project refuses ${path}`, checkPath(path, existing, kind) !== null);

accepts("Enemy.java", "java");
accepts("shapes/Circle.java", "java");
accepts("Player_2.java", "java");
accepts("scores.txt", "java");
refuses("my-enemy.java", "java");       // no class can be called my-enemy
refuses("2Player.java", "java");        // nor start with a digit
refuses("Enemy.JAVA", "java");          // javac wants .java
refuses("style.css", "java");           // a web file has nothing to do in a Java project
refuses("Main.java", "java");           // already there
accepts("style.css", "web");
accepts("css/style.css", "web");
refuses("Enemy.java", "web");           // nothing in a web project runs Java
check("the default kind is web", checkPath("style.css", existing) === null && checkPath("Enemy.java", existing) !== null);

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
