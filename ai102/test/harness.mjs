/* What every AI102 test needs: the fifteen weeks, a pretend browser to open them
   in, and a scripted stand-in for the AI.

   The stand-in answers in the shapes the school gateway uses, and it keeps every
   request, so a check can look at what was SENT instead of guessing from what
   appeared on the page. */

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

// jsdom is the one dependency. AI101's copy will do if there is none here.
const here = new URL("./", import.meta.url);
const own = existsSync(new URL("node_modules/jsdom", here)) ? here : new URL("../../ai101/test/", import.meta.url);
const { JSDOM, VirtualConsole } = createRequire(new URL("package.json", own))("jsdom");

export const { weeks: WEEKS, steps: STEPS } = JSON.parse(readFileSync(new URL("milestones.json", here), "utf8"));

// mutate.mjs breaks one line and expects the suite to notice.
if (process.env.MUTATE) {
  const [from, file, find, replacement] = process.env.MUTATE.split("|||");
  let applied = false;
  for (let week = Number(from); week <= 15; week++) {
    const before = WEEKS[week][file];
    WEEKS[week][file] = before.split(find).join(replacement);
    applied = applied || WEEKS[week][file] !== before;
  }
  if (!applied) { console.error("MUTATION DID NOT APPLY"); process.exit(2); }
}

let passed = 0;
const failed = [];
export function check(label, ok, detail) {
  if (ok) { passed++; if (process.env.VERBOSE) console.log("  ok    " + label); return; }
  failed.push(label);
  const got = typeof detail === "string" ? detail : JSON.stringify(detail);
  console.log("  FAIL  " + label + (detail === undefined ? "" : "\n          got: " + String(got).slice(0, 400)));
}
export const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

const TESTS = [];
export const test = (label, body) => TESTS.push([label, body]);
export async function runTests() {
  for (const [label, body] of TESTS) {
    try { await body(); } catch (error) { check(`${label} (crashed)`, false, error.stack.split("\n").slice(0, 3).join(" | ")); }
  }
  console.log(`\n${passed} checks passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
}

/* ------------------------------------------------------------ the stand-in AI */

let nextId = 0;
export const wants = (name, args = {}) =>
  ({ id: "call-" + (++nextId), type: "function", function: { name, arguments: JSON.stringify(args) } });
export const move = (direction) => wants("move", { direction });
export const take = (item) => wants("take", { item });
const TELLS = JSON.stringify({ story: "STORY TOLD", ideas: ["idea one", "idea two", "idea three"] });

/* Which of the game's jobs is this request? Told apart by what it carries. */
function jobOf(body) {
  if (body.tools) return "choose";
  const system = body.messages[0].content;
  if (system.includes("referee")) return "referee";
  if (system.includes("narrator")) return "narrate";
  return "talk";
}

function makeGateway(requests, ai) {
  return async function (url, init) {
    const body = JSON.parse(init.body);
    const job = jobOf(body);
    requests.push({ url: String(url), method: init.method, headers: init.headers, body, job });
    // The real gateway refuses a message list longer than this, so this does too.
    const length = body.messages.reduce((total, message) => total + (message.content || "").length, 0);
    const refuse = (status, message, headers = {}) =>
      ({ ok: false, status, headers: new Map(Object.entries(headers)), json: async () => ({ error: { message } }) });
    if (length > 4000) return refuse(400, "Your conversation is too long");
    if (ai.down) throw new TypeError("Failed to fetch");
    if (ai.statuses && ai.statuses.length) {
      const status = ai.statuses.shift();
      if (status !== 200) return refuse(status, "said no: " + status, ai.headers);
    }
    let message = { role: "assistant", content: "" };
    if (job === "choose") {
      const round = ai.rounds.length ? ai.rounds.shift() : "DONE";
      message = Array.isArray(round) ? { role: "assistant", content: null, tool_calls: round } : { role: "assistant", content: round };
    }
    if (job === "narrate") message.content = ai.story ?? (ai.plainStory ? "STORY TOLD" : TELLS);
    if (job === "talk") message.content = typeof ai.talk === "function" ? ai.talk(body) : (ai.talk ?? " Hello there. ");
    if (job === "referee") message.content = ai.referee ?? '{"ok": true}';
    return { ok: true, status: 200, headers: new Map(), json: async () => ({ choices: [{ message }] }) };
  };
}

/* --------------------------------------------------------------- one browser */

// The same inlining the classroom preview does, in the same places.
function assemble(files) {
  const html = files["index.html"]
    .replace(/<link\b[^>]*href="([^"]+)"[^>]*>/gi, (tag, name) => (files[name] === undefined ? tag : `<style>${files[name]}</style>`))
    .replace(/<script\b[^>]*src="([^"]+)"[^>]*>\s*<\/script>/gi, (tag, name) => (files[name] === undefined ? tag : `<script>${files[name]}</script>`));
  return `<!doctype html><html><head><meta charset="utf-8"></head><body>${html}</body></html>`;
}

export const rest = (ms) => new Promise((done) => setTimeout(done, ms));

// Wait until the game has finished its turn: the Go button comes back on.
export async function settle(game) {
  await rest(5);
  for (let tries = 0; tries < 400 && game.id("send") && game.id("send").disabled; tries++) await rest(5);
  await rest(5);
}

export function open(files, ai = {}) {
  ai.rounds = ai.rounds || [];
  const game = { requests: [], logs: [], errors: [], ai, files };
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("log", (...args) => game.logs.push(args.join(" ")));
  virtualConsole.on("jsdomError", (error) => { if (!/Not implemented/.test(error.message)) game.errors.push(error.message.split("\n")[0]); });
  game.dom = new JSDOM(assemble(files), {
    runScripts: "dangerously", virtualConsole, pretendToBeVisual: true,
    beforeParse(window) { window.fetch = makeGateway(game.requests, ai); },
  });
  game.window = game.dom.window;
  game.document = game.window.document;
  game.id = (name) => game.document.getElementById(name);
  game.text = (name) => (game.id(name) ? game.id(name).textContent : null);
  game.lines = (kind) => [...game.document.querySelectorAll("#story .line" + (kind ? "." + kind : ""))].map((line) => line.textContent);
  game.last = (kind) => game.lines(kind).at(-1);
  game.ideas = () => [...game.document.querySelectorAll("#ideas button")];
  game.goals = () => [...game.document.querySelectorAll("#goals li")].map((item) => item.textContent);
  game.state = (expression = "game") => game.window.eval(expression);
  game.jobs = () => game.requests.map((request) => request.job);
  game.sent = (job) => game.requests.find((request) => request.job === job)?.body;
  game.type = async (words) => {
    game.id("prompt").value = words;
    game.id("composer").requestSubmit();
    await settle(game);
  };
  // One turn: what the player types, and what the AI asks for, round by round.
  // Hands back the facts that turn produced.
  game.turn = async (words, ...rounds) => {
    ai.rounds = rounds;
    game.requests.length = 0;
    const before = game.lines("fact").length;
    await game.type(words);
    return game.lines("fact").slice(before);
  };
  return game;
}

// A week's project, exactly as it stands at that week's checkpoint. `change`
// edits the files first, the way a lesson or a homework task asks for.
export function week(number, ai, change) {
  const files = { ...WEEKS[number] };
  if (change) change(files);
  return open(files, ai);
}

export function swap(files, name, find, replacement) {
  if (!files[name].includes(find)) throw new Error(`cannot find in ${name}: ${find}`);
  files[name] = files[name].replace(find, () => replacement);
}

// Put the dice in our hands. Each number is what that roll shows.
export function loadDice(game, ...rolls) {
  game.window.Math.random = () => (rolls.length ? (rolls.shift() - 0.5) / 6 : 0.5);
}

// A rejected promise inside a listener is silent in jsdom, so count it as an error.
let watching = null;
process.on("unhandledRejection", (error) => { if (watching) watching.errors.push(String(error)); });
export function watch(game) { watching = game; return game; }
