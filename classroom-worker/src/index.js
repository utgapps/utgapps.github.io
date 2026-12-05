/* UTG Classroom API: private class-code login, saved projects, and live rooms. */

import { similarity } from "./similarity.js";
import { CHECKER_INSTRUCTIONS, roomFor } from "../../classroom-app/src/lib/checkerPrompts.ts";

const enc = new TextEncoder();
const dec = new TextDecoder();
const DAY = 86400000;
const HOUR = 60 * 60 * 1000;
const JSON_LIMIT = 750000;
const CLASSROOM_LIMIT = 1200000;
const SITE_TOOLS = ["pixel-art", "animator", "digital-art", "modeling", "camp", "vex", "classroom", "ai101", "ai102", "pxp101", "cs701", "py101", "py102", "py201", "py202", "py301", "py302", "pcc"];
/* "pixelpad" is the stored value a game project has always carried and sits
   in rows students saved long before the editor was named; it is a column
   value, not a label, so renaming it would be a migration rather than a
   rename. Nothing a student sees comes from this list. */
const PROJECT_KINDS = ["web", "java", "python", "pixelpad"];
const PROJECT_LIMIT = 30;
const PLAY_GAMES = ["catch", "whack", "flappy", "subway", "geo", "crossy", "pong", "brick", "doodle", "shooter", "heli", "slice", "dodge", "stack", "fishing", "rhythm", "lander", "platformer", "cookie", "pacman", "drift"];

class HttpError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

function configuredOrigins(env) {
  return (env.ALLOWED_ORIGINS || "https://utgapps.github.io,http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000,http://127.0.0.1:8000,http://localhost:8001,http://127.0.0.1:8001")
    .split(",").map((value) => value.trim()).filter(Boolean);
}
function cors(request, env) {
  const origin = request.headers.get("origin");
  if (!origin) return {};
  if (!configuredOrigins(env).includes(origin)) return null;
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization, x-utg-access-device",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
function response(request, env, body, status = 200) {
  const headers = cors(request, env);
  if (headers === null) return new Response(JSON.stringify({ error: "Origin is not allowed." }), { status: 403, headers: { "Content-Type": "application/json" } });
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
function bad(request, env, message, status = 400) { return response(request, env, { error: message }, status); }

function toHex(buf) { return [...new Uint8Array(buf)].map((byte) => byte.toString(16).padStart(2, "0")).join(""); }
function fromHex(hex) { return new Uint8Array(hex.match(/.{1,2}/g).map((part) => parseInt(part, 16))); }
function rndHex(bytes) { return toHex(crypto.getRandomValues(new Uint8Array(bytes))); }
function normalizeCode(value) { return String(value || "").trim().toUpperCase(); }
function validCode(value) { return /^(?:[A-Z0-9]{4}|[A-Z0-9-]{8,32})$/.test(value); }

async function sha256(text) { return toHex(await crypto.subtle.digest("SHA-256", enc.encode(text))); }
async function codeHash(role, code) { return sha256(`${role}:${normalizeCode(code)}`); }
async function siteCodeHash(code) { return sha256(`site:${normalizeCode(code)}`); }
async function hmac(secret, message) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let index = 0; index < a.length; index++) result |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return result === 0;
}
async function hashPassword(password, saltHex) {
  const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, key, 256);
  return { hash: toHex(bits), salt: toHex(salt) };
}

async function readBytes(request, maxBytes) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new HttpError(`Request is too large. Maximum is ${Math.round(maxBytes / 1000)} KB.`, 413);
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new HttpError(`Request is too large. Maximum is ${Math.round(maxBytes / 1000)} KB.`, 413);
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out;
}
async function readJson(request, maxBytes = JSON_LIMIT) {
  const bytes = await readBytes(request, maxBytes);
  try { return JSON.parse(dec.decode(bytes)); }
  catch { throw new HttpError("Invalid JSON."); }
}

/* ---- sharing ----------------------------------------------------------
   A shared page is a static snapshot rendered from the project's own files.
   Three rules it must never break:
     1. No username anywhere in the slug or the page. A stranger who finds a
        link learns what was built, not who built it.
     2. API keys are stripped. A student's script.js has their class key in it
        and the whole point of a share link is that other people read it.
     3. The page is assembled here rather than in the browser, so the redaction
        cannot be skipped by whoever is doing the rendering.
   The <link>/<script src> resolution below intentionally mirrors
   classroom-app/src/lib/preview.ts - change one, change the other. */

const SLUG_RANDOM = "abcdefghjkmnpqrstuvwxyz23456789";   // no look-alike characters
function shareSlug(title) {
  const stem = String(title || "project").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "project";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let tail = "";
  for (const byte of bytes) tail += SLUG_RANDOM[byte % SLUG_RANDOM.length];
  return `${stem}-${tail}`;
}

/* Anything shaped like an API key goes. Deliberately broad - a false positive
   costs a shared demo one working request, a false negative leaks a key. */
function redactKeys(text) {
  return String(text)
    .replace(/sk-[A-Za-z0-9_-]{6,}/g, "sk-REDACTED-BEFORE-SHARING")
    .replace(/\b(api[_-]?key|apikey|token|secret)(\s*[:=]\s*)(["'])(?:(?!\3).){8,}\3/gi,
             (_m, name, mid, quote) => `${name}${mid}${quote}REDACTED${quote}`);
}

function resolveSharedPath(reference, fromDir) {
  const raw = String(reference || "").trim().split(/[?#]/)[0];
  if (!raw) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("//")) return null;
  const out = raw.startsWith("/") ? [] : fromDir.split("/").filter(Boolean);
  for (const part of raw.replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") { out.pop(); continue; }
    out.push(part);
  }
  return out.join("/") || null;
}
function sharedAttr(tagText, name) {
  const match = tagText.match(new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return match ? (match[2] ?? match[3] ?? match[4] ?? null) : null;
}

/* `safe` is every file of the project, keys already redacted. `page` is the
   one to render; its stylesheets and scripts resolve from its own folder, so
   pages/menu.html can say href="../style.css". */
function assembleSharedPage(safe, page) {
  const source = safe[page];
  if (source === undefined) return null;
  const fromDir = page.split("/").slice(0, -1).join("/");

  let html = source.replace(/<link\b[^>]*>/gi, (tag) => {
    const rel = (sharedAttr(tag, "rel") || "").toLowerCase();
    if (!rel.split(/\s+/).includes("stylesheet")) return tag;
    const href = sharedAttr(tag, "href");
    if (href === null) return tag;
    const name = resolveSharedPath(href, fromDir);
    if (!name || !(name in safe)) return tag;
    return `<style>${safe[name].replaceAll("</style", "<\\/style")}</style>`;
  });
  html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (tag, attrs) => {
    const src = sharedAttr(`<script${attrs}>`, "src");
    if (src === null) return tag;
    const name = resolveSharedPath(src, fromDir);
    if (!name || !(name in safe)) return tag;
    return `<script>${safe[name].replaceAll("</script", "<\\/script")}<\/script>`;
  });
  return html;
}

/* Every page of a shared project, so a link from one to another works: the
   share page follows it without asking again. A project is a handful of small
   files, and a stranger clicking through it should not wait on the network. */
function assembleSharedSite(files) {
  const safe = {};
  for (const name of Object.keys(files)) safe[name] = redactKeys(files[name]);
  const pages = {};
  for (const name of Object.keys(safe)) {
    if (/\.html?$/i.test(name)) pages[name] = assembleSharedPage(safe, name);
  }
  return pages;
}

function projectTitle(value) { return String(value || "My project").trim().slice(0, 80) || "My project"; }
function projectKind(value) { return PROJECT_KINDS.includes(value) ? value : "web"; }
/* Rows written before multi-project support have kind NULL and created_at 0. */
function projectSummary(row) {
  /* owner is the NAME of somebody else - null on your own projects, which is
     what the picker reads to tell "mine" from "shared with me". members counts
     the people it is shared with, so an owner can see that it is shared at
     all without opening it. */
  return { id: row.id, title: row.title, kind: projectKind(row.kind), size: row.size || 0, createdAt: row.created_at || row.updated_at, updatedAt: row.updated_at, shareSlug: row.share_slug || null, owner: row.owner_name || null, members: row.members || 0 };
}

/* Every per-id route asks this instead of scoping on account_id, because a
   shared project is on two students' screens and both of them may open it.
   Still 404 rather than 403 for a stranger: a guessed id must not confirm
   that somebody else's project exists. `mine` is what the caller checks
   before doing an owner-only thing - deleting it, or publishing it. */
async function projectForMe(db, projectId, accountId, columns = "p.*") {
  const row = await db.prepare(
    `SELECT ${columns}, p.account_id AS owner_id, a.name AS owner_name, ` +
    "(SELECT COUNT(*) FROM project_members m WHERE m.project_id = p.id) AS members " +
    "FROM projects p JOIN accounts a ON a.id = p.account_id WHERE p.id = ? AND p.deleted_at IS NULL")
    .bind(String(projectId || "")).first();
  if (!row) return null;
  if (row.owner_id === accountId) return { ...row, owner_name: null, mine: true };
  const member = await db.prepare("SELECT 1 AS ok FROM project_members WHERE project_id = ? AND account_id = ?")
    .bind(row.id, accountId).first();
  return member ? { ...row, mine: false } : null;
}
function projectFull(row) {
  return { ...projectSummary({ ...row, size: row.files.length }), files: JSON.parse(row.files) };
}
/* Shared by the legacy /project PUT and the per-id PUT so the size rule is stated once.
   Paths are checked here as well as in the editor: the editor's check is there to
   give a helpful message, this one is there because anything can call the API. */
const MAX_PROJECT_FILES = 40;
const PATH_OK = /^(?!\/)(?!.*\/\/)(?!.*(^|\/)\.\.?(\/|$))[A-Za-z0-9._/-]{1,120}$/;
function projectFilesJson(files) {
  if (!files || typeof files !== "object" || Array.isArray(files)) throw new HttpError("Missing project files.");
  const names = Object.keys(files);
  if (names.length > MAX_PROJECT_FILES) throw new HttpError(`A project can hold at most ${MAX_PROJECT_FILES} files.`);
  for (const name of names) {
    if (!PATH_OK.test(name) || name.endsWith("/")) throw new HttpError(`"${name}" is not a usable file name.`);
    if (name.split("/").length > 4) throw new HttpError(`"${name}" is nested too deeply.`);
    if (typeof files[name] !== "string") throw new HttpError(`"${name}" does not contain text.`);
  }
  const json = JSON.stringify(files);
  if (enc.encode(json).byteLength > JSON_LIMIT) throw new HttpError("Project is too large.", 413);
  return json;
}

/* Co-edit codes. Eight characters of Crockford base32 - the alphabet leaves out
   I, L, O and U, and typing O, I or L folds onto 0 and 1, because the code's
   real job is to survive being read out loud across a table and copied by a
   nine-year-old. Shown as XXXX - XXXX; the dash is presentation, never stored.

   256 is a whole number of 32s, so masking a random byte with 31 is uniform -
   no modulo bias, no retry loop. 32^8 is about 1.1 trillion, but eight
   characters is still short enough to be worth guessing at, which is why the
   lookup route charges its misses to the address throttle. */
const COEDIT_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const COEDIT_HOURS = 4 * 60 * 60 * 1000;
/* Two missed heartbeats. Long enough that a slow save or a tab switch does not
   hand the project to somebody else mid-sentence, short enough that a child
   whose partner shut the lid is not locked out for the rest of the lesson. */
const COEDIT_STALE = 75 * 1000;
function coeditCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let out = "";
  for (const b of bytes) out += COEDIT_ALPHABET[b & 31];
  return out;
}
function normalizeCoeditCode(raw) {
  const text = String(raw || "").toUpperCase().replace(/[^0-9A-Z]/g, "")
    .replace(/O/g, "0").replace(/[IL]/g, "1");
  if (text.length !== 8) return null;
  for (const ch of text) if (!COEDIT_ALPHABET.includes(ch)) return null;
  return text;
}
/* A collision would hand two projects one code, so check before using it. Five
   tries against a table holding a few dozen live rooms is far more than enough;
   failing loudly beats looping for ever. */
/* A mistyped code costs the child who typed it, not the room they sit in. */
const COEDIT_MISSES_PER_ACCOUNT = 20;
const COEDIT_MISSES_PER_ADDRESS = 300;
async function coeditMissed(db, request, accountId) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const keys = [
    { key: "coedit-miss:" + await sha256(String(accountId)), limit: COEDIT_MISSES_PER_ACCOUNT,
      message: "Too many codes that did not work. Check the code with your friend, then try again in a few minutes." },
    { key: "coedit-miss-ip:" + await sha256(ip), limit: COEDIT_MISSES_PER_ADDRESS,
      message: "Too many codes that did not work from this network. Try again in a few minutes." },
  ];
  const now = Date.now(), reset = now + 10 * 60 * 1000;
  for (const { key, limit, message } of keys) {
    const row = await db.prepare("SELECT count, reset_at FROM rate_limits WHERE key = ?").bind(key).first();
    if (row && row.reset_at >= now && row.count >= limit) throw new HttpError(message, 429);
    await db.prepare(
      "INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?) "
      + "ON CONFLICT(key) DO UPDATE SET "
      + "count = CASE WHEN rate_limits.reset_at < ? THEN 1 ELSE rate_limits.count + 1 END, "
      + "reset_at = CASE WHEN rate_limits.reset_at < ? THEN ? ELSE rate_limits.reset_at END")
      .bind(key, reset, now, now, reset).run();
  }
}

async function freshCoeditCode(db) {
  for (let i = 0; i < 5; i++) {
    const code = coeditCode();
    const taken = await db.prepare("SELECT code FROM coedit_rooms WHERE code = ?").bind(code).first();
    if (!taken) return code;
  }
  throw new HttpError("Could not start a co-edit session. Try again.", 503);
}

async function newSession(db, accountId, days) {
  const token = rndHex(32), now = Date.now();
  await db.prepare("INSERT INTO sessions (token, account_id, created_at, expires_at) VALUES (?,?,?,?)")
    .bind(token, accountId, now, now + days * DAY).run();
  return token;
}
async function accountFromToken(db, token) {
  if (!token) return null;
  return db.prepare("SELECT a.* FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token = ? AND s.expires_at >= ?").bind(token, Date.now()).first();
}
/* last_seen only has to be good to the day: the admin list shows a date and the
   guest reaper works in months. Writing it on every autosave was a D1 row write
   every eight seconds per student for nothing, so it is moved at most once
   every quarter of an hour. */
const LAST_SEEN_STEP = 15 * 60 * 1000;
async function touchAccount(db, accountId, now = Date.now()) {
  await db.prepare("UPDATE accounts SET last_seen = ? WHERE id = ? AND (last_seen IS NULL OR last_seen < ?)").bind(now, accountId, now - LAST_SEEN_STEP).run();
}
/* One statement for files and title, and none at all when both are already
   what is stored: an autosave of an unchanged project writes nothing. */
async function saveProject(db, projectId, files, title, now) {
  const filesJson = files === undefined ? null : projectFilesJson(files);
  const cleanTitle = title === undefined ? null : projectTitle(title);
  await db.prepare(
    "UPDATE projects SET files = COALESCE(?1, files), title = COALESCE(?2, title), updated_at = ?3 " +
    "WHERE id = ?4 AND ((?1 IS NOT NULL AND files IS NOT ?1) OR (?2 IS NOT NULL AND title IS NOT ?2))"
  ).bind(filesJson, cleanTitle, now, projectId).run();
}
async function accountFromRequest(db, request) {
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  return accountFromToken(db, token);
}
function publicAccount(account) {
  return {
    id: account.id, classId: account.class_id, name: account.name,
    username: account.username || null, isPermanent: !!account.is_permanent,
    role: account.role, createdAt: account.created_at, lastSeen: account.last_seen,
  };
}
function canUseClass(account, classId) {
  return account && (account.role === "admin" || account.class_id === classId);
}
function canHostClass(account, classId) {
  return account && (account.role === "admin" || (account.role === "instructor" && account.class_id === classId));
}
// Record that an account has connected to a classroom, so it can re-enter from
// a saved list instead of retyping the code. Idempotent (refreshes last_used).
async function rememberClassroom(db, accountId, classId, role, label) {
  if (!accountId || !classId || (role !== "student" && role !== "instructor")) return;
  let name = label;
  if (!name) {
    const row = await db.prepare("SELECT label FROM site_access WHERE classroom_class_id = ? LIMIT 1").bind(classId).first();
    name = (row && row.label) || String(classId).toUpperCase();
  }
  await db.prepare("INSERT INTO account_classrooms (account_id, class_id, role, label, last_used) VALUES (?,?,?,?,?) ON CONFLICT(account_id, class_id, role) DO UPDATE SET label=excluded.label, last_used=excluded.last_used")
    .bind(accountId, classId, role, name, Date.now()).run();
}
/* who replaces the address for a limit that belongs to one account: thirty
   students share one school address, and a per-address limit on something
   every one of them does in the same lesson locks the class out. */
async function rateLimit(db, request, bucket, limit = 12, who = null, windowMs = 10 * 60 * 1000,
  refusal = "Too many attempts. Try again in a few minutes.") {
  const ip = who || request.headers.get("CF-Connecting-IP") || "unknown";
  const key = `${bucket}:${await sha256(ip)}`;
  const now = Date.now();
  const row = await db.prepare("SELECT count, reset_at FROM rate_limits WHERE key = ?").bind(key).first();
  if (!row || row.reset_at < now) {
    await db.prepare("INSERT OR REPLACE INTO rate_limits (key, count, reset_at) VALUES (?,?,?)").bind(key, 1, now + windowMs).run();
    return;
  }
  if (row.count >= limit) throw new HttpError(refusal, 429);
  await db.prepare("UPDATE rate_limits SET count = count + 1 WHERE key = ?").bind(key).run();
}
/* Sign-in throttling: FAILED attempts only, counted per account as well as
   per address.

   The old rule was eight attempts per ten minutes against the caller's IP,
   counting successes. Thirty students in one room share one school NAT
   address, so the ninth to sign in was told "too many attempts" without
   anybody having typed anything wrong - the whole class locked out of the
   lesson by the first eight people getting it right.

   Now a correct password costs nothing and clears the count, a wrong one is
   charged to (address, username) so one student mistyping cannot lock out
   their classmates, and a much looser per-address failure cap still stops
   somebody spraying passwords across many usernames from one machine. */
const LOGIN_FAILS_PER_ACCOUNT = 8;
const LOGIN_FAILS_PER_ADDRESS = 50;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;

async function loginKeys(request, username) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const who = String(username || "").trim().toLowerCase();
  return {
    account: "login-fail:" + await sha256(ip + "|" + who),
    address: "login-fail-ip:" + await sha256(ip),
  };
}

async function loginTooManyFailures(db, keys) {
  const now = Date.now();
  const rows = await db.batch([
    db.prepare("SELECT count, reset_at FROM rate_limits WHERE key = ?").bind(keys.account),
    db.prepare("SELECT count, reset_at FROM rate_limits WHERE key = ?").bind(keys.address),
  ]);
  const live = (result, limit) => {
    const row = result.results && result.results[0];
    return row && row.reset_at >= now && row.count >= limit;
  };
  if (live(rows[0], LOGIN_FAILS_PER_ACCOUNT)) {
    throw new HttpError("Too many wrong passwords for that account. Try again in a few minutes, "
                        + "or ask your teacher to reset it.", 429);
  }
  if (live(rows[1], LOGIN_FAILS_PER_ADDRESS)) {
    throw new HttpError("Too many failed sign-ins from this network. Try again in a few minutes.", 429);
  }
}

async function countLoginFailure(db, keys) {
  const now = Date.now();
  const reset = now + LOGIN_WINDOW_MS;
  const bump = (key) => db.prepare(
    "INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?) "
    + "ON CONFLICT(key) DO UPDATE SET "
    + "count = CASE WHEN rate_limits.reset_at < ? THEN 1 ELSE rate_limits.count + 1 END, "
    + "reset_at = CASE WHEN rate_limits.reset_at < ? THEN ? ELSE rate_limits.reset_at END"
  ).bind(key, reset, now, now, reset);
  await db.batch([bump(keys.account), bump(keys.address)]);
}

async function clearLoginFailures(db, keys) {
  await db.prepare("DELETE FROM rate_limits WHERE key = ?").bind(keys.account).run();
}

function lockError(level, until) {
  if (level >= 4 && !until) return new HttpError("This browser is permanently locked after repeated code lockouts. Ask an admin to clear it.", 429);
  const remaining = Math.max(1, Math.ceil((until - Date.now()) / 60000));
  return new HttpError(`Too many distinct incorrect codes. This browser is locked for ${remaining < 60 ? `${remaining} minutes` : `${Math.ceil(remaining / 60)} hours`}.`, 429);
}
async function browserLockKey(request) {
  const device = String(request.headers.get("X-UTG-Access-Device") || "").trim();
  const browser = /^[a-zA-Z0-9-]{16,64}$/.test(device) ? `browser:${device}` : `ip:${request.headers.get("CF-Connecting-IP") || "unknown"}`;
  return sha256(`class-code-lock:${browser}`);
}
function attemptedHashes(value) {
  try { const parsed = JSON.parse(value || "[]"); return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string").slice(0, 5) : []; }
  catch { return []; }
}
async function checkCodeLock(db, request) {
  const browserKey = await browserLockKey(request), now = Date.now();
  const row = await db.prepare("SELECT * FROM access_lockouts WHERE browser_key = ?").bind(browserKey).first();
  if (!row) return { browserKey, attemptCount: 0, lockLevel: 0, hashes: [], recorded: false };
  if (row.lock_level >= 4 && row.locked_until == null) throw lockError(row.lock_level, null);
  if (row.locked_until && row.locked_until > now) throw lockError(row.lock_level, row.locked_until);
  if (row.locked_until && row.locked_until <= now) {
    await db.prepare("UPDATE access_lockouts SET attempted_code_hashes = '[]', attempt_count = 0, locked_until = NULL, updated_at = ? WHERE browser_key = ?").bind(now, browserKey).run();
    return { browserKey, attemptCount: 0, lockLevel: row.lock_level, hashes: [], recorded: true };
  }
  return { browserKey, attemptCount: row.attempt_count, lockLevel: row.lock_level, hashes: attemptedHashes(row.attempted_code_hashes), recorded: true };
}
async function clearCodeAttempts(db, browserKey, lock = null) {
  // Nothing on record for this browser: nothing to clear, so write nothing.
  if (lock && !lock.recorded) return;
  await db.prepare("DELETE FROM access_lockouts WHERE browser_key = ? AND lock_level = 0").bind(browserKey).run();
  await db.prepare("UPDATE access_lockouts SET attempted_code_hashes = '[]', attempt_count = 0, locked_until = NULL, updated_at = ? WHERE browser_key = ?").bind(Date.now(), browserKey).run();
}
async function recordWrongCode(db, request, cleanCode) {
  const state = await checkCodeLock(db, request), code = await sha256(cleanCode);
  if (state.hashes.includes(code)) return;
  const hashes = [...state.hashes, code], now = Date.now();
  if (hashes.length < 5) {
    await db.prepare("INSERT INTO access_lockouts (browser_key, attempted_code_hashes, attempt_count, lock_level, locked_until, updated_at) VALUES (?,?,?,?,NULL,?) ON CONFLICT(browser_key) DO UPDATE SET attempted_code_hashes=excluded.attempted_code_hashes, attempt_count=excluded.attempt_count, updated_at=excluded.updated_at")
      .bind(state.browserKey, JSON.stringify(hashes), hashes.length, state.lockLevel, now).run();
    return;
  }
  const nextLevel = state.lockLevel + 1;
  const lockedUntil = nextLevel >= 4 ? null : now + [HOUR, DAY, 7 * DAY][nextLevel - 1];
  await db.prepare("INSERT INTO access_lockouts (browser_key, attempted_code_hashes, attempt_count, lock_level, locked_until, updated_at) VALUES (?, '[]', 0, ?, ?, ?) ON CONFLICT(browser_key) DO UPDATE SET attempted_code_hashes='[]', attempt_count=0, lock_level=excluded.lock_level, locked_until=excluded.locked_until, updated_at=excluded.updated_at")
    .bind(state.browserKey, nextLevel, lockedUntil, now).run();
  throw lockError(nextLevel, lockedUntil);
}
function profileActive(profile) {
  if (!profile.enabled) return false;
  if (!profile.hours) return true;
  const match = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(profile.hours);
  if (!match) return true;
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
    const hour = Number(parts.find((part) => part.type === "hour")?.value || 0) % 24;
    const minute = Number(parts.find((part) => part.type === "minute")?.value || 0);
    const now = hour * 60 + minute, start = Number(match[1]) * 60 + Number(match[2]), end = Number(match[3]) * 60 + Number(match[4]);
    return now >= start && now < end;
  } catch { return true; }
}
function profileTools(profile) {
  try {
    const tools = JSON.parse(profile.tools || "[]");
    return tools === "all" ? "all" : Array.isArray(tools) ? tools.filter((tool) => typeof tool === "string") : [];
  } catch { return []; }
}
function allowedScope(value, allowed, label) {
  if (value === "all") return "all";
  if (!Array.isArray(value)) throw new HttpError(`${label} must be a list or all.`, 400);
  const unique = [...new Set(value.filter((item) => typeof item === "string"))];
  if (unique.some((item) => !allowed.includes(item))) throw new HttpError(`One or more ${label.toLowerCase()} are not recognized.`, 400);
  return unique;
}
function scopeAllows(scope, item) { return scope === "all" || (Array.isArray(scope) && scope.includes(item)); }
function profileAllows(profile, tool) {
  const tools = profileTools(profile);
  return scopeAllows(tools, tool);
}
function classroomTools(profile, enabled) {
  const tools = profileTools(profile);
  if (tools === "all") return enabled ? "all" : [];
  const withoutClassroom = tools.filter((tool) => tool !== "classroom");
  return enabled ? [...withoutClassroom, "classroom"] : withoutClassroom;
}
function publicProfile(profile) {
  return {
    label: profile.label, tools: profileTools(profile), print: !!profile.print_allowed, play: JSON.parse(profile.play),
    classroom: profile.classroom_class_id ? { classId: profile.classroom_class_id, role: profile.classroom_role } : null,
  };
}
// Everything the codes an account is registered to unlock, merged: a module,
// a game or printing is on when any active code turns it on. A code that is
// off, or outside its hours, counts for nothing until it is back.
async function accountAccess(db, accountId) {
  const rows = (await db.prepare("SELECT site_access.* FROM account_access JOIN site_access ON site_access.code_hash = account_access.code_hash WHERE account_access.account_id = ?").bind(accountId).all()).results;
  const active = rows.filter(profileActive);
  const merge = (scopes) => scopes.includes("all") ? "all" : [...new Set(scopes.flat())];
  return {
    labels: active.map((row) => row.label),
    tools: merge(active.map((row) => profileTools(row))),
    play: merge(active.map((row) => { try { const play = JSON.parse(row.play); return play === "all" ? "all" : Array.isArray(play) ? play : []; } catch { return []; } })),
    print: active.some((row) => !!row.print_allowed),
  };
}
/* Python Coding Challenges is open to anyone teaching, and to a student whose
   account an admin registered to a code that unlocks it. */
const CHALLENGE_POINTS = 1000;
async function challengeAccess(db, me) {
  if (me.role === "admin" || me.role === "instructor") return true;
  const { tools } = await accountAccess(db, me.id);
  return tools === "all" || tools.includes("pcc");
}
/* The code a challenge was judged on: the panels and game.txt, not the
   pictures. A drawing is most of a project's bytes and none of its mechanics. */
function challengeCode(filesJson) {
  let files = {};
  try { files = JSON.parse(filesJson) || {}; } catch { files = {}; }
  const code = {};
  for (const [name, text] of Object.entries(files)) {
    if (name === "game.txt" || name.endsWith(".py")) code[name] = String(text).slice(0, 40000);
  }
  return JSON.stringify(code).slice(0, 200000);
}
/* Each challenge's attempts, whether it is done, and what the last attempt was
   told - which is what the challenge page shows when a student comes back. */
async function challengeProgress(db, accountId) {
  const rows = (await db.prepare(
    "SELECT challenge_id, passed, points, notes, project_title, created_at, approved_by, matched_id FROM challenge_submissions WHERE account_id = ? ORDER BY created_at"
  ).bind(accountId).all()).results;
  const challenges = {};
  let points = 0;
  for (const row of rows) {
    const entry = challenges[row.challenge_id] || (challenges[row.challenge_id] = { passed: false, attempts: 0, last: null });
    entry.attempts++;
    if (row.passed) entry.passed = true;
    points += row.points || 0;
    let notes = [];
    try { notes = JSON.parse(row.notes); } catch { notes = []; }
    entry.last = { passed: !!row.passed, points: row.points || 0, notes, projectTitle: row.project_title, at: row.created_at,
                   approved: !!row.approved_by, matched: !!row.matched_id };
  }
  return { points, challenges };
}
/* The same, plus what an admin needs to see on the library: how many projects
   each challenge has had handed in, by how many students, and how many of
   those students have the points. */
async function challengeProgressFor(db, me) {
  const progress = await challengeProgress(db, me.id);
  if (me.role !== "admin") return progress;
  const rows = (await db.prepare(
    "SELECT challenge_id, COUNT(*) AS total, COUNT(DISTINCT account_id) AS students, " +
    "COUNT(DISTINCT CASE WHEN points > 0 THEN account_id END) AS earned FROM challenge_submissions GROUP BY challenge_id"
  ).all()).results;
  const review = {};
  for (const row of rows) review[row.challenge_id] = { total: row.total, students: row.students, earned: row.earned };
  return { ...progress, admin: true, review };
}
/* A project the AI checker turned down still passes when it is a close match
   for one an admin approved by hand for the same challenge. Measured on the
   challenge examples and twenty unusual correct solutions: the same code under
   new names and numbers scores 1, a different way of building the same
   mechanic 0.08 to 0.76, and the single-jump example against the double-jump
   example 0.82. A copy of an approved project with one line broken still
   scores about 0.97 - closeness cannot tell that apart - which is why every
   match says so in the submissions log, with its score, and can be taken back. */
const MATCH_AT = 0.9;
const TEACHER_LOOKED = "Your teacher looked at this project: it does not do everything the challenge asks yet.";
async function newClassroomGrant(db, profile) {
  if (!profile.classroom_class_id || !profile.classroom_role || !profileAllows(profile, "classroom")) return null;
  const token = rndHex(24), now = Date.now();
  await db.prepare("INSERT INTO classroom_access_grants (token, class_id, role, expires_at, used_at) VALUES (?,?,?,?,NULL)")
    .bind(token, profile.classroom_class_id, profile.classroom_role, now + 5 * 60 * 1000).run();
  return token;
}
async function useClassroomGrant(db, value, role) {
  const token = String(value || "").trim();
  if (!/^[a-f0-9]{48}$/.test(token)) return null;
  const now = Date.now();
  const grant = await db.prepare("SELECT * FROM classroom_access_grants WHERE token = ? AND used_at IS NULL AND expires_at > ?").bind(token, now).first();
  if (!grant || grant.role !== role) return null;
  const profile = await db.prepare("SELECT * FROM site_access WHERE classroom_class_id = ? AND classroom_role = ?").bind(grant.class_id, role).first();
  if (!profile || !profileActive(profile) || !profileAllows(profile, "classroom")) return null;
  await db.prepare("UPDATE classroom_access_grants SET used_at = ? WHERE token = ? AND used_at IS NULL").bind(now, token).run();
  return grant;
}
async function classroomProfileForCode(db, code, classId, role) {
  const profile = await db.prepare("SELECT * FROM site_access WHERE code_hash = ?").bind(await siteCodeHash(code)).first();
  if (!profile || profile.classroom_class_id !== classId || profile.classroom_role !== role) return null;
  return profileActive(profile) && profileAllows(profile, "classroom") ? profile : null;
}
async function signedMediaUrl(url, env, id, accountId) {
  if (!env.SETUP_SECRET) throw new HttpError("Media signing is not configured.", 503);
  const expires = Date.now() + 7 * DAY;
  const sig = await hmac(env.SETUP_SECRET, `media:${id}:${accountId}:${expires}`);
  return `${url.origin}/media/file/${id}?expires=${expires}&sig=${sig}`;
}

export default {
  async fetch(request, env) {
    const headers = cors(request, env);
    if (headers === null) return bad(request, env, "Origin is not allowed.", 403);
    if (request.method === "OPTIONS") return new Response(null, { headers });

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const db = env.DB;
    try {
      if (path === "/" || path === "/health") return response(request, env, { ok: true, service: "utg-classroom-api" });

      // Signed media URLs work inside a sandboxed project preview without exposing a bearer token.
      const fileMatch = path.match(/^\/media\/file\/([^/]+)$/);
      if (fileMatch && request.method === "GET") {
        if (!env.MEDIA || !env.SETUP_SECRET) return new Response("Not found", { status: 404, headers });
        const media = await db.prepare("SELECT r2_key, mime, account_id FROM media WHERE id = ?").bind(fileMatch[1]).first();
        const expires = Number(url.searchParams.get("expires") || 0);
        const sig = url.searchParams.get("sig") || "";
        /* The signature is checked, the expiry is not. These links are baked
           into a game's game.txt, and a teacher or a partner opening that game
           cannot re-sign media they do not own, so a 7-day link left their
           pictures and sounds broken. The HMAC still binds the id, the owner
           and the expiry, so nothing can be forged; the cost is that a leaked
           link keeps working until the owner deletes the file. */
        const expected = media && expires ? await hmac(env.SETUP_SECRET, `media:${fileMatch[1]}:${media.account_id}:${expires}`) : "";
        if (!media || !sig || !expires || !timingSafeEqual(sig, expected)) return new Response("Not found", { status: 404, headers });
        const object = await env.MEDIA.get(media.r2_key);
        if (!object) return new Response("Not found", { status: 404, headers });
        return new Response(object.body, { headers: { ...headers, "Content-Type": media.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
      }

      if (path === "/login/guest" && request.method === "POST") {
        const { code, name, grant } = await readJson(request);
        const cleanCode = normalizeCode(code);
        const cleanName = String(name || "").trim().slice(0, 40);
        if (!cleanName) throw new HttpError("Enter your name.");
        const granted = await useClassroomGrant(db, grant, "student");
        let classId = granted && granted.class_id;
        if (!classId) {
          if (!validCode(cleanCode)) throw new HttpError("Enter your class code and name.");
          const lock = await checkCodeLock(db, request);
          const access = await db.prepare("SELECT class_id FROM class_access WHERE student_code_hash = ?").bind(await codeHash("student", cleanCode)).first();
          if (!access) { await recordWrongCode(db, request, cleanCode); throw new HttpError("That student code is not valid.", 401); }
          if (!await classroomProfileForCode(db, cleanCode, access.class_id, "student")) throw new HttpError("Curriculum access is not enabled for this student code.", 403);
          await clearCodeAttempts(db, lock.browserKey, lock);
          classId = access.class_id;
        }
        const now = Date.now();
        // A guest is identified by (class, name): signing in with the same name
        // returns the same guest account, so their projects, media, and saved
        // classrooms persist. Only guest (non-permanent) accounts match by name
        // — once promoted to permanent, an account must sign in with a password.
        let account = await db.prepare("SELECT * FROM accounts WHERE class_id = ? AND name = ? AND is_permanent = 0 AND role = 'student' ORDER BY last_seen DESC LIMIT 1").bind(classId, cleanName).first();
        let id;
        if (account) {
          id = account.id;
          await db.prepare("UPDATE accounts SET last_seen = ? WHERE id = ?").bind(now, id).run();
        } else {
          id = crypto.randomUUID();
          await db.prepare("INSERT INTO accounts (id, class_id, name, is_permanent, role, created_at, last_seen) VALUES (?,?,?,0,'student',?,?)").bind(id, classId, cleanName, now, now).run();
          account = await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(id).first();
        }
        await rememberClassroom(db, id, classId, "student");
        return response(request, env, { token: await newSession(db, id, 4), account: publicAccount(account) });
      }

      if (path === "/login/instructor" && request.method === "POST") {
        const { code, grant } = await readJson(request);
        const cleanCode = normalizeCode(code);
        const granted = await useClassroomGrant(db, grant, "instructor");
        let access = null;
        if (granted) access = await db.prepare("SELECT class_id, instructor_account_id FROM class_access WHERE class_id = ?").bind(granted.class_id).first();
        else {
          if (!validCode(cleanCode)) throw new HttpError("Enter your instructor code.");
          const lock = await checkCodeLock(db, request);
          access = await db.prepare("SELECT class_id, instructor_account_id FROM class_access WHERE instructor_code_hash = ?").bind(await codeHash("instructor", cleanCode)).first();
          if (!access) { await recordWrongCode(db, request, cleanCode); throw new HttpError("That instructor code is not valid.", 401); }
          if (!await classroomProfileForCode(db, cleanCode, access.class_id, "instructor")) throw new HttpError("Curriculum access is not enabled for this instructor code.", 403);
          await clearCodeAttempts(db, lock.browserKey, lock);
        }
        if (!access) throw new HttpError("That classroom pass is not valid.", 401);
        const account = await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(access.instructor_account_id).first();
        if (!account) throw new HttpError("This instructor account needs to be recreated by an admin.", 409);
        await db.prepare("UPDATE accounts SET last_seen = ? WHERE id = ?").bind(Date.now(), account.id).run();
        await rememberClassroom(db, account.id, access.class_id, "instructor");
        return response(request, env, { token: await newSession(db, account.id, 30), account: publicAccount(account) });
      }

      if (path === "/admin/bootstrap" && request.method === "POST") {
        await rateLimit(db, request, "admin-bootstrap", 5);
        const { setupSecret, classId, name, username, password } = await readJson(request);
        if (!env.SETUP_SECRET || !timingSafeEqual(String(setupSecret || ""), env.SETUP_SECRET)) throw new HttpError("Bad setup secret.", 403);
        if (await db.prepare("SELECT id FROM accounts WHERE role='admin' LIMIT 1").first()) throw new HttpError("An admin already exists.", 409);
        if (!username || !password) throw new HttpError("Username and password required.");
        const { hash, salt } = await hashPassword(password);
        const id = crypto.randomUUID(), now = Date.now();
        await db.prepare("INSERT INTO accounts (id, class_id, name, username, password_hash, password_salt, is_permanent, role, created_at, last_seen) VALUES (?,?,?,?,?,?,1,'admin',?,?)")
          .bind(id, classId || "*", name || "Teacher", String(username).trim(), hash, salt, now, now).run();
        const account = await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(id).first();
        return response(request, env, { token: await newSession(db, id, 30), account: publicAccount(account) });
      }

      if (path === "/login/account" && request.method === "POST") {
        const { username, password } = await readJson(request);
        if (!username || !password) throw new HttpError("Username and password required.");
        const keys = await loginKeys(request, username);
        await loginTooManyFailures(db, keys);
        const account = await db.prepare("SELECT * FROM accounts WHERE username = ?").bind(String(username).trim()).first();
        if (!account || !account.password_hash) {
          await countLoginFailure(db, keys);
          throw new HttpError("Wrong username or password.", 401);
        }
        const { hash } = await hashPassword(password, account.password_salt);
        if (!timingSafeEqual(hash, account.password_hash)) {
          await countLoginFailure(db, keys);
          throw new HttpError("Wrong username or password.", 401);
        }
        await clearLoginFailures(db, keys);
        await db.prepare("UPDATE accounts SET last_seen = ? WHERE id = ?").bind(Date.now(), account.id).run();
        return response(request, env, { token: await newSession(db, account.id, 30), account: publicAccount(account) });
      }

      // The root four-character class-code gate verifies Classroom codes here
      // before revealing the Classroom link, so lockouts cannot be bypassed by
      // reloading the static home page.
      if (path === "/access/verify" && request.method === "POST") {
        await rateLimit(db, request, "code-verify", 60);
        /* grant: false is guard.js re-checking a saved code on a tool page. It
           has no use for a classroom pass, so none is minted - that INSERT ran
           on every tool page a student opened. */
        const { code, grant } = await readJson(request, 200);
        const cleanCode = normalizeCode(code);
        if (!validCode(cleanCode)) throw new HttpError("Enter a valid class code.");
        const lock = await checkCodeLock(db, request);
        const profile = await db.prepare("SELECT * FROM site_access WHERE code_hash = ?").bind(await siteCodeHash(cleanCode)).first();
        if (!profile || !profileActive(profile)) { await recordWrongCode(db, request, cleanCode); throw new HttpError("That class code is not valid.", 401); }
        await clearCodeAttempts(db, lock.browserKey, lock);
        return response(request, env, { profile: publicProfile(profile), classroomGrant: grant === false ? null : await newClassroomGrant(db, profile) });
      }

      // Used only by the TURN credential Worker. It deliberately returns no
      // account data, just whether the supplied opaque session is still valid.
      if (path === "/turn/verify" && request.method === "POST") {
        const { token } = await readJson(request, 200);
        const account = await accountFromToken(db, String(token || ""));
        return account ? response(request, env, { ok: true }) : bad(request, env, "Not signed in.", 401);
      }

      /* Public, deliberately: a share link has to work for someone with no
         account. It returns an assembled, key-redacted page and nothing about
         who made it - no account id, no name, no class. */
      const sharedMatch = path.match(/^\/shared\/([A-Za-z0-9-]{3,64})$/);
      if (sharedMatch && request.method === "GET") {
        const row = await db.prepare("SELECT title, kind, files, updated_at FROM projects WHERE share_slug = ? AND deleted_at IS NULL").bind(sharedMatch[1]).first();
        if (!row) throw new HttpError("That shared project is not there any more.", 404);
        if (row.kind !== "web") throw new HttpError("Only web projects can be shared.", 404);
        const pages = assembleSharedSite(JSON.parse(row.files));
        if (!("index.html" in pages)) throw new HttpError("That project has no index.html to show.", 404);
        /* html is index.html on its own, for a share page still cached from
           before pages existed. files names every file, so a link to a picture
           or a stylesheet can be told apart from a link to nothing. */
        return response(request, env, { title: row.title, html: pages["index.html"], pages, files: Object.keys(JSON.parse(row.files)), updatedAt: row.updated_at });
      }

      const me = await accountFromRequest(db, request);
      if (path === "/me") return me ? response(request, env, { account: publicAccount(me) }) : bad(request, env, "Not signed in.", 401);

      // The demo AI key for checkpoint slides, handed only to a teacher. A
      // teacher proves it one of two ways: a signed-in instructor/admin ACCOUNT
      // token, OR the instructor 4-letter site-access CODE they used to open the
      // curriculum (POST { code }). A student holds a STUDENT code, whose profile
      // role is not "instructor", so this refuses them - the key never reaches a
      // student and is never in the published slides. Returns { key: null } when
      // none is set.
      if (path === "/demo-key" && (request.method === "GET" || request.method === "POST")) {
        let teacher = !!me && (me.role === "instructor" || me.role === "admin");
        if (!teacher && request.method === "POST") {
          await rateLimit(db, request, "demo-key", 30);
          const body = await readJson(request, 200).catch(() => ({}));
          const cleanCode = normalizeCode(body && body.code);
          if (validCode(cleanCode)) {
            const profile = await db.prepare("SELECT * FROM site_access WHERE code_hash = ?").bind(await siteCodeHash(cleanCode)).first();
            if (profile && profileActive(profile) && profile.classroom_role === "instructor") teacher = true;
          }
        }
        if (!teacher) throw new HttpError("Teachers only.", 403);
        const row = await db.prepare("SELECT value FROM settings WHERE key = 'demo_ai_key'").first();
        return response(request, env, { key: (row && row.value) || null });
      }

      // The classrooms this account has connected to, for a saved re-entry list.
      if (path === "/me/classrooms" && request.method === "GET") {
        if (!me) throw new HttpError("Not signed in.", 401);
        // Self-heal: every student/instructor always has at least their own
        // class listed, even accounts created before saved classrooms existed.
        if ((me.role === "student" || me.role === "instructor") && me.class_id && me.class_id !== "*") {
          const has = await db.prepare("SELECT 1 FROM account_classrooms WHERE account_id = ? AND class_id = ? AND role = ?").bind(me.id, me.class_id, me.role).first();
          if (!has) await rememberClassroom(db, me.id, me.class_id, me.role);
        }
        const rows = (await db.prepare("SELECT class_id, role, label, last_used FROM account_classrooms WHERE account_id = ? ORDER BY last_used DESC").bind(me.id).all()).results;
        return response(request, env, { classrooms: rows.map((r) => ({ classId: r.class_id, role: r.role, label: r.label, lastUsed: r.last_used })) });
      }
      // What the codes an admin registered this account to unlock.
      if (path === "/me/access" && request.method === "GET") {
        if (!me) throw new HttpError("Not signed in.", 401);
        return response(request, env, { access: await accountAccess(db, me.id) });
      }
      // Forget a saved classroom (removes the record, never the class code).
      if (path === "/me/classrooms" && request.method === "DELETE") {
        if (!me) throw new HttpError("Not signed in.", 401);
        const { classId, role } = await readJson(request);
        await db.prepare("DELETE FROM account_classrooms WHERE account_id = ? AND class_id = ? AND role = ?").bind(me.id, String(classId || ""), String(role || "")).run();
        return response(request, env, { ok: true });
      }
      if (path === "/logout" && request.method === "POST") {
        const auth = request.headers.get("authorization") || "";
        if (auth.startsWith("Bearer ")) await db.prepare("DELETE FROM sessions WHERE token = ?").bind(auth.slice(7)).run();
        return response(request, env, { ok: true });
      }
      if (!me) return bad(request, env, "Not signed in.", 401);

      /* ---- Python Coding Challenges ----
         The verdict is worked out in the student's browser, from the grader's
         answers. So the verdict that arrives here is the browser's word, and a
         student who knows how could send "passed" for a game they never wrote.
         What this end can do is keep the receipt: the code exactly as it was
         handed in sits beside every verdict, so a teacher can look at what
         earned the points. */
      if (path.startsWith("/challenges/")) {
        if (!(await challengeAccess(db, me))) throw new HttpError("Python Coding Challenges is not one of your classes. Ask your teacher to add it to your account.", 403);

        /* One question to the grader, asked for the student. The gateway is on
           the school's Tailscale network; Tailscale Funnel publishes just its
           chat route, under a secret path that only this worker knows
           (CHECKER_GATEWAY_URL), so a student can hand in from any computer
           while the gateway itself stays private. The browser names the step
           and sends the question; the instructions and the key are added
           here, so neither the key nor a free-form chat ever reaches it. */
        if (path === "/challenges/ask" && request.method === "POST") {
          // The gateway gives every class one checker budget for the day, so
          // one student pressing Submit over and over must not spend it all.
          // A hand-in is one question plus a few second looks; 80 a day is
          // about fifteen hand-ins.
          await rateLimit(db, request, "challenge-ask", 40, me.id);
          await rateLimit(db, request, "challenge-ask-day", 80, me.id, 24 * 60 * 60 * 1000,
            "You have asked the checker as many times as one student can today. Try again tomorrow.");
          const { step, prompt } = (await readJson(request, 16000)) || {};
          if (!Object.hasOwn(CHECKER_INSTRUCTIONS, step)) throw new HttpError("Unknown checker step.");
          const question = String(prompt || "");
          if (!question.trim()) throw new HttpError("There is no question to ask.");
          if (question.length > roomFor(step)) throw new HttpError(`That question is ${question.length} characters; the checker has room for ${roomFor(step)}.`, 413);
          const keyRow = await db.prepare("SELECT value FROM settings WHERE key = 'challenge_ai_key'").first();
          if (!keyRow || !keyRow.value || !env.CHECKER_GATEWAY_URL) throw new HttpError("The challenge checker has not been switched on yet. Ask your teacher.", 503);
          let reply;
          try {
            reply = await fetch(env.CHECKER_GATEWAY_URL, {
              method: "POST",
              headers: { "content-type": "application/json", authorization: `Bearer ${keyRow.value}` },
              body: JSON.stringify({
                model: "grader",
                messages: [{ role: "system", content: CHECKER_INSTRUCTIONS[step] }, { role: "user", content: question }],
                temperature: 0.1, max_tokens: 900,
              }),
              // Under the page's own two minutes, so the student hears why.
              signal: AbortSignal.timeout(110000),
            });
          } catch {
            throw new HttpError("Could not reach the classroom AI - it may be switched off right now. Nothing was counted; try again later.", 502);
          }
          const text = await reply.text();
          let parsed = null;
          try { parsed = JSON.parse(text); } catch { parsed = null; }
          if (!reply.ok) {
            // The gateway explains itself in plain words - pass that on.
            const reason = String((parsed && parsed.error && parsed.error.message) || "");
            throw new HttpError(`The AI gateway refused the request (${reply.status})${reason ? ": " + reason : "."}`, reply.status === 429 ? 429 : 502);
          }
          const answer = parsed && parsed.choices && parsed.choices[0] && parsed.choices[0].message && parsed.choices[0].message.content;
          if (typeof answer !== "string" || !answer.trim()) throw new HttpError("The AI gateway sent back an empty answer.", 502);
          return response(request, env, { text: answer.trim() });
        }
        if (path === "/challenges/progress" && request.method === "GET") {
          return response(request, env, await challengeProgressFor(db, me));
        }
        const submitMatch = path.match(/^\/challenges\/([a-z0-9-]{1,40})\/submissions$/);
        if (submitMatch && request.method === "POST") {
          const challengeId = submitMatch[1];
          await rateLimit(db, request, "challenge-submit", 40, me.id);
          const { projectId, passed, notes, ranClean } = await readJson(request, 20000);
          const project = await db.prepare(
            "SELECT p.id, p.title, p.kind, p.files FROM projects p WHERE p.id = ? AND p.deleted_at IS NULL AND " +
            "(p.account_id = ? OR EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = p.id AND m.account_id = ?))"
          ).bind(String(projectId || ""), me.id, me.id).first();
          if (!project) throw new HttpError("That project is not one of yours.", 404);
          if (project.kind !== "pixelpad") throw new HttpError("Only a Python game project can be handed in for a challenge.");
          const cleanNotes = (Array.isArray(notes) ? notes : []).map((note) => String(note || "").trim().slice(0, 400)).filter(Boolean).slice(0, 12);
          const id = crypto.randomUUID(), now = Date.now(), code = challengeCode(project.files);
          let didPass = passed === true ? 1 : 0, matchedId = null, matchScore = null;
          /* The last word before "not yet": a game that ran with no errors and
             is a close match for a project an admin approved. Done here, not in
             the browser, so an approved project's code never reaches a student. */
          if (!didPass && ranClean === true) {
            const approved = (await db.prepare("SELECT id, files FROM challenge_approved WHERE challenge_id = ?").bind(challengeId).all()).results;
            const mine = JSON.parse(code);
            for (const entry of approved) {
              let theirs = {};
              try { theirs = JSON.parse(entry.files) || {}; } catch { theirs = {}; }
              const score = similarity(mine, theirs);
              if (score >= MATCH_AT && (matchScore === null || score > matchScore)) { matchedId = entry.id; matchScore = score; }
            }
            if (matchedId) didPass = 1;
          }
          /* One statement, so two passes handed in at the same moment cannot
             both find the challenge unearned and both pay out. */
          await db.prepare(
            "INSERT INTO challenge_submissions (id, account_id, challenge_id, project_id, project_title, files, passed, points, notes, created_at, matched_id, match_score) " +
            "VALUES (?,?,?,?,?,?,?, CASE WHEN ? = 1 AND NOT EXISTS (SELECT 1 FROM challenge_submissions WHERE account_id = ? AND challenge_id = ? AND points > 0) THEN ? ELSE 0 END, ?, ?, ?, ?)"
          ).bind(id, me.id, challengeId, project.id, project.title, code, didPass, didPass, me.id, challengeId, CHALLENGE_POINTS, JSON.stringify(cleanNotes), now, matchedId, matchScore).run();
          const row = await db.prepare("SELECT points FROM challenge_submissions WHERE id = ?").bind(id).first();
          return response(request, env, { earned: (row && row.points) || 0, passed: !!didPass, matched: !!matchedId, ...(await challengeProgressFor(db, me)) });
        }

        /* ---- Reviewing a challenge: admins only ----
           Every project handed in, newest first; one opened with its code; a
           pass granted by hand, which also keeps a copy of the code for the
           close-match check above; and a pass taken back. */
        const adminOnly = () => { if (me.role !== "admin") throw new HttpError("Admins only.", 403); };
        const logMatch = path.match(/^\/challenges\/([a-z0-9-]{1,40})\/log$/);
        if (logMatch && request.method === "GET") {
          adminOnly();
          const submissions = (await db.prepare(
            "SELECT s.id, s.account_id, a.name AS student, a.class_id, s.project_title, s.passed, s.points, s.notes, s.created_at, " +
            "s.approved_at, ap.name AS approved_by_name, s.matched_id, s.match_score, m.student_name AS matched_student " +
            "FROM challenge_submissions s LEFT JOIN accounts a ON a.id = s.account_id LEFT JOIN accounts ap ON ap.id = s.approved_by " +
            "LEFT JOIN challenge_approved m ON m.id = s.matched_id WHERE s.challenge_id = ? ORDER BY s.created_at DESC LIMIT 2000"
          ).bind(logMatch[1]).all()).results;
          const approved = (await db.prepare(
            "SELECT id, submission_id, student_name, project_title, approved_by_name, created_at FROM challenge_approved WHERE challenge_id = ? ORDER BY created_at DESC"
          ).bind(logMatch[1]).all()).results;
          return response(request, env, {
            submissions: submissions.map((row) => {
              let notes = [];
              try { notes = JSON.parse(row.notes); } catch { notes = []; }
              return {
                id: row.id, accountId: row.account_id, student: row.student || "(account deleted)", classId: row.class_id || "",
                projectTitle: row.project_title, passed: !!row.passed, points: row.points || 0, notes, at: row.created_at,
                approvedAt: row.approved_at || null, approvedBy: row.approved_by_name || null,
                matchedId: row.matched_id || null, matchScore: row.match_score ?? null, matchedStudent: row.matched_student || null,
              };
            }),
            approved: approved.map((row) => ({ id: row.id, submissionId: row.submission_id, student: row.student_name, projectTitle: row.project_title, approvedBy: row.approved_by_name, at: row.created_at })),
          });
        }
        const oneMatch = path.match(/^\/challenges\/(submissions|approved)\/([0-9a-f-]{36})(\/approve|\/revoke)?$/);
        if (oneMatch && oneMatch[1] === "approved") {
          adminOnly();
          if (oneMatch[3]) throw new HttpError("Not found.", 404);
          if (request.method === "GET") {
            const row = await db.prepare("SELECT * FROM challenge_approved WHERE id = ?").bind(oneMatch[2]).first();
            if (!row) throw new HttpError("That approved project is not there any more.", 404);
            return response(request, env, { id: row.id, challengeId: row.challenge_id, student: row.student_name, projectTitle: row.project_title, files: JSON.parse(row.files || "{}"), at: row.created_at });
          }
          if (request.method === "DELETE") {
            await db.prepare("DELETE FROM challenge_approved WHERE id = ?").bind(oneMatch[2]).run();
            return response(request, env, { ok: true });
          }
        }
        if (oneMatch && oneMatch[1] === "submissions") {
          adminOnly();
          const row = await db.prepare(
            "SELECT s.*, a.name AS student, ap.name AS approved_by_name, m.student_name AS matched_student FROM challenge_submissions s " +
            "LEFT JOIN accounts a ON a.id = s.account_id LEFT JOIN accounts ap ON ap.id = s.approved_by LEFT JOIN challenge_approved m ON m.id = s.matched_id WHERE s.id = ?"
          ).bind(oneMatch[2]).first();
          if (!row) throw new HttpError("That submission is not there any more.", 404);
          if (!oneMatch[3] && request.method === "GET") {
            let notes = [];
            try { notes = JSON.parse(row.notes); } catch { notes = []; }
            return response(request, env, {
              id: row.id, challengeId: row.challenge_id, student: row.student || "(account deleted)", projectTitle: row.project_title,
              passed: !!row.passed, points: row.points || 0, notes, at: row.created_at, files: JSON.parse(row.files || "{}"),
              approvedAt: row.approved_at || null, approvedBy: row.approved_by_name || null,
              matchedId: row.matched_id || null, matchScore: row.match_score ?? null, matchedStudent: row.matched_student || null,
            });
          }
          if (oneMatch[3] === "/approve" && request.method === "POST") {
            /* The points, if the student has not earned this challenge yet, and
               a copy of the code that later projects are compared with. The copy
               keeps the student's name and outlives the submission: the nightly
               clean-up deletes guest accounts and everything they handed in, and
               an approved way of building a mechanic should not go with them. */
            const now = Date.now();
            await db.batch([
              db.prepare(
                "UPDATE challenge_submissions SET passed = 1, approved_by = ?, approved_at = ?, points = CASE WHEN points > 0 OR NOT EXISTS " +
                "(SELECT 1 FROM challenge_submissions o WHERE o.account_id = ? AND o.challenge_id = ? AND o.points > 0) THEN ? ELSE 0 END WHERE id = ?"
              ).bind(me.id, now, row.account_id, row.challenge_id, CHALLENGE_POINTS, row.id),
              db.prepare(
                "INSERT OR IGNORE INTO challenge_approved (id, challenge_id, submission_id, account_id, student_name, project_title, files, approved_by, approved_by_name, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)"
              ).bind(crypto.randomUUID(), row.challenge_id, row.id, row.account_id, row.student || "", row.project_title, row.files, me.id, me.name || "", now),
            ]);
            const after = await db.prepare("SELECT points FROM challenge_submissions WHERE id = ?").bind(row.id).first();
            return response(request, env, { ok: true, earned: after && after.points > (row.points || 0) ? after.points : 0 });
          }
          if (oneMatch[3] === "/revoke" && request.method === "POST") {
            if (!row.passed) throw new HttpError("That project has not passed, so there is nothing to take back.");
            /* The pass and its points go. If the same student has another
               passing project for this challenge, the points move to that one;
               a copy kept from this project is no longer an approved way of
               doing it. */
            let notes = [];
            try { notes = JSON.parse(row.notes); } catch { notes = []; }
            await db.batch([
              db.prepare("UPDATE challenge_submissions SET passed = 0, points = 0, approved_by = NULL, approved_at = NULL, matched_id = NULL, match_score = NULL, notes = ? WHERE id = ?")
                .bind(JSON.stringify([TEACHER_LOOKED, ...notes.filter((note) => note !== TEACHER_LOOKED)].slice(0, 12)), row.id),
              db.prepare(
                "UPDATE challenge_submissions SET points = ? WHERE id = (SELECT id FROM challenge_submissions WHERE account_id = ? AND challenge_id = ? AND passed = 1 AND id != ? ORDER BY created_at LIMIT 1) " +
                "AND NOT EXISTS (SELECT 1 FROM challenge_submissions WHERE account_id = ? AND challenge_id = ? AND points > 0)"
              ).bind(CHALLENGE_POINTS, row.account_id, row.challenge_id, row.id, row.account_id, row.challenge_id),
              db.prepare("DELETE FROM challenge_approved WHERE submission_id = ?").bind(row.id),
            ]);
            return response(request, env, { ok: true });
          }
        }
        throw new HttpError("Not found.", 404);
      }

      /* Legacy single-project routes. A browser holding a cached pre-picker bundle
         still autosaves through these, so they stay until that cache cannot exist.
         Both ends deliberately target the SAME row - most recently updated - so a
         stale bundle round-trips its own project instead of overwriting whichever
         row SQLite happened to return for an unordered LIMIT 1. */
      if (path === "/project" && request.method === "GET") {
        const project = await db.prepare("SELECT * FROM projects WHERE account_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1").bind(me.id).first();
        return response(request, env, { project: project ? projectFull(project) : null });
      }
      if (path === "/project" && request.method === "PUT") {
        const { title, files } = await readJson(request, JSON_LIMIT);
        const filesJson = projectFilesJson(files);
        const now = Date.now();
        const existing = await db.prepare("SELECT id FROM projects WHERE account_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1").bind(me.id).first();
        if (existing) await saveProject(db, existing.id, files, title, now);
        else await db.prepare("INSERT INTO projects (id, account_id, title, kind, files, created_at, updated_at) VALUES (?,?,?,?,?,?,?)").bind(crypto.randomUUID(), me.id, projectTitle(title), "web", filesJson, now, now).run();
        await touchAccount(db, me.id, now);
        return response(request, env, { ok: true, updatedAt: now });
      }

      /* The list never carries files: at 750 KB a project, a class set would be
         megabytes on every visit to the picker. length() is computed in SQLite. */
      if (path === "/projects" && request.method === "GET") {
        const mine = (await db.prepare("SELECT id, title, kind, created_at, updated_at, share_slug, length(files) AS size, (SELECT COUNT(*) FROM project_members m WHERE m.project_id = projects.id) AS members FROM projects WHERE account_id = ? AND deleted_at IS NULL").bind(me.id).all()).results;
        /* Projects somebody shared with this student. They are listed exactly
           like their own - one screen holds everything they can open - and the
           owner's name rides along so the card can say whose it is. */
        const shared = (await db.prepare(
          "SELECT p.id, p.title, p.kind, p.created_at, p.updated_at, p.share_slug, length(p.files) AS size, a.name AS owner_name, " +
          "(SELECT COUNT(*) FROM project_members m2 WHERE m2.project_id = p.id) AS members " +
          "FROM project_members m JOIN projects p ON p.id = m.project_id JOIN accounts a ON a.id = p.account_id " +
          "WHERE m.account_id = ? AND p.deleted_at IS NULL").bind(me.id).all()).results;
        const rows = [...mine, ...shared].sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
        return response(request, env, { projects: rows.map(projectSummary) });
      }
      if (path === "/projects" && request.method === "POST") {
        const { title, kind, files } = await readJson(request, JSON_LIMIT);
        const filesJson = projectFilesJson(files);
        // Owned projects only: being let into a friend's work costs a student
        // nothing, or a popular project would fill up everybody's account.
        const open = await db.prepare("SELECT COUNT(*) AS total FROM projects WHERE account_id = ? AND deleted_at IS NULL").bind(me.id).first();
        if ((open?.total || 0) >= PROJECT_LIMIT) throw new HttpError(`That is ${PROJECT_LIMIT} projects already. Delete one to make room for a new one.`);
        const id = crypto.randomUUID(), now = Date.now();
        await db.prepare("INSERT INTO projects (id, account_id, title, kind, files, created_at, updated_at) VALUES (?,?,?,?,?,?,?)")
          .bind(id, me.id, projectTitle(title), projectKind(kind), filesJson, now, now).run();
        await touchAccount(db, me.id, now);
        return response(request, env, { project: { id, title: projectTitle(title), kind: projectKind(kind), files: JSON.parse(filesJson), size: filesJson.length, createdAt: now, updatedAt: now } });
      }
      /* Every per-id route scopes on account_id in the WHERE rather than checking
         ownership afterwards, and answers 404 rather than 403 - a guessed id must
         not confirm that somebody else's project exists. */
      /* ---- instructor: see your class, and catch a student up ----
         An instructor may read the roster for their OWN class and seed a
         project into a student in it. That is the first place in this API where
         one account writes into another, so the class match is checked against
         the signed-in account's own class_id rather than anything in the body,
         and it only ever CREATES a project - it can never overwrite work a
         student already has. */
      const classStaff = (classId) =>
        me.role === "admin" || (me.role === "instructor" && me.class_id === classId);

      const rosterMatch = path.match(/^\/class\/([^/]+)\/students$/);
      if (rosterMatch && request.method === "GET") {
        const classId = rosterMatch[1];
        if (!classStaff(classId)) throw new HttpError("Not your class.", 403);
        const rows = (await db.prepare(
          "SELECT a.id, a.name, a.last_seen, a.username, a.is_permanent, " +
          "(SELECT COUNT(*) FROM projects p WHERE p.account_id = a.id AND p.deleted_at IS NULL) AS projects " +
          "FROM accounts a WHERE a.class_id = ? AND a.role = 'student' ORDER BY a.name"
        ).bind(classId).all()).results;
        return response(request, env, { students: rows.map((r) => ({
          id: r.id, name: r.name, lastSeen: r.last_seen, projects: r.projects,
          username: r.username || null, hasAccount: !!r.is_permanent })) });
      }

      // An instructor may enrol a student into their own class. A real account
      // rather than a guest one, because guests are keyed by (class, name) - two
      // students called Alex silently share one account and overwrite each other.
      if (rosterMatch && request.method === "POST") {
        const classId = rosterMatch[1];
        if (!classStaff(classId)) throw new HttpError("Not your class.", 403);
        const { name, username, password } = await readJson(request);
        const cleanName = String(name || "").trim().slice(0, 40);
        const cleanUser = String(username || "").trim().toLowerCase();
        if (!cleanName || !cleanUser || !password) throw new HttpError("Need a name, a username and a password.");
        if (!/^[a-z0-9._-]{3,32}$/.test(cleanUser)) throw new HttpError("Usernames are 3-32 characters: letters, numbers, dot, dash, underscore.");
        if (String(password).length < 6) throw new HttpError("Passwords need at least 6 characters.");
        if (await db.prepare("SELECT id FROM accounts WHERE username = ?").bind(cleanUser).first()) {
          throw new HttpError("That username is taken.", 409);
        }
        const { hash, salt } = await hashPassword(String(password));
        const id = crypto.randomUUID(), now = Date.now();
        await db.prepare("INSERT INTO accounts (id, class_id, name, username, password_hash, password_salt, is_permanent, role, created_at, last_seen) VALUES (?,?,?,?,?,?,1,'student',?,?)")
          .bind(id, classId, cleanName, cleanUser, hash, salt, now, now).run();
        await rememberClassroom(db, id, classId, "student");
        return response(request, env, { student: { id, name: cleanName, username: cleanUser } });
      }

      // Reset a student's password. Only for accounts the teacher made - a
      // guest has no password to reset. Every existing session is dropped, so a
      // device left signed in somewhere does not keep working afterwards.
      const pwMatch = path.match(/^\/class\/([^/]+)\/students\/([^/]+)\/password$/);
      if (pwMatch && request.method === "POST") {
        const classId = pwMatch[1];
        if (!classStaff(classId)) throw new HttpError("Not your class.", 403);
        const { password } = await readJson(request);
        if (String(password || "").length < 6) throw new HttpError("Passwords need at least 6 characters.");
        const student = await db.prepare(
          "SELECT id, name, username FROM accounts WHERE id = ? AND class_id = ? AND role = 'student'"
        ).bind(pwMatch[2], classId).first();
        if (!student) throw new HttpError("No such student in this class.", 404);
        if (!student.username) {
          throw new HttpError("They joined as a guest, so there is no password to reset. Add them as a student to give them an account.");
        }
        const { hash, salt } = await hashPassword(String(password));
        await db.batch([
          db.prepare("UPDATE accounts SET password_hash = ?, password_salt = ? WHERE id = ?").bind(hash, salt, student.id),
          db.prepare("DELETE FROM sessions WHERE account_id = ?").bind(student.id),
        ]);
        return response(request, env, { ok: true, name: student.name, username: student.username });
      }

      const seedMatch = path.match(/^\/class\/([^/]+)\/seed$/);
      if (seedMatch && request.method === "POST") {
        const classId = seedMatch[1];
        if (!classStaff(classId)) throw new HttpError("Not your class.", 403);
        const { accountId, title, files, kind } = await readJson(request, JSON_LIMIT);
        const student = await db.prepare(
          "SELECT id FROM accounts WHERE id = ? AND class_id = ? AND role = 'student'"
        ).bind(String(accountId || ""), classId).first();
        if (!student) throw new HttpError("No such student in this class.", 404);
        // Whatever the source, the key never travels. A teacher copying one of
        // their own projects would otherwise hand the student their key, and the
        // student would be spending the teacher's rate limit under the teacher's
        // name. Reset to the placeholder the course tells them to replace.
        const clean = {};
        for (const [name, text] of Object.entries(files || {})) {
          clean[name] = typeof text === "string"
            ? text.replace(/sk-[A-Za-z0-9_-]{6,}/g, "sk-class-put-your-own-key-here")
            : text;
        }
        const filesJson = projectFilesJson(clean);
        const open = await db.prepare(
          "SELECT COUNT(*) AS total FROM projects WHERE account_id = ? AND deleted_at IS NULL"
        ).bind(student.id).first();
        if ((open?.total || 0) >= PROJECT_LIMIT) throw new HttpError("That student has no room for another project.");
        const id = crypto.randomUUID(), now = Date.now();
        await db.prepare("INSERT INTO projects (id, account_id, title, kind, files, created_at, updated_at) VALUES (?,?,?,?,?,?,?)")
          .bind(id, student.id, projectTitle(title), projectKind(kind), filesJson, now, now).run();
        return response(request, env, { project: { id, title: projectTitle(title) } });
      }

      /* ---- instructor: read and edit a student's saved work ----
         The async twin of the live room. A teacher may browse any project a
         student in THEIR class has saved, and edit it (a review/fix pass while
         the student is offline). The class match is checked against the signed-in
         account, never the body, and the target must really be a student in that
         class. Editing another account's work is deliberate here, so - unlike
         seed, which only ever creates - PUT overwrites; it is last-write-wins
         against the student's own autosave, which is fine for offline review. */
      const stuProjMatch = path.match(/^\/class\/([^/]+)\/students\/([^/]+)\/projects(?:\/([^/]+))?$/);
      if (stuProjMatch) {
        const classId = stuProjMatch[1], accountId = stuProjMatch[2], projectId = stuProjMatch[3];
        if (!classStaff(classId)) throw new HttpError("Not your class.", 403);
        const student = await db.prepare(
          "SELECT id FROM accounts WHERE id = ? AND class_id = ? AND role = 'student'"
        ).bind(accountId, classId).first();
        if (!student) throw new HttpError("No such student in this class.", 404);

        if (!projectId && request.method === "GET") {
          const rows = (await db.prepare(
            "SELECT id, title, kind, created_at, updated_at, share_slug, length(files) AS size " +
            "FROM projects WHERE account_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC"
          ).bind(accountId).all()).results;
          return response(request, env, { projects: rows.map(projectSummary) });
        }
        if (projectId && request.method === "GET") {
          const row = await db.prepare(
            "SELECT * FROM projects WHERE id = ? AND account_id = ? AND deleted_at IS NULL"
          ).bind(projectId, accountId).first();
          if (!row) throw new HttpError("No such project.", 404);
          return response(request, env, { project: projectFull(row) });
        }
        if (projectId && request.method === "PUT") {
          const row = await db.prepare(
            "SELECT id FROM projects WHERE id = ? AND account_id = ? AND deleted_at IS NULL"
          ).bind(projectId, accountId).first();
          if (!row) throw new HttpError("No such project.", 404);
          const body = await readJson(request, JSON_LIMIT);
          const now = Date.now();
          let clean;
          if (body.files !== undefined) {
            // Never let a teacher's own key land in a student's file (they would
            // spend the teacher's rate limit under the teacher's name). Same
            // placeholder the course tells them to replace, matching seed.
            clean = {};
            for (const [name, text] of Object.entries(body.files || {})) {
              clean[name] = typeof text === "string"
                ? text.replace(/sk-[A-Za-z0-9_-]{6,}/g, "sk-class-put-your-own-key-here")
                : text;
            }
          }
          await saveProject(db, projectId, clean, body.title, now);
          return response(request, env, { ok: true, updatedAt: now });
        }
      }

      /* Sharing is off until a student turns it on, and revoking really revokes:
         the slug is cleared, so the old link 404s rather than going stale. */
      const shareMatch = path.match(/^\/projects\/([^/]+)\/share$/);
      if (shareMatch) {
        const row = await db.prepare("SELECT id, title, kind, share_slug FROM projects WHERE id = ? AND account_id = ? AND deleted_at IS NULL").bind(shareMatch[1], me.id).first();
        if (!row) throw new HttpError("No such project.", 404);
        if (request.method === "POST") {
          if (row.kind !== "web") throw new HttpError("Only web projects can be shared.");
          if (row.share_slug) return response(request, env, { slug: row.share_slug });
          // Retry on the astronomically unlikely slug collision rather than 500.
          for (let attempt = 0; attempt < 5; attempt++) {
            const slug = shareSlug(row.title);
            try {
              await db.prepare("UPDATE projects SET share_slug = ?, shared_at = ? WHERE id = ?").bind(slug, Date.now(), row.id).run();
              return response(request, env, { slug });
            } catch { /* UNIQUE clash - try another */ }
          }
          throw new HttpError("Could not make a share link. Try again.", 500);
        }
        if (request.method === "DELETE") {
          await db.prepare("UPDATE projects SET share_slug = NULL, shared_at = NULL WHERE id = ?").bind(row.id).run();
          return response(request, env, { ok: true });
        }
      }

      /* Opening a shared project. Two members who both have it open must not
         both be saving it: whole files go to D1 on a debounce, so the second
         save would quietly throw away the first student's afternoon.

         So one browser holds the room and does the saving, and everybody else
         connects to it and types through the live document. The holder touches
         beat_at every half minute; a room nobody has touched for two beats is
         nobody's, and the next member to open the project takes it over. The
         code stays with the room the whole time - it is what the owner reads
         out to invite somebody new, and it must not change under them. */
      const sessionMatch = path.match(/^\/projects\/([^/]+)\/session$/);
      if (sessionMatch && request.method === "POST") {
        const projectId = sessionMatch[1];
        const { renew, claim } = await readJson(request).catch(() => ({}));
        const row = await projectForMe(db, projectId, me.id, "p.id, p.title, p.kind");
        if (!row) throw new HttpError("No such project.", 404);
        const now = Date.now(), until = now + COEDIT_HOURS;
        const current = await db.prepare("SELECT code, peer_id, host_id, beat_at, expires_at FROM coedit_rooms WHERE project_id = ?").bind(row.id).first();
        const held = !!current && current.expires_at > now && current.beat_at > now - COEDIT_STALE;
        /* claim is a member saying the holder has stopped answering. Only the
           browser at the other end of that connection can know it, so it is
           taken at its word; a holder that was in fact alive finds out on its
           next beat, stops saving and rejoins as a guest. One writer again
           within half a minute, which is shorter than the debounce it would
           have taken to do any harm. */
        if (held && current.host_id !== me.id && !claim) {
          const host = await db.prepare("SELECT name FROM accounts WHERE id = ?").bind(current.host_id).first();
          return response(request, env, { role: "guest", room: { code: current.code, peerId: current.peer_id, projectId: row.id, title: row.title, kind: projectKind(row.kind), host: (host && host.name) || "Your partner", hostId: current.host_id, expiresAt: current.expires_at } });
        }
        // Free, or already mine: this browser is the one that saves.
        const code = current ? current.code : await freshCoeditCode(db);
        /* Keep the id this browser is ALREADY hosting on - the beat comes
           through here too, and handing back a new id every thirty seconds
           would point every guest at a peer nobody is listening on. A room
           taken over from somebody else always gets a fresh one. */
        const peerId = current && current.host_id === me.id && !renew ? current.peer_id : `utg-coedit-${rndHex(24)}`;
        await db.prepare("INSERT INTO coedit_rooms (code, project_id, host_id, peer_id, opened_at, expires_at, beat_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET host_id=excluded.host_id, peer_id=excluded.peer_id, expires_at=excluded.expires_at, beat_at=excluded.beat_at")
          .bind(code, row.id, me.id, peerId, current ? current.beat_at || now : now, until, now).run();
        return response(request, env, { role: "host", room: { code, peerId, projectId: row.id, title: row.title, kind: projectKind(row.kind), host: me.name, hostId: me.id, expiresAt: until } });
      }

      const projectMatch = path.match(/^\/projects\/([^/]+)$/);
      if (projectMatch) {
        const projectId = projectMatch[1];
        if (request.method === "GET") {
          const row = await projectForMe(db, projectId, me.id);
          if (!row) throw new HttpError("No such project.", 404);
          return response(request, env, { project: projectFull(row) });
        }
        if (request.method === "PUT") {
          const body = await readJson(request, JSON_LIMIT);
          /* A member writes too. Two people editing the same project are kept
             to ONE writer by the room below - whoever holds it sends both
             their work here - so this route does not have to arbitrate. */
          const row = await projectForMe(db, projectId, me.id, "p.id");
          if (!row) throw new HttpError("No such project.", 404);
          const now = Date.now();
          // kind is fixed at creation: a Java project must not quietly become a web one.
          await saveProject(db, projectId, body.files, body.title, now);
          await touchAccount(db, me.id, now);
          return response(request, env, { ok: true, updatedAt: now });
        }
        if (request.method === "DELETE") {
          const row = await projectForMe(db, projectId, me.id, "p.id");
          if (!row) throw new HttpError("No such project.", 404);
          /* A member leaves; only the owner deletes. Letting somebody delete a
             project they were merely invited into would mean one afternoon's
             falling-out could take away a term's work. */
          if (!row.mine) {
            await db.prepare("DELETE FROM project_members WHERE project_id = ? AND account_id = ?").bind(projectId, me.id).run();
            return response(request, env, { ok: true, left: true });
          }
          // Soft delete. A 12-year-old deleting the wrong card has 30 days of grace.
          await db.prepare("UPDATE projects SET deleted_at = ? WHERE id = ?").bind(Date.now(), projectId).run();
          // Nobody keeps a card pointing at a project that is gone, and a live
          // code must not outlive the project it points at.
          await db.batch([
            db.prepare("DELETE FROM coedit_rooms WHERE project_id = ?").bind(projectId),
            db.prepare("DELETE FROM project_members WHERE project_id = ?").bind(projectId),
          ]);
          return response(request, env, { ok: true });
        }
      }

      if (path === "/media" && request.method === "GET") {
        const rows = (await db.prepare("SELECT id, name, kind, mime, size, created_at FROM media WHERE account_id = ? ORDER BY created_at DESC").bind(me.id).all()).results;
        const media = await Promise.all(rows.map(async (item) => ({ ...item, createdAt: item.created_at, url: await signedMediaUrl(url, env, item.id, me.id) })));
        return response(request, env, { media });
      }
      if (path === "/media" && request.method === "POST") {
        if (!env.MEDIA) throw new HttpError("Media storage is not enabled.", 503);
        const kind = url.searchParams.get("kind");
        const mime = url.searchParams.get("mime") || "application/octet-stream";
        const name = (url.searchParams.get("name") || "upload").slice(0, 80);
        /* A photograph arrives re-encoded as WebP, which is the whole reason
           the browser is made to compress before it uploads. PNG is here for
           pixel art: the drawing tool saves one hard-edged, see-through pixel
           at a time, and re-encoding that to lossy WebP softens every edge a
           child deliberately drew. */
        const okImage = mime === "image/webp" || mime === "image/png";
        if ((kind !== "image" && kind !== "audio") || (kind === "image" && !okImage) || (kind === "audio" && mime !== "audio/mpeg")) throw new HttpError("Unsupported media type.");
        const body = await readBytes(request, parseInt(env.MAX_MEDIA_BYTES || "4000000", 10));
        if (!body.byteLength) throw new HttpError("Empty file.");
        const id = crypto.randomUUID(), now = Date.now(), key = `${me.id}/${id}`;
        await env.MEDIA.put(key, body, { httpMetadata: { contentType: mime, cacheControl: "private, no-store" } });
        await db.prepare("INSERT INTO media (id, account_id, name, kind, mime, size, r2_key, created_at) VALUES (?,?,?,?,?,?,?,?)")
          .bind(id, me.id, name, kind, mime, body.byteLength, key, now).run();
        return response(request, env, { media: { id, name, kind, mime, size: body.byteLength, url: await signedMediaUrl(url, env, id, me.id), createdAt: now } });
      }
      const mediaMatch = path.match(/^\/media\/([^/]+)$/);
      if (mediaMatch && request.method === "DELETE") {
        const media = await db.prepare("SELECT * FROM media WHERE id = ? AND account_id = ?").bind(mediaMatch[1], me.id).first();
        if (!media) throw new HttpError("No such file.", 404);
        if (env.MEDIA) await env.MEDIA.delete(media.r2_key);
        await db.prepare("DELETE FROM media WHERE id = ?").bind(media.id).run();
        return response(request, env, { ok: true });
      }

      const roomMatch = path.match(/^\/classroom\/([^/]+)$/);
      if (roomMatch) {
        const classId = roomMatch[1];
        if (!canHostClass(me, classId)) throw new HttpError("Instructors only.", 403);
        if (request.method === "GET") {
          const saved = await db.prepare("SELECT record, updated_at FROM classrooms WHERE class_id = ?").bind(classId).first();
          return response(request, env, { classroom: saved ? { record: JSON.parse(saved.record), updatedAt: saved.updated_at } : null });
        }
        if (request.method === "PUT") {
          const { record } = await readJson(request, CLASSROOM_LIMIT);
          if (!record || typeof record !== "object" || Array.isArray(record)) throw new HttpError("Missing classroom record.");
          const text = JSON.stringify(record);
          if (enc.encode(text).byteLength > CLASSROOM_LIMIT) throw new HttpError("Classroom record is too large.", 413);
          const now = Date.now();
          await db.prepare("INSERT INTO classrooms (class_id, record, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(class_id) DO UPDATE SET record=excluded.record, updated_at=excluded.updated_at, updated_by=excluded.updated_by WHERE classrooms.record IS NOT excluded.record")
            .bind(classId, text, now, me.id).run();
          return response(request, env, { ok: true, updatedAt: now });
        }
      }

      if (path === "/live/open" && request.method === "POST") {
        const { classId } = await readJson(request);
        if (!canHostClass(me, classId)) throw new HttpError("Instructors only.", 403);
        const now = Date.now();
        const current = await db.prepare("SELECT * FROM live_rooms WHERE class_id = ?").bind(classId).first();
        if (current && current.expires_at > now && current.opened_by !== me.id) throw new HttpError("This classroom is already open by another instructor.", 409);
        const peerId = current && current.expires_at > now ? current.peer_id : `utg-live-${rndHex(24)}`;
        await db.prepare("INSERT INTO live_rooms (class_id, peer_id, opened_by, opened_at, expires_at) VALUES (?,?,?,?,?) ON CONFLICT(class_id) DO UPDATE SET peer_id=excluded.peer_id, opened_by=excluded.opened_by, opened_at=excluded.opened_at, expires_at=excluded.expires_at")
          .bind(classId, peerId, me.id, now, now + 4 * 60 * 60 * 1000).run();
        await rememberClassroom(db, me.id, classId, "instructor");
        return response(request, env, { room: { classId, peerId, expiresAt: now + 4 * 60 * 60 * 1000 } });
      }
      const liveMatch = path.match(/^\/live\/([^/]+)$/);
      if (liveMatch) {
        const classId = liveMatch[1];
        if (!canUseClass(me, classId)) throw new HttpError("This account cannot access that classroom.", 403);
        if (request.method === "GET") {
          const room = await db.prepare("SELECT peer_id, expires_at FROM live_rooms WHERE class_id = ?").bind(classId).first();
          if (!room || room.expires_at < Date.now()) return response(request, env, { room: null });
          return response(request, env, { room: { classId, peerId: room.peer_id, expiresAt: room.expires_at } });
        }
        if (request.method === "DELETE") {
          if (!canHostClass(me, classId)) throw new HttpError("Instructors only.", 403);
          await db.prepare("DELETE FROM live_rooms WHERE class_id = ? AND (opened_by = ? OR ? = 'admin')").bind(classId, me.id, me.role).run();
          return response(request, env, { ok: true });
        }
      }

      /* Co-editing. The owner opens a room on one of their own projects and
         reads the code to a friend; the friend redeems it for the host's PeerJS
         id and connects. The server only brokers that introduction - the
         document itself never passes through here.

         Anyone signed in may redeem a code. There is deliberately no same-class
         rule: two friends in different periods should be able to build a game
         together, and the code IS the permission. What guards it is that the
         code is random, short-lived, and revocable by its owner at any moment. */
      if (path === "/coedit/open" && request.method === "POST") {
        const { projectId, renew } = await readJson(request);
        // Members invite too: a project shared with three people belongs on
        // all three screens, and any of them may read the code to a fourth.
        const row = await projectForMe(db, String(projectId || ""), me.id, "p.id, p.title, p.kind");
        if (!row) throw new HttpError("No such project.", 404);
        const now = Date.now(), until = now + COEDIT_HOURS;
        const holder = await db.prepare("SELECT host_id, beat_at, expires_at FROM coedit_rooms WHERE project_id = ?").bind(row.id).first();
        if (holder && holder.host_id !== me.id && holder.expires_at > now && holder.beat_at > now - COEDIT_STALE) {
          throw new HttpError("Somebody else has this project open. Open it from your projects screen to join them.", 409);
        }
        // An expired room for this project still holds the UNIQUE project_id,
        // and its code no longer works. Clear it before claiming a new one.
        await db.prepare("DELETE FROM coedit_rooms WHERE project_id = ? AND expires_at <= ?").bind(row.id, now).run();
        const current = await db.prepare("SELECT code, peer_id FROM coedit_rooms WHERE project_id = ?").bind(row.id).first();
        const code = current ? current.code : await freshCoeditCode(db);
        /* renew keeps the CODE and changes only the peer id. The signalling
           broker holds a disconnected peer id for about a minute, so a child
           who steps back to their projects list and returns cannot reclaim the
           one they just had. The code is what they read out loud and what their
           friend is still holding; the peer id behind it is ours to replace. */
        const peerId = current && !renew ? current.peer_id : `utg-coedit-${rndHex(24)}`;
        await db.prepare("INSERT INTO coedit_rooms (code, project_id, host_id, peer_id, opened_at, expires_at, beat_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET host_id=excluded.host_id, peer_id=excluded.peer_id, expires_at=excluded.expires_at, beat_at=excluded.beat_at")
          .bind(code, row.id, me.id, peerId, now, until, now).run();
        return response(request, env, { room: { code, peerId, projectId: row.id, title: row.title, kind: projectKind(row.kind), host: me.name, expiresAt: until } });
      }
      const coeditMatch = path.match(/^\/coedit\/([^/]+)$/);
      if (coeditMatch) {
        const code = normalizeCoeditCode(coeditMatch[1]);
        if (request.method === "GET") {
          const row = code && await db.prepare(
            "SELECT c.code, c.project_id, c.peer_id, c.host_id, c.expires_at, p.title, p.kind, p.account_id AS owner_id, a.name AS host_name " +
            "FROM coedit_rooms c JOIN projects p ON p.id = c.project_id JOIN accounts a ON a.id = c.host_id " +
            "WHERE c.code = ? AND p.deleted_at IS NULL").bind(code).first();
          if (!row || row.expires_at < Date.now()) {
            // Charge only the MISSES, and charge them to the ACCOUNT. Thirty
            // students share one school address: a per-address cap on mistyped
            // codes is a cap on the lesson. A child who keeps getting it wrong
            // is throttled alone; a machine working through the code space
            // still meets the much looser address cap.
            await coeditMissed(db, request, me.id);
            throw new HttpError("That code is not open. Ask your partner to open the project and press Share for a fresh one.", 404);
          }
          /* This is the moment a project becomes shared. Before it, a code let
             you into somebody's editor for the afternoon and you left with
             nothing; now the project joins your own projects screen and it is
             still there next week, whoever happens to be online. */
          if (row.owner_id !== me.id) {
            await db.prepare("INSERT OR IGNORE INTO project_members (project_id, account_id, joined_at) VALUES (?,?,?)")
              .bind(row.project_id, me.id, Date.now()).run();
          }
          return response(request, env, { room: { code: row.code, peerId: row.peer_id, projectId: row.project_id, title: row.title, kind: projectKind(row.kind), host: row.host_name, hostId: row.host_id, expiresAt: row.expires_at } });
        }
        if (request.method === "DELETE") {
          await db.prepare("DELETE FROM coedit_rooms WHERE code = ? AND host_id = ?").bind(code || "", me.id).run();
          return response(request, env, { ok: true });
        }
      }

      if (path.startsWith("/admin/")) {
        if (me.role !== "admin") throw new HttpError("Admins only.", 403);

        // The demo AI key that checkpoint slides run with. Stored server-side,
        // set here by an admin, read back for confirmation (the admin who sets
        // it may see it; nobody else does).
        //
        // The challenge key is a second, separate one, which /challenges/ask
        // uses on a student's behalf - it never reaches a browser. Every
        // class's hand-ins spend it, so keeping it apart means the gateway can
        // give it a budget of its own, and replacing it never touches the
        // teachers' checkpoints.
        const keyMatch = path.match(/^\/admin\/(demo|challenge)-key$/);
        const keySetting = keyMatch && (keyMatch[1] === "demo" ? "demo_ai_key" : "challenge_ai_key");
        if (keySetting && request.method === "GET") {
          const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(keySetting).first();
          return response(request, env, { key: (row && row.value) || null });
        }
        if (keySetting && request.method === "PUT") {
          const { key } = await readJson(request, 4000);
          const clean = String(key || "").trim();
          if (clean) {
            await db.prepare("INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by")
              .bind(keySetting, clean, Date.now(), me.id).run();
          } else {
            await db.prepare("DELETE FROM settings WHERE key = ?").bind(keySetting).run();
          }
          return response(request, env, { key: clean || null });
        }

        if (path === "/admin/site-access" && request.method === "GET") {
          const rows = (await db.prepare("SELECT * FROM site_access ORDER BY classroom_class_id, label").all()).results;
          return response(request, env, { profiles: rows.map((row) => ({
            id: row.code_hash, code: row.code_plain || null, label: row.label, enabled: !!row.enabled, tools: JSON.parse(row.tools), print: !!row.print_allowed,
            play: JSON.parse(row.play), classroom: row.classroom_class_id ? { classId: row.classroom_class_id, role: row.classroom_role } : null,
            curriculumEnabled: !!row.classroom_class_id && profileAllows(row, "classroom"), hours: row.hours || "", updatedAt: row.updated_at,
          })) });
        }
        const siteAccessMatch = path.match(/^\/admin\/site-access\/([a-f0-9]{64})$/);
        if (siteAccessMatch && request.method === "PATCH") {
          const current = await db.prepare("SELECT * FROM site_access WHERE code_hash = ?").bind(siteAccessMatch[1]).first();
          if (!current) throw new HttpError("No such access profile.", 404);
          const body = await readJson(request, 2000);
          const label = body.label == null ? current.label : String(body.label).trim().slice(0, 80);
          const hours = body.hours == null ? current.hours : String(body.hours).trim().slice(0, 20);
          if (!label) throw new HttpError("Profile label is required.");
          if (hours && !/^(\d{1,2}):\d{2}\s*-\s*(\d{1,2}):\d{2}$/.test(hours)) throw new HttpError("Hours must look like 09:00-12:15.");
          const enabled = body.enabled == null ? !!current.enabled : !!body.enabled;
          let tools = body.tools == null ? current.tools : JSON.stringify(allowedScope(body.tools, SITE_TOOLS, "Modules"));
          if (current.classroom_class_id && body.curriculumEnabled != null && body.tools == null) tools = JSON.stringify(classroomTools(current, !!body.curriculumEnabled));
          const play = body.play == null ? current.play : JSON.stringify(allowedScope(body.play, PLAY_GAMES, "Games"));
          const classroomEnabled = profileAllows({ tools }, "classroom");
          await db.prepare("UPDATE site_access SET label = ?, enabled = ?, tools = ?, print_allowed = ?, play = ?, hours = ?, updated_at = ? WHERE code_hash = ?")
            .bind(label, enabled ? 1 : 0, tools, body.print == null ? current.print_allowed : body.print ? 1 : 0, play, hours || null, Date.now(), current.code_hash).run();
          if (current.classroom_class_id && (!enabled || !classroomEnabled)) {
            await db.prepare("DELETE FROM sessions WHERE account_id IN (SELECT id FROM accounts WHERE class_id = ? AND role = ?)")
              .bind(current.classroom_class_id, current.classroom_role).run();
          }
          return response(request, env, { ok: true });
        }
        const siteAccessCodeMatch = path.match(/^\/admin\/site-access\/([a-f0-9]{64})\/code$/);
        if (siteAccessCodeMatch && request.method === "PUT") {
          const current = await db.prepare("SELECT * FROM site_access WHERE code_hash = ?").bind(siteAccessCodeMatch[1]).first();
          if (!current) throw new HttpError("No such access profile.", 404);
          const code = normalizeCode((await readJson(request, 200)).code);
          if (!validCode(code)) throw new HttpError("Codes must be 4 letters/numbers, or 8-32 letters, numbers, or hyphens.");
          const nextSiteHash = await siteCodeHash(code);
          if (nextSiteHash !== current.code_hash && await db.prepare("SELECT code_hash FROM site_access WHERE code_hash = ?").bind(nextSiteHash).first()) throw new HttpError("That code is already in use.", 409);
          const statements = [db.prepare("UPDATE site_access SET code_hash = ?, code_plain = ?, updated_at = ? WHERE code_hash = ?").bind(nextSiteHash, code, Date.now(), current.code_hash)];
          statements.push(db.prepare("UPDATE account_access SET code_hash = ? WHERE code_hash = ?").bind(nextSiteHash, current.code_hash));
          if (current.classroom_class_id && (current.classroom_role === "student" || current.classroom_role === "instructor")) {
            const column = current.classroom_role === "student" ? "student_code_hash" : "instructor_code_hash";
            statements.push(db.prepare(`UPDATE class_access SET ${column} = ?, updated_at = ? WHERE class_id = ?`).bind(await codeHash(current.classroom_role, code), Date.now(), current.classroom_class_id));
          }
          await db.batch(statements);
          return response(request, env, { ok: true });
        }
        if (path === "/admin/accounts" && request.method === "GET") {
          const classId = url.searchParams.get("classId");
          const rows = classId ? (await db.prepare("SELECT * FROM accounts WHERE class_id = ? ORDER BY is_permanent DESC, last_seen DESC").bind(classId).all()).results : (await db.prepare("SELECT * FROM accounts ORDER BY is_permanent DESC, last_seen DESC").all()).results;
          const registered = new Map();
          for (const row of (await db.prepare("SELECT account_id, code_hash FROM account_access").all()).results) registered.set(row.account_id, [...(registered.get(row.account_id) || []), row.code_hash]);
          return response(request, env, { accounts: rows.map((row) => ({ ...publicAccount(row), access: registered.get(row.id) || [] })) });
        }
        if (path === "/admin/access-lockouts" && request.method === "GET") {
          const rows = (await db.prepare("SELECT browser_key, attempt_count, lock_level, locked_until, updated_at FROM access_lockouts ORDER BY updated_at DESC").all()).results;
          return response(request, env, { lockouts: rows.map((row) => ({ browserKey: row.browser_key, attemptCount: row.attempt_count, lockLevel: row.lock_level, lockedUntil: row.locked_until, updatedAt: row.updated_at })) });
        }
        const lockoutMatch = path.match(/^\/admin\/access-lockouts\/([^/]+)$/);
        if (lockoutMatch && request.method === "DELETE") {
          await db.prepare("DELETE FROM access_lockouts WHERE browser_key = ?").bind(lockoutMatch[1]).run();
          return response(request, env, { ok: true });
        }
        if (path === "/admin/account" && request.method === "POST") {
          const { classId, name, username, password, role } = await readJson(request);
          const cleanRole = role === "instructor" ? "instructor" : "student";
          if (!classId || !name || !username || !password) throw new HttpError("Need class, name, username, and password.");
          if (await db.prepare("SELECT id FROM accounts WHERE username = ?").bind(String(username).trim()).first()) throw new HttpError("That username is taken.", 409);
          const { hash, salt } = await hashPassword(password), id = crypto.randomUUID(), now = Date.now();
          await db.prepare("INSERT INTO accounts (id, class_id, name, username, password_hash, password_salt, is_permanent, role, created_at, last_seen) VALUES (?,?,?,?,?,?,1,?,?,?)")
            .bind(id, String(classId).trim(), String(name).trim().slice(0, 40), String(username).trim(), hash, salt, cleanRole, now, now).run();
          await rememberClassroom(db, id, String(classId).trim(), cleanRole);
          return response(request, env, { account: publicAccount(await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(id).first()) });
        }
        const accessMatch = path.match(/^\/admin\/class-access\/([^/]+)$/);
        if (accessMatch && request.method === "PUT") {
          const classId = accessMatch[1];
          const { studentCode, instructorCode } = await readJson(request);
          const student = normalizeCode(studentCode), instructor = normalizeCode(instructorCode);
          if (!validCode(student) || !validCode(instructor)) throw new HttpError("Codes must be 4 letters/numbers, or 8-32 letters, numbers, or hyphens.");
          const now = Date.now();
          const old = await db.prepare("SELECT instructor_account_id FROM class_access WHERE class_id = ?").bind(classId).first();
          let instructorAccountId = old && old.instructor_account_id;
          if (!instructorAccountId) {
            instructorAccountId = crypto.randomUUID();
            await db.prepare("INSERT INTO accounts (id, class_id, name, is_permanent, role, created_at, last_seen) VALUES (?,?,?,1,'instructor',?,?)")
              .bind(instructorAccountId, classId, `${classId.toUpperCase()} Instructor`, now, now).run();
          }
          await rememberClassroom(db, instructorAccountId, classId, "instructor");
          await db.prepare("INSERT INTO class_access (class_id, student_code_hash, instructor_code_hash, instructor_account_id, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(class_id) DO UPDATE SET student_code_hash=excluded.student_code_hash, instructor_code_hash=excluded.instructor_code_hash, updated_at=excluded.updated_at")
            .bind(classId, await codeHash("student", student), await codeHash("instructor", instructor), instructorAccountId, now).run();
          for (const [role, code] of [["student", student], ["instructor", instructor]]) {
            const existing = await db.prepare("SELECT * FROM site_access WHERE classroom_class_id = ? AND classroom_role = ?").bind(classId, role).first();
            const profile = existing || { label: `${classId.toUpperCase()} ${role === "student" ? "Students" : "Instructor"}`, tools: JSON.stringify(["classroom"]), print_allowed: role === "instructor" ? 1 : 0, play: "[]", hours: null };
            await db.prepare("DELETE FROM site_access WHERE classroom_class_id = ? AND classroom_role = ?").bind(classId, role).run();
            await db.prepare("INSERT INTO site_access (code_hash, code_plain, label, enabled, tools, print_allowed, play, classroom_class_id, classroom_role, hours, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
              .bind(await siteCodeHash(code), code, profile.label, profile.enabled == null ? 1 : profile.enabled, profile.tools, profile.print_allowed, profile.play, classId, role, profile.hours, now).run();
            if (existing) await db.prepare("UPDATE account_access SET code_hash = ? WHERE code_hash = ?").bind(await siteCodeHash(code), existing.code_hash).run();
          }
          return response(request, env, { ok: true });
        }
        // Register an account to exactly these access codes (by hash).
        const accountAccessMatch = path.match(/^\/admin\/account\/([^/]+)\/access$/);
        if (accountAccessMatch && request.method === "PUT") {
          const id = accountAccessMatch[1];
          if (!await db.prepare("SELECT id FROM accounts WHERE id = ?").bind(id).first()) throw new HttpError("No such account.", 404);
          const { codes } = await readJson(request, 20000);
          if (!Array.isArray(codes) || codes.some((code) => !/^[a-f0-9]{64}$/.test(String(code)))) throw new HttpError("Codes must be a list of access codes.");
          const wanted = [...new Set(codes.map(String))];
          const known = new Set((await db.prepare("SELECT code_hash FROM site_access").all()).results.map((row) => row.code_hash));
          if (wanted.some((code) => !known.has(code))) throw new HttpError("One of those codes no longer exists. Refresh and try again.", 409);
          const now = Date.now();
          await db.batch([db.prepare("DELETE FROM account_access WHERE account_id = ?").bind(id), ...wanted.map((code) => db.prepare("INSERT INTO account_access (account_id, code_hash, granted_at) VALUES (?,?,?)").bind(id, code, now))]);
          return response(request, env, { access: wanted });
        }
        const accountMatch = path.match(/^\/admin\/account\/([^/]+)$/);
        if (accountMatch) {
          const id = accountMatch[1];
          const account = await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(id).first();
          if (!account) throw new HttpError("No such account.", 404);
          if (request.method === "DELETE") {
            if (env.MEDIA) for (const { r2_key } of (await db.prepare("SELECT r2_key FROM media WHERE account_id = ?").bind(id).all()).results) await env.MEDIA.delete(r2_key);
            await db.batch([db.prepare("DELETE FROM coedit_rooms WHERE host_id = ?").bind(id), db.prepare("DELETE FROM project_members WHERE account_id = ?").bind(id), db.prepare("DELETE FROM project_members WHERE project_id IN (SELECT id FROM projects WHERE account_id = ?)").bind(id), db.prepare("DELETE FROM projects WHERE account_id = ?").bind(id), db.prepare("DELETE FROM media WHERE account_id = ?").bind(id), db.prepare("DELETE FROM sessions WHERE account_id = ?").bind(id), db.prepare("DELETE FROM account_classrooms WHERE account_id = ?").bind(id), db.prepare("DELETE FROM account_access WHERE account_id = ?").bind(id), db.prepare("DELETE FROM challenge_submissions WHERE account_id = ?").bind(id), db.prepare("DELETE FROM accounts WHERE id = ?").bind(id)]);
            return response(request, env, { ok: true });
          }
          if (request.method === "PATCH") {
            const body = await readJson(request), sets = [], values = [];
            if (body.name != null) { sets.push("name = ?"); values.push(String(body.name).trim().slice(0, 40)); }
            if (body.promote === true) sets.push("is_permanent = 1");
            if (body.username != null) {
              if (await db.prepare("SELECT id FROM accounts WHERE username = ? AND id != ?").bind(String(body.username).trim(), id).first()) throw new HttpError("That username is taken.", 409);
              sets.push("username = ?"); values.push(String(body.username).trim());
            }
            if (body.password) { const { hash, salt } = await hashPassword(String(body.password)); sets.push("password_hash = ?", "password_salt = ?"); values.push(hash, salt); }
            if (!sets.length) throw new HttpError("Nothing to change.");
            values.push(id);
            await db.prepare(`UPDATE accounts SET ${sets.join(", ")} WHERE id = ?`).bind(...values).run();
            if (body.promote === true || body.password) await db.prepare("DELETE FROM sessions WHERE account_id = ?").bind(id).run();
            return response(request, env, { account: publicAccount(await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(id).first()) });
          }
        }
      }

      return bad(request, env, "Not found.", 404);
    } catch (error) {
      if (error instanceof HttpError) return bad(request, env, error.message, error.status);
      return bad(request, env, "Server error.", 500);
    }
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil((async () => {
      const now = Date.now(), cutoff = now - parseInt(env.GUEST_TTL_DAYS || "120", 10) * DAY;
      const stale = (await env.DB.prepare("SELECT id FROM accounts WHERE is_permanent = 0 AND last_seen < ?").bind(cutoff).all()).results;
      for (const { id } of stale) {
        if (env.MEDIA) for (const { r2_key } of (await env.DB.prepare("SELECT r2_key FROM media WHERE account_id = ?").bind(id).all()).results) await env.MEDIA.delete(r2_key);
        await env.DB.batch([env.DB.prepare("DELETE FROM coedit_rooms WHERE host_id = ?").bind(id), env.DB.prepare("DELETE FROM project_members WHERE account_id = ?").bind(id), env.DB.prepare("DELETE FROM project_members WHERE project_id IN (SELECT id FROM projects WHERE account_id = ?)").bind(id), env.DB.prepare("DELETE FROM projects WHERE account_id = ?").bind(id), env.DB.prepare("DELETE FROM media WHERE account_id = ?").bind(id), env.DB.prepare("DELETE FROM sessions WHERE account_id = ?").bind(id), env.DB.prepare("DELETE FROM account_classrooms WHERE account_id = ?").bind(id), env.DB.prepare("DELETE FROM account_access WHERE account_id = ?").bind(id), env.DB.prepare("DELETE FROM challenge_submissions WHERE account_id = ?").bind(id), env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(id)]);
      }
      await env.DB.batch([env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now), env.DB.prepare("DELETE FROM live_rooms WHERE expires_at < ?").bind(now), env.DB.prepare("DELETE FROM coedit_rooms WHERE expires_at < ?").bind(now), env.DB.prepare("DELETE FROM rate_limits WHERE reset_at < ?").bind(now), env.DB.prepare("DELETE FROM classroom_access_grants WHERE expires_at < ? OR used_at IS NOT NULL").bind(now), env.DB.prepare("DELETE FROM projects WHERE deleted_at IS NOT NULL AND deleted_at < ?").bind(now - 30 * DAY)]);
      // Projects hard-deleted above leave their membership rows behind.
      await env.DB.prepare("DELETE FROM project_members WHERE project_id NOT IN (SELECT id FROM projects)").run();
    })());
  },
};
