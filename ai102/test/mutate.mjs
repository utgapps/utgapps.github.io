/* Break one line at a time and confirm a check notices.
   If a mutation passes, that check is decorative. */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const JS = "script.js";
const MUTATIONS = [
  ["the stylesheet link", 1, "index.html", '<link rel="stylesheet" href="style.css">', ""],
  ["the story box's own style (a line must not become a box)", 1, "style.css", "#story {", ".story {"],
  ["copying the items, so taking one never changes the world", 2, JS, "[...WORLD.places[id].items]", "WORLD.places[id].items"],
  ["saying no to a way that is not there", 3, JS, "if (!next) { return 'You cannot go ' + direction + ' from here.'; }", "if (!next) { next = 'beach'; }"],
  ["moving the player", 3, JS, "game.place = next;", ""],
  ["clearing the input box", 3, JS, "promptBox.value = '';", ""],
  ["the empty message guard", 3, JS, "if (text === '' || sendButton.disabled) { return; }", ""],
  ["turning the Go button back on", 3, JS, "sendButton.disabled = false;", ""],
  ["emptying the ground when coins are taken", 4, JS, "game.coinsLying[game.place] = 0;", ""],
  ["checking the thing is really here", 4, JS, "if (!here.includes(item)) { return 'There is no ' + name + ' here.'; }", ""],
  ["sending the key", 5, JS, "'Authorization': 'Bearer ' + API_KEY", ""],
  ["checking the server said yes", 5, JS, "if (!res.ok) { throw new Error(data.error.message); }", ""],
  ["telling the narrator what really happened", 5, JS, "facts.join(' ')", "''"],
  ["surviving a reply that is not JSON", 6, JS, "return null;\n  }\n}", "throw problem;\n  }\n}"],
  ["checking the story is really text", 6, JS, "!told || typeof told.story !== 'string'", "false"],
  ["only three idea buttons", 6, JS, "ideas.slice(0, 3)", "ideas"],
  ["telling the AI what each tool did", 8, JS, "messages.push({ role: 'tool', tool_call_id: call.id, content: fact });", ""],
  ["stopping when it asks for the same thing twice", 8, JS, "if (asked === lastAsked) { break; }", ""],
  ["the limit on rounds", 8, JS, "round < 4", "round < 40"],
  ["waiting when the server says slow down", 8, JS, "if (res.status === 429) {", "if (false) {"],
  ["the oar helping in a fight", 9, JS, "(game.carrying.includes('oar') ? 2 : 0)", "0"],
  ["the crab guarding the lens", 9, JS, "WORLD.creatures[guard].guards === item", "false"],
  ["waking up after fainting", 9, JS, "game.place = WORLD.start;", ""],
  ["the locked door", 10, JS, "place.locked === direction && !game.finished.includes(place.needs)", "false"],
  ["telling the AI the door is locked", 10, JS, "' is locked.'", "''"],
  ["using a thing up", 10, JS, "game.carrying.splice(game.carrying.indexOf(item), 1);\n  return job.says;", "return job.says;"],
  ["a job only counting once", 10, JS, "!job || game.finished.includes(job.goal)", "!job"],
  ["winning", 10, JS, "if (game.finished.length === WORLD.jobs.length) {", "if (false) {"],
  ["winning only once", 10, JS, "game.finished.push('the end');", ""],
  ["a person knowing who they are", 11, JS, "person.persona + SPEECH", "SPEECH"],
  ["a person remembering you", 11, JS, "memories[id].push({ role: 'user', content: String(words) });", ""],
  ["only talking to people who are here", 11, JS, "if (!id) { return 'There is nobody called ' + name + ' here.'; }\n  const person", "const person"],
  ["paying for things", 12, JS, "game.coins -= price;", ""],
  ["checking you can afford it", 12, JS, "if (game.coins < price) {", "if (false) {"],
  ["a dropped coin landing on the ground", 12, JS, "game.coinsLying[game.place] += 1;", ""],
  ["putting the wrong tool right", 12, JS, "if (job && game.carrying.includes(item)) { return use(item); }", ""],
  ["needing to carry it first", 12, JS, "if (job && game.carrying.includes(item))", "if (job)"],
  ["what you said counting for more than where you are", 13, JS, "score += 10;", "score += 1;"],
  ["only the best two pages", 13, JS, "matches.slice(0, 2)", "matches"],
  ["asking the referee", 14, JS, "told ? await findProblem(facts, told.story) : ''", "''"],
  ["hiding a story the referee stopped", 14, JS, "if (told && !problem) {", "if (told) {"],
  ["letting the story through when the referee makes no sense", 14, JS, "!verdict || verdict.ok !== false", "verdict && verdict.ok !== false"],
];

let missed = 0;
for (const [label, week, file, find, replacement] of MUTATIONS) {
  let output = "", code = 0;
  try {
    output = execFileSync(process.execPath, [fileURLToPath(new URL("run.mjs", import.meta.url))], {
      encoding: "utf8", timeout: 240000,
      env: { ...process.env, MUTATE: [week, file, find, replacement].join("|||") },
    });
  } catch (error) {
    output = (error.stdout || "") + (error.stderr || "");
    code = error.status;
  }
  if (code === 2) { console.log(`  ??      ${label} - the mutation did not apply`); missed++; continue; }
  const failed = [...output.matchAll(/^  FAIL  (.+)$/gm)].map((match) => match[1]);
  // A non-zero exit is not proof by itself: a harness that crashed exits non-zero too.
  if (failed.length === 0) {
    console.log(`  MISSED  ${label} (week ${week}) - ${code === 0 ? "every check still passed" : `the harness crashed (exit ${code})`}`);
    missed++;
  } else {
    console.log(`  caught  ${label} (week ${week}) -> ${failed.length} red: ${failed.slice(0, 2).join("; ")}`);
  }
}
console.log(`\n${MUTATIONS.length} deliberate breakages, ${missed} slipped through unnoticed`);
process.exit(missed ? 1 : 0);
