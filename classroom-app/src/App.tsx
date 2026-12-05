import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import Peer, { DataConnection } from "peerjs";
import * as Y from "yjs";
import { Awareness, encodeAwarenessUpdate, applyAwarenessUpdate } from "y-protocols/awareness";
import { downloadFile, makeClass, makeStudent } from "./lib/classroom";
import { seedDoc, docToFiles, deriveLater, fileNames, filesMap, b64encode, b64decode, userColor } from "./lib/collab";
import { FileTree } from "./FileTree";
import { CollabEditor } from "./CollabEditor";
import { AdminApp } from "./AdminApp";
import { ChallengesApp } from "./ChallengesApp";
import { apiLoginGuest, apiLoginInstructor, apiGetClassroom, apiSaveClassroom, apiOpenLiveRoom, apiGetLiveRoom, apiCloseLiveRoom, apiListMedia, apiUploadMedia, apiDeleteMedia, apiMyClassrooms, apiForgetClassroom, apiGetProjectById, apiSaveProjectById, apiSaveProjectBeacon, apiEnterProject, apiUnshareProject, apiLoginAccount, apiClassStudents, apiStudentProjects, apiStudentProject, apiSaveStudentProject, apiDemoKey, apiSlideStates, expectedFilesAt, type ApiAccount, type ApiMedia, type ApiClassroomLink, type ApiClassStudent, type ApiProjectSummary, type ApiProject, type ApiCoeditRoom } from "./lib/api";
import { gatewayAsk } from "./lib/gatewayAsk";
import { compressImage, compressAudio } from "./lib/media";
import { classroomForId, peerOptions } from "./lib/rootCodes";
import { getClasses, persistentStorage, saveClass } from "./lib/storage";
import { buildPreview, ENTRY_FILE, isPreviewMessage, PREVIEW_ALLOW, PREVIEW_SANDBOX } from "./lib/preview";
import { usePreviewPages } from "./lib/usePreviewPages";
import { buildGamePreview, GAME_ENTRY, useGameAudio } from "./lib/game-project";
import { RunPanel } from "./RunPanel";
import { JavaRunPanel } from "./JavaRunPanel";
import { PythonRunPanel } from "./PythonRunPanel";
import { GameEditor } from "./GameEditor";
import { KIND_LABEL, ProjectPicker } from "./ProjectPicker";
import { CoEditBox, CoEditGuest, type CoEditHandle } from "./CoEdit";
import { CoursePanel, PanelSection } from "./CoursePanel";
import { SoloWorkspace } from "./SoloWorkspace";
import { GAME_KIND } from "./lib/types";
import { exportProject } from "./lib/projectExport";
import type { ClassRecord, PendingJoin, ProjectKind } from "./lib/types";

type Mode = "home" | "instructor" | "student" | "projects";
type WireMessage =
  | { type: "join"; name: string; deviceId: string; deviceLabel: string; fingerprint: string }
  | { type: "approved"; studentId: string; projectId: string; title: string; className: string }
  | { type: "wait"; message: string }
  // Sent by the student immediately BEFORE the full state, on approval and on
  // every project switch. Without it the teacher applies a second project's
  // state onto the first project's Y.Doc and both files interleave.
  | { type: "project"; projectId: string; title: string; kind: ProjectKind; epoch: string }
  | { type: "ydoc"; projectId: string; u: string }        // base64 Yjs document update
  | { type: "awareness"; projectId: string; u: string }   // base64 awareness (cursors/presence) update
  | { type: "close"; message: string };

const deviceKey = "utg-classroom-device-v1";
const accountKey = "utg_account";
const COURSE_PANEL_KEY = "utg-teacher-course-panel";

type StoredAccount = { token: string; account: ApiAccount };

function savedAccount(): StoredAccount | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(accountKey) || "null") as StoredAccount | null;
    return parsed && parsed.token && parsed.account ? parsed : null;
  } catch { return null; }
}
function saveAccount(value: StoredAccount) { localStorage.setItem(accountKey, JSON.stringify(value)); }

function localDevice() {
  const saved = localStorage.getItem(deviceKey);
  if (saved) return JSON.parse(saved) as { id: string; fingerprint: string };
  const device = { id: crypto.randomUUID(), fingerprint: crypto.randomUUID().replaceAll("-", "").slice(0, 16) };
  localStorage.setItem(deviceKey, JSON.stringify(device));
  return device;
}

function App() {
  const rootParams = new URLSearchParams(window.location.search);
  const rootClassId = rootParams.get("classId") || "";
  const rootRole = rootParams.get("role");
  const rootGrant = rootParams.get("grant") || "";
  // The root gate sets this same-tab value after the API verifies the code.
  // It keeps a four-character code out of the classroom URL and avoids a
  // stale persisted code selecting the wrong classroom.
  const rootCode = sessionStorage.getItem("utg_class_code") || localStorage.getItem("utg_class_code") || "";
  const rootClass = classroomForId(rootClassId);
  const rootStudentCode = rootClass && rootRole === "student" ? rootCode : "";
  const rootInstructorCode = rootClass && rootRole === "instructor" ? rootCode : "";
  const rootStudentGrant = rootClass && rootRole === "student" ? rootGrant : "";
  const rootInstructorGrant = rootClass && rootRole === "instructor" ? rootGrant : "";
  // A teacher arriving at ?instructor=1 means it. On a shared classroom PC the
  // last person to use it was usually a pupil, and their student session is
  // still in localStorage - without this, that stale session routed the teacher
  // straight back to the student join screen and they could not reach their own
  // room at all. Explicit instructor intent wins over a saved student session.
  const wantsInstructor = rootRole === "instructor" || rootParams.has("instructor");
  /* The hub's My Projects card. Any account, student or teacher, straight to
     its own projects: no class to pick first and no teacher to wait for. */
  const wantsProjects = rootParams.has("projects");
  const [mode, setMode] = useState<Mode>(() => {
    if (wantsProjects && savedAccount()) return "projects";
    if (rootStudentCode || rootStudentGrant) return "student";
    if (wantsInstructor) return "home";   // the instructor entry, never the pupil's stale session
    return savedAccount()?.account.role === "student" ? "student" : "home";
  });
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [activeClass, setActiveClass] = useState<ClassRecord | null>(null);
  const [message, setMessage] = useState("");
  /* savedAccount() is read from localStorage during render, so signing in from
     a screen that is ALREADY the one being asked for changes nothing React can
     see, and the screen sits there. This is the nudge that makes it look. */
  const [signedIn, setSignedIn] = useState(0);
  const toOwnProjects = () => { setSignedIn((n) => n + 1); setMode("projects"); };
  const classSaveTimers = useRef(new Map<string, number>());

  useEffect(() => { getClasses().then(setClasses).catch(() => setMessage("Your browser could not open local class storage.")); }, []);
  useEffect(() => { persistentStorage(); }, []);

  function persistClass(record: ClassRecord) {
    saveClass(record).then(() => getClasses()).then(setClasses)
      .catch(() => setMessage("Your latest classroom changes could not be saved in this browser."));
    const account = savedAccount();
    const classId = record.classId || record.courseId.toLowerCase();
    if (!account || !(account.account.role === "admin" || (account.account.role === "instructor" && account.account.classId === classId))) return;
    const prior = classSaveTimers.current.get(classId);
    if (prior) window.clearTimeout(prior);
    classSaveTimers.current.set(classId, window.setTimeout(() => {
      classSaveTimers.current.delete(classId);
      apiSaveClassroom(account.token, classId, record).catch(() => setMessage("Your classroom changes could not be saved to the shared classroom."));
    }, 700));
  }

  async function useClass(record: ClassRecord, account: StoredAccount) {
    const classId = record.classId || record.courseId.toLowerCase();
    const course = classroomForId(classId);
    if (!course || !(account.account.role === "admin" || (account.account.role === "instructor" && account.account.classId === classId))) {
      setMessage("This account cannot open that classroom.");
      setMode("home");
      return;
    }
    const shared = await apiGetClassroom(account.token, classId);
    const opened = shared && shared.record && typeof shared.record === "object" ? shared.record as ClassRecord : { ...record, classId };
    await saveClass(opened);
    setActiveClass(opened);
    setClasses(await getClasses());
    setMode("instructor");
  }

  if (window.location.pathname.replace(/\/+$/, "").endsWith("/admin")) return <AdminApp />;
  if (window.location.pathname.replace(/\/+$/, "").endsWith("/pcc")) return <ChallengesApp />;
  // The classroom has no standalone landing page. Arriving without a role, an
  // instructor entry, or an account sends you back to the modules hub.
  if (!rootRole && !wantsInstructor && !savedAccount()) {
    window.location.replace("../");
    return null;
  }
  /* A teacher's own code, reached without opening a class. The workspace is
     the one the classroom header already offered; what was missing was a door
     to it for a teacher who has not started a lesson and does not want to. */
  if (mode === "projects") {
    const account = savedAccount();
    if (!account) {
      return <Home classes={classes} message="Sign in first to open your own projects." onOpen={useClass} onImport={useClass}
                   onOwnProjects={toOwnProjects}
                   initialInstructorCode={rootInstructorCode} initialInstructorGrant={rootInstructorGrant} />;
    }
    /* Keyed on the sign-in: a different account must not inherit the last
       one's open project, unsaved edits and share code. Arriving from the
       hub, leaving goes back to the hub - for a student there is no teacher
       start screen to go back to. */
    const fallbackName = account.account.role === "student" ? "Student" : "Teacher";
    return <SoloWorkspace key={signedIn} token={account.token} who={account.account.name || fallbackName}
                          exitLabel={wantsProjects ? "Back to resources" : "Back to the start"}
                          onExit={wantsProjects ? () => { window.location.href = "../"; } : () => setMode("home")}>
      {(props) => <CollabWorkspace {...props} token={account.token} />}
    </SoloWorkspace>;
  }
  if (mode === "instructor" && activeClass) {
    const account = savedAccount();
    if (!account) return <Home classes={classes} message="Sign in with an instructor code first." onOpen={useClass} onImport={useClass} onOwnProjects={toOwnProjects} initialInstructorCode={rootInstructorCode} initialInstructorGrant={rootInstructorGrant} />;
    return <InstructorRoom record={activeClass} token={account.token} onChange={persistClass} onExit={() => setMode("home")} />;
  }
  if (mode === "student") return <StudentJoin initialCode={rootStudentCode} initialGrant={rootStudentGrant} onExit={() => window.location.replace("../")} />;

  return <Home
    classes={classes}
    message={message}
    onOpen={useClass}
    onImport={useClass}
    onOwnProjects={toOwnProjects}
    initialInstructorCode={rootInstructorCode}
    initialInstructorGrant={rootInstructorGrant}
  />;
}

// A saved list of the classrooms this account has connected to, so teachers and
// students re-enter without retyping a code. Each row can be forgotten (removes
// the account's record; it never changes the class code itself).
function SavedClassrooms({ token, role, actionLabel, onPick, onCount }: {
  token: string; role: "student" | "instructor"; actionLabel: string; onPick: (link: ApiClassroomLink) => void;
  onCount?: (count: number) => void;
}) {
  const [links, setLinks] = useState<ApiClassroomLink[] | null>(null);
  useEffect(() => {
    let live = true;
    apiMyClassrooms(token).then((all) => { if (live) setLinks(all.filter((l) => l.role === role)); }).catch(() => { if (live) setLinks([]); });
    return () => { live = false; };
  }, [token, role]);
  useEffect(() => { if (links) onCount?.(links.length); }, [links]);
  async function forget(link: ApiClassroomLink) {
    setLinks((cur) => (cur || []).filter((l) => !(l.classId === link.classId && l.role === link.role)));
    try { await apiForgetClassroom(token, link.classId, link.role); } catch { /* removed locally; reappears on reload if the server call failed */ }
  }
  if (!links || !links.length) return null;
  return <div className="saved-classrooms">
    <h3>Your classrooms</h3>
    <ul className="saved-list">
      {links.map((l) => <li key={l.classId + l.role} className="saved-item">
        <button className="saved-open" onClick={() => onPick(l)}><span className="saved-name">{l.label}</span><span className="saved-go">{actionLabel} →</span></button>
        <button className="saved-forget" title="Forget this classroom. The class code itself does not change." aria-label={`Forget ${l.label}`} onClick={() => forget(l)}>×</button>
      </li>)}
    </ul>
  </div>;
}

function Home({ classes, message, onOpen, onImport, onOwnProjects, initialInstructorCode, initialInstructorGrant }: {
  classes: ClassRecord[]; message: string;
  onOpen: (record: ClassRecord, account: StoredAccount) => void; onImport: (record: ClassRecord, account: StoredAccount) => void;
  onOwnProjects: () => void;
  initialInstructorCode: string; initialInstructorGrant: string;
}) {
  const [code, setCode] = useState(initialInstructorCode);
  const [ownCode, setOwnCode] = useState(initialInstructorCode);
  /* Two kinds of instructor account exist. One is made from a class code and
     has no password at all; one is made in /admin and signs in like a student
     does. Both are teachers, and both deserve their own projects, so the card
     takes either. */
  const [useAccount, setUseAccount] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState(message);
  const account = savedAccount();
  const signedInTeacher = account && account.account.role !== "student";

  function openSaved(link: ApiClassroomLink) {
    const course = classroomForId(link.classId);
    if (!account || !course) { setNotice("This classroom is no longer configured."); return; }
    const local = classes.find((item) => (item.classId || item.courseId.toLowerCase()) === course.id);
    onOpen(local || makeClass(course.className, course.courseId, course.id), account);
  }

  async function openInstructor() {
    try {
      const session = await apiLoginInstructor(code, initialInstructorGrant);
      saveAccount(session);
      const course = classroomForId(session.account.classId);
      if (!course) throw new Error("This instructor code is not linked to a configured curriculum classroom.");
      const local = classes.find((item) => (item.classId || item.courseId.toLowerCase()) === course.id);
      await onOpen(local || makeClass(course.className, course.courseId, course.id), session);
    } catch (error) { setNotice((error as Error).message || "Could not open the classroom."); }
  }
  async function ownWithCode() {
    try {
      const session = await apiLoginInstructor(ownCode, initialInstructorGrant);
      saveAccount(session);
      onOwnProjects();
    } catch (error) { setNotice((error as Error).message || "Could not sign in with that instructor code."); }
  }
  async function ownWithAccount() {
    if (!username.trim() || !password) { setNotice("Enter your username and password."); return; }
    try {
      const session = await apiLoginAccount(username.trim().toLowerCase(), password);
      // A pupil signing in here would land in a teacher-shaped screen with a
      // way out that says "back to the start". They have their own door.
      if (session.account.role === "student") throw new Error("That is a student account. Students open their projects from the student screen.");
      saveAccount(session);
      onOwnProjects();
    } catch (error) { setNotice((error as Error).message || "Could not sign in. Check the username and password."); }
  }
  function importPack(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as ClassRecord;
        const account = savedAccount();
        const classId = parsed.classId || parsed.courseId.toLowerCase();
        if (!account || parsed.schemaVersion !== 1 || !parsed.projects || !classroomForId(classId)) throw new Error();
        onImport({ ...parsed, id: crypto.randomUUID(), classId }, account);
      } catch { setNotice("That file is not a compatible UTG .classpack. Your current classes were not changed."); }
    };
    reader.readAsText(file);
  }

  return <main className="welcome">
    <header className="brand"><a href="../"><img className="logo-img" src="https://s3.us-west-1.amazonaws.com/utg.pictures.videos/UTGWeb/utglogoh.svg" alt="UTG Academy" /></a><span>Classroom</span></header>
    <section className="teacher-entry">
      <p className="eyebrow">Instructor workspace</p>
      <h2>Open a curriculum classroom</h2>
      {account && <SavedClassrooms token={account.token} role="instructor" actionLabel="Open" onPick={openSaved} />}
      <div className="teacher-options">
        <div><h3>Curriculum classroom</h3>{initialInstructorGrant ? <p className="small">Instructor access was verified at the class gate.</p> : <label>Instructor code<input value={code} maxLength={32} placeholder="Your four-character instructor code" onChange={(e) => setCode(e.target.value.toUpperCase())} /></label>}<button className="primary" onClick={openInstructor}>Open classroom</button><p className="small">Instructor codes are created by a Classroom admin and are not the live room address.</p></div>
        <div><h3>My own projects</h3><p className="small">Code you write yourself - a demo, a starter file, a worked example - kept in your account rather than in any one class.</p>
          {signedInTeacher
            ? <><p className="small">Signed in as {account.account.name}.</p><button className="primary" onClick={onOwnProjects}>Open my projects</button></>
            : useAccount
              ? <><label>Username<input value={username} autoComplete="username" onChange={(e) => setUsername(e.target.value)} /></label>
                  <label>Password<input type="password" value={password} autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} /></label>
                  <button className="primary" onClick={ownWithAccount}>Open my projects</button>
                  <button className="text-button" onClick={() => setUseAccount(false)}>Use an instructor code instead</button></>
              : <><label>Instructor code<input value={ownCode} maxLength={32} placeholder="Your four-character instructor code" onChange={(e) => setOwnCode(e.target.value.toUpperCase())} /></label>
                  <button className="primary" onClick={ownWithCode}>Open my projects</button>
                  <button className="text-button" onClick={() => setUseAccount(true)}>I have a username and password</button></>}
        </div>
        <div><h3>Classroom backup</h3><p className="small">Import a .classpack only when recovering an existing class. Opening it saves the recovered record to the shared classroom.</p><label className="file-button">Choose .classpack<input type="file" accept=".classpack,.json" onChange={importPack} /></label><p className="small">Local backups: {classes.length ? classes.map((item) => item.courseId).join(", ") : "none yet"}</p></div>
      </div>
      {notice && <p className="notice warning">{notice}</p>}
    </section>
  </main>;
}

function InstructorRoom({ record, token, onChange, onExit }: { record: ClassRecord; token: string; onChange: (record: ClassRecord) => void; onExit: () => void }) {
  const [room, setRoom] = useState(record);
  const [isOpen, setIsOpen] = useState(false);
  const [pending, setPending] = useState<PendingJoin[]>([]);
  const [selectedId, setSelectedId] = useState(record.students[0]?.id || "");
  /* What just happened, shown for a few seconds and then gone. It used to be a
     footer that always said something, which made it one more place on the
     screen repeating "the class is closed" next to the three that already did. */
  const [status, setStatus] = useState("");
  const [newStudent, setNewStudent] = useState("");
  const [addingStudent, setAddingStudent] = useState(false);
  /* The course panel is worth its width while teaching from the slides and
     in the way while helping one student with their code, so the teacher
     decides, and the decision outlasts a reload. */
  const [coursePanel, setCoursePanel] = useState(() => {
    try { const saved = localStorage.getItem(COURSE_PANEL_KEY); if (saved) return saved === "open"; } catch { /* storage blocked */ }
    return window.innerWidth > 1050;
  });
  const peerRef = useRef<Peer | null>(null);
  const connections = useRef(new Map<string, DataConnection>());
  const roomRef = useRef(room);
  // projectId -> live shared doc. `epoch` identifies WHICH of the student's
  // projects the doc currently holds; see the "project" message in receive().
  const docs = useRef(new Map<string, { doc: Y.Doc; awareness: Awareness; epoch: string }>());
  const connMeta = useRef(new Map<string, string>()); // connection.peer -> projectId (routing + authorization)
  const deriveTimers = useRef(new Map<string, number>());
  const [docsTick, setDocsTick] = useState(0); // bump to re-render when a doc is (de)registered
  // The teacher's own projects, for preparing a lesson before teaching it.
  const [ownProjects, setOwnProjects] = useState(false);
  // The async class-work browser: every student's SAVED projects, viewable and
  // editable any time (the live grid above needs the student connected now).
  const [classWork, setClassWork] = useState(false);
  // The last week + slide the teacher was on in the deck, so "Identify problem"
  // compares a student against only what the class has reached.
  const [currentSlide, setCurrentSlide] = useState<{ week: number; index: number } | null>(null);

  useEffect(() => { setRoom(record); }, [record]);
  /* Nobody is connected to a room that has only just opened, whatever the saved
     record says. A teacher who reloaded mid-lesson saw every dot still green
     beside "Not connected - their last saved work". */
  useEffect(() => {
    updateRoom((current) => ({ ...current, students: current.students.map((student) => student.status === "offline" ? student : { ...student, status: "offline" }) }));
  }, []);
  useEffect(() => { onChange(room); roomRef.current = room; }, [room]);
  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(""), 8000);
    return () => window.clearTimeout(timer);
  }, [status]);
  function toggleCoursePanel() {
    setCoursePanel((was) => {
      try { localStorage.setItem(COURSE_PANEL_KEY, was ? "closed" : "open"); } catch { /* storage blocked */ }
      return !was;
    });
  }
  useEffect(() => () => { peerRef.current?.destroy(); docs.current.forEach((e) => { e.awareness.destroy(); e.doc.destroy(); }); }, []);

  const selected = room.students.find((student) => student.id === selectedId);
  const selectedProject = selected ? room.projects[selected.projectId] : undefined;
  // The student owns their doc; the teacher's live doc for a student exists only
  // while that student is connected (created on approve, filled by their state).
  const selectedEntry = selectedProject ? docs.current.get(selectedProject.id) : undefined;
  void docsTick;
  const onlineCount = room.students.filter((student) => student.status === "connected" || student.status === "syncing").length;
  const classId = room.classId || room.courseId.toLowerCase();
  const courseInfo = classroomForId(classId);

  function updateRoom(change: (current: ClassRecord) => ClassRecord) { setRoom((current) => change(current)); }
  function addStudent() {
    if (!newStudent.trim()) return;
    const made = makeStudent(newStudent.trim());
    updateRoom((current) => ({ ...current, students: [...current.students, made.student], projects: { ...current.projects, [made.project.id]: made.project } }));
    setSelectedId(made.student.id); setNewStudent(""); setAddingStudent(false);
  }
  async function openRoom() {
    if (peerRef.current) return;
    try {
      setStatus("Opening your classroom connection...");
      const liveRoom = await apiOpenLiveRoom(token, classId);
      const peer = new Peer(liveRoom.peerId, await peerOptions(token));
      peerRef.current = peer;
      peer.on("open", () => { setIsOpen(true); setStatus("Class is open. Students may now use their private student code."); });
      peer.on("error", () => { setStatus("The live classroom could not start. Try opening it again."); peer.destroy(); peerRef.current = null; });
      peer.on("connection", (connection) => {
        connections.current.set(connection.peer, connection);
        connection.on("data", (data) => receive(connection, data as WireMessage));
        connection.on("close", () => markDisconnected(connection.peer));
      });
    } catch (error) { setStatus((error as Error).message || "The live classroom could not start."); }
  }
  function markDisconnected(peerId: string) {
    connections.current.delete(peerId);
    connMeta.current.delete(peerId);
    updateRoom((current) => ({ ...current, students: current.students.map((student) => student.deviceIds.includes(peerId) ? { ...student, status: "offline" } : student) }));
  }
  // A live shared doc per project, seeded ONCE from the stored files. Students
  // receive it as an encoded state (they never re-seed), so text can't duplicate.
  function getDoc(projectId: string, epoch = "") {
    let entry = docs.current.get(projectId);
    if (!entry) {
      const doc = new Y.Doc(); // empty — the student (owner) sends the initial state
      const awareness = new Awareness(doc);
      awareness.setLocalStateField("user", { name: "Teacher", color: "#12202b" });
      doc.on("update", (u: Uint8Array, origin: unknown) => {
        if (origin !== "remote") sendToOwner(projectId, { type: "ydoc", projectId, u: b64encode(u) });
        scheduleDerive(projectId);
      });
      awareness.on("update", ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }) => {
        sendToOwner(projectId, { type: "awareness", projectId, u: b64encode(encodeAwarenessUpdate(awareness, added.concat(updated, removed))) });
      });
      entry = { doc, awareness, epoch };
      docs.current.set(projectId, entry);
      setDocsTick((n) => n + 1);
    }
    return entry;
  }
  /* Yjs merges, it does not replace. Applying a second project's state onto the
     doc that already holds the first gives you both projects' text interleaved
     inside every file. So when the student says they have switched, throw the
     doc away and build an empty one for their next full state to land in. */
  function resetDoc(projectId: string, epoch: string) {
    const prior = docs.current.get(projectId);
    if (prior && prior.epoch === epoch) return prior;
    if (prior) { prior.awareness.destroy(); prior.doc.destroy(); docs.current.delete(projectId); }
    return getDoc(projectId, epoch);
  }
  function sendToOwner(projectId: string, msg: WireMessage) {
    const owner = roomRef.current.students.find((s) => s.projectId === projectId);
    if (!owner) return;
    for (const id of owner.deviceIds) { const conn = connections.current.get(id); if (conn && conn.open) conn.send(msg); }
  }
  function scheduleDerive(projectId: string) {
    if (deriveTimers.current.has(projectId)) return;
    deriveTimers.current.set(projectId, window.setTimeout(() => {
      deriveTimers.current.delete(projectId);
      const entry = docs.current.get(projectId);
      if (!entry) return;
      const files = docToFiles(entry.doc);
      updateRoom((current) => current.projects[projectId]
        ? { ...current, projects: { ...current.projects, [projectId]: { ...current.projects[projectId], files, updatedAt: new Date().toISOString() } } }
        : current);
    }, 500));
  }
  function receive(connection: DataConnection, data: WireMessage) {
    if (data.type === "join") {
      const currentRoom = roomRef.current;
      const recognized = currentRoom.devices.find((device) => device.id === data.deviceId && !device.revoked);
      if (recognized) approve({ connectionId: connection.peer, studentName: data.name, deviceId: data.deviceId, deviceLabel: data.deviceLabel, fingerprint: data.fingerprint }, recognized.studentId, connection);
      else if (currentRoom.admissionsOpen) { setPending((items) => [...items.filter((item) => item.connectionId !== connection.peer), { connectionId: connection.peer, studentName: data.name, deviceId: data.deviceId, deviceLabel: data.deviceLabel, fingerprint: data.fingerprint }]); connection.send({ type: "wait", message: "Your teacher needs to approve this device." } satisfies WireMessage); }
      else connection.send({ type: "wait", message: "Admissions are closed. Ask your teacher to open admissions." } satisfies WireMessage);
    }
    if (data.type === "project") {
      const pid = connMeta.current.get(connection.peer);
      if (!pid || pid !== data.projectId) return; // same authorization rule as ydoc
      resetDoc(pid, data.epoch);
      setDocsTick((n) => n + 1);
      // Adopt the student's real title and kind; the teacher's slot was a placeholder.
      updateRoom((current) => current.projects[pid]
        ? { ...current, projects: { ...current.projects, [pid]: { ...current.projects[pid], title: data.title, kind: data.kind, files: {}, updatedAt: new Date().toISOString() } } }
        : current);
    }
    if (data.type === "ydoc" || data.type === "awareness") {
      const pid = connMeta.current.get(connection.peer);
      if (!pid || pid !== data.projectId) return; // a student may only edit their own project
      const entry = docs.current.get(pid);
      if (!entry) return;
      if (data.type === "ydoc") { Y.applyUpdate(entry.doc, b64decode(data.u), "remote"); scheduleDerive(pid); }
      else applyAwarenessUpdate(entry.awareness, b64decode(data.u), "remote");
      updateRoom((current) => ({ ...current, students: current.students.map((s) => s.projectId === pid ? { ...s, status: "connected", lastSeen: new Date().toISOString() } : s) }));
    }
  }
  function approve(join: PendingJoin, existingStudentId?: string, connection?: DataConnection) {
    let target = connection || connections.current.get(join.connectionId);
    let nextRoom = roomRef.current;
    let student = existingStudentId ? nextRoom.students.find((item) => item.id === existingStudentId) : nextRoom.students.find((item) => item.name.toLowerCase() === join.studentName.toLowerCase());
    if (!student) {
      const made = makeStudent(join.studentName);
      student = made.student;
      nextRoom = { ...nextRoom, students: [...nextRoom.students, student], projects: { ...nextRoom.projects, [made.project.id]: made.project } };
    }
    const device = { id: join.deviceId, studentId: student.id, label: join.deviceLabel, fingerprint: join.fingerprint, approvedAt: new Date().toISOString() };
    const hasDevice = nextRoom.devices.some((item) => item.id === device.id);
    nextRoom = { ...nextRoom, devices: hasDevice ? nextRoom.devices : [...nextRoom.devices, device], students: nextRoom.students.map((item) => item.id === student!.id ? { ...item, status: "connected", deviceIds: Array.from(new Set([...item.deviceIds, join.connectionId])) } : item) };
    setRoom(nextRoom); roomRef.current = nextRoom; setSelectedId(student.id); setPending((items) => items.filter((item) => item.connectionId !== join.connectionId));
    const initial = nextRoom.projects[student.projectId];
    getDoc(student.projectId); // empty doc; the student sends their state next
    connMeta.current.set(join.connectionId, student.projectId);
    target?.send({ type: "approved", studentId: student.id, projectId: student.projectId, title: initial.title, className: nextRoom.name } satisfies WireMessage);
  }
  function checkpoint() {
    if (!selectedProject) return;
    const label = window.prompt("Checkpoint name", "Before next activity");
    if (!label) return;
    updateRoom((current) => ({ ...current, checkpoints: [...current.checkpoints, { id: crypto.randomUUID(), projectId: selectedProject.id, label, createdAt: new Date().toISOString(), files: selectedProject.files }] }));
    setStatus(`Checkpoint "${label}" saved for ${selected?.name}.`);
  }
  function exportClass() {
    downloadFile(`${room.code.toLowerCase()}-${room.courseId.toLowerCase()}.classpack`, JSON.stringify(room, null, 2));
    setStatus("Classpack exported. It includes student projects and private class records; transfer it securely.");
  }
  async function closeRoom() {
    connections.current.forEach((connection) => connection.send({ type: "close", message: "Class has ended. Your project is saved on this device." } satisfies WireMessage));
    peerRef.current?.destroy(); peerRef.current = null; connections.current.clear(); setIsOpen(false); setStatus("Class closed. Export a classpack before handing the class to another instructor.");
    updateRoom((current) => ({ ...current, students: current.students.map((student) => ({ ...student, status: "offline" })) }));
    try { await apiCloseLiveRoom(token, classId); } catch { /* the live room expires automatically */ }
  }

  if (ownProjects) {
    return <SoloWorkspace token={token} who={courseInfo ? courseInfo.courseId : "Teacher"}
                          onExit={() => setOwnProjects(false)}>
      {(props) => <CollabWorkspace {...props} token={token} />}
    </SoloWorkspace>;
  }

  if (classWork) {
    return <TeacherStudentWork token={token} classId={classId} currentSlide={currentSlide}
                               onExit={() => setClassWork(false)} />;
  }

  const checkpointCount = selectedProject ? room.checkpoints.filter((item) => item.projectId === selectedProject.id).length : 0;
  const hereLabel = room.students.length ? `${onlineCount} of ${room.students.length} here` : "nobody here yet";

  /* One bar says everything about the class as a whole: which class, whether
     it is live, the one thing to do next, and a menu for the rest. It replaced
     a header, a banner and a footer that between them said "closed" three
     times and carried eight buttons a teacher reaches for once a term. */
  return <main className="room-shell">
    <header className="room-header teacher-bar">
      <div className="teacher-bar-title">
        <a href="../"><img className="logo-img" src="https://s3.us-west-1.amazonaws.com/utg.pictures.videos/UTGWeb/utglogoh.svg" alt="UTG Academy" /></a>
        <span className="slash">/</span><strong title={room.name}>{room.name}</strong>
      </div>
      <nav className="teacher-bar-views">
        <button className="text-button" onClick={() => setClassWork(true)}>Saved work</button>
        <button className="text-button" onClick={() => setOwnProjects(true)}>My projects</button>
      </nav>
      <div className="teacher-bar-actions">
        <span className={isOpen ? "live-pill on" : "live-pill"}>
          <i className={isOpen ? "online" : "offline"}></i>
          {isOpen ? `Live · ${hereLabel}` : "Class not open"}
          {isOpen && !room.admissionsOpen && <em> · admissions closed</em>}
        </span>
        {isOpen
          ? <button className="quiet-danger" onClick={closeRoom}>End class</button>
          : <button className="primary bar-primary" onClick={openRoom}>Open class</button>}
        <GearMenu label="Class menu" dots items={[
          { label: room.admissionsOpen ? "Close admissions" : "Open admissions",
            onClick: () => updateRoom((current) => ({ ...current, admissionsOpen: !current.admissionsOpen })) },
          { label: coursePanel ? "Hide the course panel" : "Show the course panel", onClick: toggleCoursePanel },
          { label: "Export classpack", onClick: exportClass },
          { label: "Download roster", onClick: () => downloadFile(`${room.code}-roster.csv`, "Student,Status\n" + room.students.map((student) => `${student.name},${student.status}`).join("\n"), "text/csv") },
          { label: "Leave the classroom", onClick: onExit },
        ]} />
      </div>
    </header>
    {pending.length > 0 && <section className="pending-strip">
      <strong>Waiting to join</strong>
      {pending.map((join) => <div key={join.connectionId}>
        <span>{join.studentName}<small>{join.deviceLabel}</small></span>
        <button className="primary compact" title="Lets them in, and remembers this device so it is let in by itself next time" onClick={() => approve(join)}>Let in</button>
        <button className="text-button" onClick={() => setPending((items) => items.filter((item) => item.connectionId !== join.connectionId))}>Reject</button>
      </div>)}
    </section>}
    <div className={coursePanel ? "class-layout" : "class-layout no-course"}>
      <aside className="roster">
        <div className="panel-title"><h2>Students</h2>{room.students.length > 0 && <span className="count">{onlineCount}/{room.students.length}</span>}</div>
        <div className="student-list">
          {room.students.length
            ? room.students.map((student) => <button className={student.id === selectedId ? "student active" : "student"} key={student.id}
                                                     title={student.status === "offline" ? "Not connected" : "Connected"}
                                                     onClick={() => setSelectedId(student.id)}>
                <i className={student.status}></i><span>{student.name}</span>
              </button>)
            : <p className="empty">No one yet.</p>}
        </div>
        {addingStudent
          ? <div className="add-student">
              <input autoFocus value={newStudent} placeholder="Their name" onChange={(event) => setNewStudent(event.target.value)}
                     onKeyDown={(event) => { if (event.key === "Enter") addStudent(); if (event.key === "Escape") { setAddingStudent(false); setNewStudent(""); } }} />
              <button onClick={addStudent} aria-label="Add student">+</button>
            </div>
          : <button className="text-button add-student-toggle" onClick={() => setAddingStudent(true)}>+ Add a student</button>}
      </aside>
      <section className="workspace">
        {selected && selectedProject ? <>
          <div className="workspace-top">
            <div className="student-heading">
              <h2>{selected.name}</h2>
              <span className="muted">
                {selectedEntry ? "Live - you are editing together" : "Not connected - their last saved work"}
                {checkpointCount > 0 && ` · ${checkpointCount} checkpoint${checkpointCount === 1 ? "" : "s"}`}
              </span>
            </div>
            <div className="workspace-actions">
              <button className="secondary compact" onClick={checkpoint}>Save checkpoint</button>
              <GearMenu label="Student menu" dots items={[
                { label: "Download their backup", onClick: () => downloadFile(`${selected.name.replaceAll(" ", "-").toLowerCase()}-backup.json`, JSON.stringify(selectedProject, null, 2)) },
              ]} />
            </div>
          </div>
          {selectedEntry && fileNames(selectedEntry.doc).length > 0
            ? <CollabWorkspace key={selectedEntry.epoch} doc={selectedEntry.doc} awareness={selectedEntry.awareness} files={selectedProject.files} kind={selectedProject.kind ?? "web"} title={`${selected.name} ${selectedProject.title}`} />
            : <div className="offline-view">
                {selectedEntry && <p className="empty">Connected - loading their code…</p>}
                <StaticPreview files={selectedProject.files} kind={selectedProject.kind ?? "web"} />
              </div>}
        </> : <div className="empty-workspace">
          <h2>Choose a student</h2>
          <p>{room.students.length ? "Pick a name on the left to see their code." : isOpen ? "Students appear on the left as they join." : "Open the class when you are ready, and students appear on the left as they join."}</p>
        </div>}
      </section>
      {coursePanel
        ? <aside className="details">
            <div className="details-head">
              <h2>Course</h2>
              <button className="icon-button" title="Hide the course panel" aria-label="Hide the course panel" onClick={toggleCoursePanel}>&rsaquo;</button>
            </div>
            <CoursePanel token={token} classId={classId} onSlide={(week, index) => setCurrentSlide({ week, index })} />
            <PanelSection title="Private notes" initiallyOpen={!!room.notes}>
              <textarea className="notes" value={room.notes} placeholder="Only you see these. They never appear in a student project."
                        onChange={(event) => updateRoom((current) => ({ ...current, notes: event.target.value }))} />
            </PanelSection>
          </aside>
        : <button className="panel-rail" title="Show the course panel" onClick={toggleCoursePanel}><span>Course</span></button>}
    </div>
    {status && <div className="room-toast" role="status">
      <span>{status}</span>
      <button className="icon-button" aria-label="Dismiss" onClick={() => setStatus("")}>&times;</button>
    </div>}
  </main>;
}

/* The async class-work browser: every student's SAVED projects, viewable and
   editable any time (the live grid needs the student connected right now; this
   does not). Roster -> a student -> their saved projects -> the same editor,
   loading and saving through the teacher-scoped worker routes. "Identify
   problem" asks the classroom AI to compare the student's code against the
   curriculum's expected code up to the teacher's current slide. */
function serializeFiles(files: Record<string, string>): string {
  return Object.keys(files).sort().map((name) => `--- ${name} ---\n${files[name]}`).join("\n\n");
}
const IDENTIFY_SYSTEM =
  "You are a patient coding teacher for students aged 12-17 building a web-based AI chat app in HTML, CSS and JavaScript. " +
  "You are given the EXPECTED code (what a student should have by this point in the lesson) and the STUDENT's current code. " +
  "Point out concrete problems in the student's code SO FAR: missing lines, typos, wrong names, code in the wrong file or wrong place, or a skipped step. " +
  "Be specific and brief, grouped by file, in plain language a beginner understands. Name the fix; do not rewrite whole files. " +
  "Only judge what the expected code covers - never fault the student for work that comes later than this point. If they are on track, say so warmly.";

function TeacherStudentWork({ token, classId, currentSlide, onExit }: {
  token: string; classId: string; currentSlide: { week: number; index: number } | null; onExit: () => void;
}) {
  const [students, setStudents] = useState<ApiClassStudent[] | null>(null);
  const [student, setStudent] = useState<ApiClassStudent | null>(null);
  const [projects, setProjects] = useState<ApiProjectSummary[] | null>(null);
  const [status, setStatus] = useState("");
  const [current, setCurrent] = useState<ApiProject | null>(null);
  const [files, setFiles] = useState<Record<string, string>>({});
  const [saveLabel, setSaveLabel] = useState("");
  const [week, setWeek] = useState<number>(currentSlide?.week || 1);
  const [problem, setProblem] = useState<{ loading: boolean; text: string; error: string } | null>(null);
  const docRef = useRef<Y.Doc | null>(null);
  const awarenessRef = useRef<Awareness | null>(null);
  const deriveTimer = useRef<number | null>(null);

  useEffect(() => {
    apiClassStudents(token, classId)
      .then((rows) => { setStudents(rows); if (!rows.length) setStatus("No students have joined this class yet."); })
      .catch(() => setStatus("The class roster could not be loaded."));
  }, [token, classId]);
  useEffect(() => () => { awarenessRef.current?.destroy(); docRef.current?.destroy(); }, []);

  async function pickStudent(s: ApiClassStudent) {
    setStudent(s); setProjects(null); setCurrent(null); setProblem(null); setStatus("");
    try {
      const rows = await apiStudentProjects(token, classId, s.id);
      setProjects(rows);
      if (!rows.length) setStatus(`${s.name} has not saved any projects yet.`);
    } catch { setStatus("That student's projects could not be loaded."); }
  }

  async function openProject(summary: ApiProjectSummary) {
    if (!student) return;
    setStatus("Opening…"); setProblem(null);
    try {
      const proj = await apiStudentProject(token, classId, student.id, summary.id);
      if (!proj) { setStatus("That project is no longer there."); return; }
      awarenessRef.current?.destroy(); docRef.current?.destroy();
      const doc = new Y.Doc();
      seedDoc(doc, proj.files);
      const awareness = new Awareness(doc);
      awareness.setLocalStateField("user", { name: "Teacher", color: userColor("Teacher") });
      doc.on("update", () => deriveLater(deriveTimer, () => docRef.current, setFiles));
      docRef.current = doc; awarenessRef.current = awareness;
      setCurrent(proj); setFiles(proj.files); setStatus("");
      setSaveLabel(`Editing ${student.name}'s project.`);
    } catch { setStatus("That project could not be opened."); }
  }

  async function save() {
    if (!student || !current || !docRef.current) return;
    setSaveLabel("Saving…");
    try {
      await apiSaveStudentProject(token, classId, student.id, current.id, { files: docToFiles(docRef.current) });
      setSaveLabel(`Saved to ${student.name}'s account.`);
    } catch { setSaveLabel("Could not save - try again."); }
  }

  async function identify() {
    if (!docRef.current) return;
    setProblem({ loading: true, text: "", error: "" });
    try {
      const key = await apiDemoKey(token);
      if (!key) throw new Error("No classroom AI key is set for teachers. An admin sets it in the admin tools.");
      const weeks = await apiSlideStates(classId);
      const useIndex = currentSlide && currentSlide.week === week ? currentSlide.index : Number.MAX_SAFE_INTEGER;
      const expected = expectedFilesAt(weeks, week, useIndex);
      if (!expected) throw new Error(`No expected-code reference for week ${week} in this course.`);
      const prompt =
        "EXPECTED code, up to the point the class has reached:\n\n" + serializeFiles(expected) +
        "\n\n====================\n\nSTUDENT code right now:\n\n" + serializeFiles(docToFiles(docRef.current)) +
        "\n\nWhat is wrong or missing in the student's code so far?";
      const text = await gatewayAsk(key, {
        model: "smart",
        messages: [{ role: "system", content: IDENTIFY_SYSTEM }, { role: "user", content: prompt }],
        temperature: 0.2, max_tokens: 700,
      });
      setProblem({ loading: false, text, error: "" });
    } catch (e) {
      setProblem({ loading: false, text: "", error: (e as Error).message || String(e) });
    }
  }

  const compareNote = currentSlide && currentSlide.week === week
    ? `up to your current slide (${currentSlide.index + 1})`
    : "the whole week";

  return <main className="room-shell">
    <header className="room-header">
      <div><a href="../"><img className="logo-img" src="https://s3.us-west-1.amazonaws.com/utg.pictures.videos/UTGWeb/utglogoh.svg" alt="UTG Academy" /></a><span className="slash">/</span><strong>Saved work</strong></div>
      <div className="connection">
        {current && <><span className="save-label">{saveLabel}</span>
          <button className="text-button" onClick={save}>Save to student</button>
          <button className="text-button" onClick={() => { setCurrent(null); setProblem(null); }}>Back to projects</button></>}
        <button className="text-button" onClick={onExit}>Back to the class</button>
      </div>
    </header>

    {!current && <div className="class-layout two-column">
      <aside className="roster">
        <div className="panel-title"><h2>Students {students ? <span>{students.length}</span> : null}</h2></div>
        <div className="student-list">
          {students === null ? <p className="empty">Loading…</p>
            : students.length ? students.map((s) =>
              <button className={student?.id === s.id ? "student active" : "student"} key={s.id} onClick={() => pickStudent(s)}>
                <span>{s.name}<small>{s.projects} project{s.projects === 1 ? "" : "s"} · {s.hasAccount ? "account" : "guest"}</small></span>
              </button>)
            : <p className="empty">No students have joined yet.</p>}
        </div>
      </aside>
      <section className="workspace">
        {!student ? <div className="empty-workspace"><h2>Pick a student</h2><p>Choose a student to see the projects they have saved to this class.</p></div>
          : <><div className="workspace-top"><div><p className="eyebrow">Saved projects</p><h2>{student.name}</h2></div></div>
            {projects === null ? <p className="empty">Loading…</p>
              : projects.length ? <div className="student-list">{projects.map((p) =>
                  <button className="student" key={p.id} onClick={() => openProject(p)}>
                    <span>{p.title}<small>{KIND_LABEL[p.kind] ?? "Web"} · saved {new Date(p.updatedAt).toLocaleString()}</small></span>
                  </button>)}</div>
              : <p className="empty">{status || "No saved projects yet."}</p>}
          </>}
      </section>
    </div>}

    {current && docRef.current && awarenessRef.current && <div className={problem ? "teacher-edit-layout with-panel" : "teacher-edit-layout"}>
      <section className="workspace">
        <div className="workspace-top">
          <div><p className="eyebrow">{student?.name}'s project</p><h2>{current.title}</h2></div>
          <div className="identify-controls">
            <label>Week&nbsp;
              <select value={week} onChange={(e) => setWeek(parseInt(e.target.value, 10))}>
                {Array.from({ length: 15 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>Week {n}</option>)}
              </select>
            </label>
            <button className="primary" onClick={identify} disabled={problem?.loading}>{problem?.loading ? "Checking…" : "Identify problem"}</button>
          </div>
        </div>
        <p className="muted small">Compares against the expected code {compareNote}.</p>
        <CollabWorkspace doc={docRef.current} awareness={awarenessRef.current} files={files} kind={current.kind} title={`${student?.name ?? ""} ${current.title}`} token={token} />
      </section>
      {problem && <aside className="identify-panel">
        <h2>Identify problem</h2>
        {problem.loading && <p className="empty">Asking the classroom AI…</p>}
        {problem.error && <p className="notice">{problem.error}</p>}
        {problem.text && <div className="identify-answer">{problem.text.split("\n").map((line, i) => <p key={i}>{line}</p>)}</div>}
      </aside>}
    </div>}
    <footer className="room-footer">{current ? saveLabel : status}</footer>
  </main>;
}

/* The teacher's view of an offline student's last save. This used to mount the
   iframe the instant a student was selected, so clicking down a roster of
   fifteen ran fifteen students' API-calling code from the teacher's browser. */
/* Publishing a project to a public link is no longer offered on this screen.
   Links made before it went are still live, and a child who cannot take their
   own page down again would be worse off than before it was removed - so the
   OFF switch stays, and only for a project that actually has a link. */
function PublicLink({ token, projectId, initialSlug }: { token: string; projectId: string; initialSlug: string | null }) {
  const [slug, setSlug] = useState<string | null>(initialSlug);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => { setSlug(initialSlug); setNote(""); }, [initialSlug, projectId]);
  const link = slug ? `${window.location.origin}/${slug}/` : "";

  async function unshare() {
    if (!window.confirm("Turn off the link? Anyone who has it will stop being able to open it.")) return;
    setBusy(true);
    try { await apiUnshareProject(token, projectId); setSlug(null); setNote("The link is switched off."); }
    catch (error) { setNote((error as Error).message || "Could not switch the link off."); }
    setBusy(false);
  }

  if (!slug && !note) return null;
  return <div className="share-box">
    {slug && <>
      <span className="share-label">This project has a public link.</span>
      <input readOnly value={link} onFocus={(event) => event.target.select()} />
      <button className="text-button" onClick={() => { navigator.clipboard?.writeText(link); setNote("Link copied."); }}>Copy</button>
      <button className="text-button danger" disabled={busy} onClick={unshare}>Turn it off</button>
    </>}
    {note && <span className="share-note">{note}</span>}
  </div>;
}

/* One gear instead of a row of words. Everything a student might do to the
   whole project - rather than to the code in front of them - lives behind it,
   which leaves the header saying only which project is open and whether it is
   saved. Closes on Escape and on a click anywhere else, because a menu a child
   cannot get rid of is a menu covering the thing they meant to press. */
/* The teacher's screens use the same menu with three dots on it: a gear says
   "settings", and what hides behind the teacher's is everyday class actions. */
function GearMenu({ items, label = "Project menu", dots = false }: {
  items: { label: string; onClick: () => void; danger?: boolean }[]; label?: string; dots?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    function onDown(event: MouseEvent) {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) { if (event.key === "Escape") setOpen(false); }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return <div className="gear-menu" ref={boxRef}>
    <button className="gear-button" aria-haspopup="menu" aria-expanded={open} aria-label={label}
            title={label} onClick={() => setOpen((was) => !was)}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
        {/* Eight teeth around a hole, drawn here rather than borrowed, so it
            renders the same on every machine in the room. */}
        {dots ? <path fill="currentColor" d="M3.5 12 a2.25 2.25 0 1 0 4.5 0 a2.25 2.25 0 1 0 -4.5 0 Z M9.75 12 a2.25 2.25 0 1 0 4.5 0 a2.25 2.25 0 1 0 -4.5 0 Z M16 12 a2.25 2.25 0 1 0 4.5 0 a2.25 2.25 0 1 0 -4.5 0 Z" /> : <path fill="currentColor" fillRule="evenodd" d="M18.58 9.61 L22.01 10.05 L22.01 13.95 L18.58 14.39 L18.34 14.96 L20.46 17.70 L17.70 20.46 L14.96 18.34 L14.39 18.58 L13.95 22.01 L10.05 22.01 L9.61 18.58 L9.04 18.34 L6.30 20.46 L3.54 17.70 L5.66 14.96 L5.42 14.39 L1.99 13.95 L1.99 10.05 L5.42 9.61 L5.66 9.04 L3.54 6.30 L6.30 3.54 L9.04 5.66 L9.61 5.42 L10.05 1.99 L13.95 1.99 L14.39 5.42 L14.96 5.66 L17.70 3.54 L20.46 6.30 L18.34 9.04 Z M8.50 12.00 a3.50 3.50 0 1 0 7.00 0 a3.50 3.50 0 1 0 -7.00 0 Z" />}
      </svg>
    </button>
    {open && <div className="gear-list" role="menu">
      {items.map((item) => <button key={item.label} role="menuitem" className={item.danger ? "danger" : undefined}
                                   onClick={() => { setOpen(false); item.onClick(); }}>{item.label}</button>)}
    </div>}
  </div>;
}

function StaticPreview({ files, kind }: { files: Record<string, string>; kind: ProjectKind }) {
  const [nonce, setNonce] = useState("");
  /* The student's links work here too: the teacher is looking at the site
     they built, not only its first page. There is no console to report in,
     so only the requests are listened for. */
  const pages = usePreviewPages();
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const message = isPreviewMessage(event, frameRef.current, nonce);
      if (message) pages.follow(message, files);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  });
  /* A game's sounds, fetched by this page: the frame is sandboxed, so it has
     no origin the server would answer. A teacher watching hears what the
     student hears. */
  const audio = useGameAudio(files);
  if (kind === "java") return <JavaRunPanel files={files} />;
  if (kind === "python") return <PythonRunPanel files={files} />;
  return nonce
    ? <>
        {pages.canGoBack && <button className="text-button" onClick={pages.back}>&larr; Back from {pages.page.split("#")[0]}</button>}
        <iframe key={pages.page} ref={frameRef} title="Last saved preview" sandbox={PREVIEW_SANDBOX} allow={PREVIEW_ALLOW}
                srcDoc={kind === GAME_KIND ? buildGamePreview(files, nonce, audio) : buildPreview(files, nonce, pages.page)} />
      </>
    : <button className="secondary" onClick={() => setNonce(crypto.randomUUID())}>▶ Run this student's last save</button>;
}

function StudentJoin({ onExit, initialCode, initialGrant }: { onExit: () => void; initialCode: string; initialGrant: string }) {
  const [step, setStep] = useState<"join" | "waiting" | "picker" | "room" | "coedit">("join");
  /* A shared project that somebody else's browser is currently saving. It is a
     separate step rather than another project because this screen must not
     autosave: there is one writer, and it is the other one - see CoEditGuest. */
  const [coeditRoom, setCoeditRoom] = useState<ApiCoeditRoom | null>(null);
  const [coeditOwned, setCoeditOwned] = useState(false);
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  // Two ways in: a name (a guest, keyed by class+name) or an account the
  // teacher made. An account is the better one - two students called Alex
  // would otherwise share a guest account and overwrite each other.
  const [useAccount, setUseAccount] = useState(false);
  // A student who already has a classroom saved needs only that button; the
  // code form is for joining a different class, so it waits to be asked for.
  const [savedCount, setSavedCount] = useState(0);
  const [joinOther, setJoinOther] = useState(false);
  const [status, setStatus] = useState("");
  const [className, setClassName] = useState("");
  const [savedToken, setSavedToken] = useState("");
  const connectionRef = useRef<DataConnection | null>(null);
  const peerRef = useRef<Peer | null>(null);
  const liveClassIdRef = useRef("");
  const liveTokenRef = useRef("");
  const liveNameRef = useRef("");
  const reconnectTimer = useRef<number | null>(null);
  /* How many times in a row the class was found closed. Every look is a Worker
     request, so a student who opened the editor long before the teacher opened
     the class backs off from every 15 seconds to every minute, and a hidden tab
     does not look at all until it is shown again. */
  const closedPolls = useRef(0);
  const pollWhenVisible = useRef(false);
  const device = useMemo(localDevice, []);
  useEffect(() => () => { if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current); peerRef.current?.destroy(); }, []);
  useEffect(() => {
    function onShown() {
      if (document.visibilityState !== "visible" || !pollWhenVisible.current) return;
      pollWhenVisible.current = false;
      if (reconnectTimer.current === null) void attemptConnect();
    }
    document.addEventListener("visibilitychange", onShown);
    return () => document.removeEventListener("visibilitychange", onShown);
  }, []);

  // --- the student's own project doc (source of truth), backed by D1 ---
  const docRef = useRef<Y.Doc | null>(null);
  const awarenessRef = useRef<Awareness | null>(null);
  // The teacher's slot id, used for wire routing and authorization. Deliberately
  // NOT the same value as the D1 project id below - connMeta authorizes against
  // this one, and collapsing the two breaks that check in a hard-to-see way.
  const projectIdRef = useRef<string>("");
  const localProjectIdRef = useRef<string>("");   // the D1 project actually open
  const apiTokenRef = useRef<string | null>(null);
  const titleRef = useRef<string>("My project");
  const kindRef = useRef<ProjectKind>("web");
  const epochRef = useRef<string>("");
  const [shareSlug, setShareSlug] = useState<string | null>(null);
  const coeditRef = useRef<CoEditHandle | null>(null);
  const [coediting, setCoediting] = useState(false);
  /* The room this browser was handed when it opened a shared project, and how
     many people it is shared with. Both are null/0 for a project nobody else
     has - which is most of them, and they stay as simple as they ever were. */
  const [hostRoom, setHostRoom] = useState<ApiCoeditRoom | null>(null);
  const [memberCount, setMemberCount] = useState(0);
  /* Whose project this is, when it is not this student's. Owning it is what
     decides the things a member must not be offered at all - publishing it to
     the web, and taking that link down again. */
  const [projectOwner, setProjectOwner] = useState<string | null>(null);
  // Read from a timer that was scheduled a render or two ago, so a ref.
  const ownerRef = useRef<string | null>(null);
  const sessionRef = useRef<{ token: string; name: string; className: string; classId: string } | null>(null);
  const [files, setFiles] = useState<Record<string, string>>({});
  const [kind, setKind] = useState<ProjectKind>("web");
  const [title, setTitle] = useState("My project");
  const [live, setLive] = useState(false);
  const [accountToken, setAccountToken] = useState<string | null>(null);
  /* Whether everything typed has reached the server. The game editor shows it
     on a SAVED button, the way the offline IDE does, and pressing that button
     stops waiting for the eight-second debounce. */
  const [saved, setSaved] = useState(true);
  const deriveTimer = useRef<number | null>(null);
  const saveTimer = useRef<number | null>(null);
  const lastSaved = useRef("");
  function sendConn(msg: WireMessage) { const c = connectionRef.current; if (c && c.open) c.send(msg); }
  function scheduleDerive() { deriveLater(deriveTimer, () => docRef.current, setFiles); }
  async function saveNow() {
    const token = apiTokenRef.current, doc = docRef.current, id = localProjectIdRef.current;
    if (!token || !doc || !id) return;
    const body = { title: titleRef.current, files: docToFiles(doc) };
    // A cursor move or a teacher's echo schedules a save too; when nothing in
    // the project changed there is nothing to send.
    const snapshot = id + "\n" + JSON.stringify(body);
    if (snapshot === lastSaved.current) { setSaved(true); return; }
    // "Your account" is where a project of this student's own is saved. A
    // shared one is saved to the project itself, which is not the same claim.
    try { await apiSaveProjectById(token, id, body); lastSaved.current = snapshot; setSaved(true); setStatus(ownerRef.current ? "Saved to the shared project." : "Saved to your account."); }
    catch { /* keep working; retry on next change */ }
  }
  function scheduleSave() {
    if (!apiTokenRef.current) return;
    setSaved(false);
    if (saveTimer.current !== null) return;
    saveTimer.current = window.setTimeout(() => { saveTimer.current = null; void saveNow(); }, 8000);
  }
  /* Anything that leaves the current project has to flush first. With one
     project per account the 8-second debounce only ever lost work if the tab
     closed; with a picker, "type then switch" is a normal move that would
     silently drop up to 8 seconds. */
  async function flushSave() {
    if (saveTimer.current !== null) { window.clearTimeout(saveTimer.current); saveTimer.current = null; await saveNow(); }
  }
  useEffect(() => () => { if (saveTimer.current) window.clearTimeout(saveTimer.current); awarenessRef.current?.destroy(); docRef.current?.destroy(); }, []);
  useEffect(() => {
    function onHidden() {
      if (document.visibilityState !== "hidden") return;
      const token = apiTokenRef.current, doc = docRef.current, id = localProjectIdRef.current;
      // keepalive rather than sendBeacon: a beacon cannot set Authorization.
      if (token && doc && id && saveTimer.current !== null) {
        window.clearTimeout(saveTimer.current); saveTimer.current = null;
        apiSaveProjectBeacon(token, id, docToFiles(doc));
      }
    }
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, []);

  async function joinWithAccount() {
    if (!username.trim() || !password) { setStatus("Enter your username and password."); return; }
    setStep("waiting"); setStatus("Signing in…");
    try {
      const session = await apiLoginAccount(username.trim().toLowerCase(), password);
      if (session.account.role !== "student") throw new Error("That is not a student account.");
      saveAccount(session);
      const course = classroomForId(session.account.classId);
      if (!course) throw new Error("That account is not linked to a configured classroom.");
      await openSession(session.token, session.account.name, course.className, session.account.classId);
    } catch (e) { setStep("join"); setStatus((e as Error).message || "Could not sign in. Check the username and password."); }
  }

  async function join() {
    if ((!code.trim() && !initialGrant) || !name.trim()) { setStatus(initialGrant ? "Add your name first." : "Add your name and student class code first."); return; }
    setStep("waiting"); setStatus("Signing in…");
    try {
      const session = await apiLoginGuest(code, name.trim(), initialGrant);
      saveAccount(session);
      const course = classroomForId(session.account.classId);
      if (!course) throw new Error("This student code is not linked to a configured curriculum classroom.");
      await openSession(session.token, session.account.name, course.className, session.account.classId);
    } catch (e) { setStep("join"); setStatus((e as Error).message || "Could not sign in. Try again."); }
  }

  // Sign-in lands on the project picker, not straight in the editor. Connecting
  // to the teacher happens here so the student shows as present while choosing.
  async function openSession(token: string, displayName: string, cls: string, classId: string) {
    sessionRef.current = { token, name: displayName || "Student", className: cls, classId };
    setAccountToken(token); setClassName(cls);
    setStep("picker"); setStatus("");
    if (classId) connectToTeacher(classId, token, displayName);
  }

  async function openProject(id: string, claim = false) {
    const session = sessionRef.current;
    if (!session) return;
    await flushSave();
    setStep("waiting"); setStatus("Opening your project…");
    let project;
    try { project = await apiGetProjectById(session.token, id); }
    catch { setStep("picker"); setStatus("That project could not be opened. Try again."); return; }
    if (!project) { setStep("picker"); setStatus("That project is not there any more."); return; }

    /* A shared project has to ask who is saving it before anything else. If
       somebody already is, this browser joins them and never touches the
       account; if nobody is, it takes that job and starts hosting the room the
       others connect to. Asking first is the whole reason two students cannot
       save over each other. */
    let room: ApiCoeditRoom | null = null;
    if (project.owner || project.members > 0) {
      let entered;
      try { entered = await apiEnterProject(session.token, project.id, { claim }); }
      catch { setStep("picker"); setStatus("That shared project could not be opened just now. Try again in a moment."); return; }
      if (entered.role === "guest") {
        setCoeditRoom(entered.room); setCoeditOwned(!project.owner); setStep("coedit");
        return;
      }
      room = entered.room;
    }

    // Explicit teardown: the unmount cleanup only fires when the whole component
    // goes away, so without this every switch leaks a Y.Doc and its listeners.
    awarenessRef.current?.destroy(); docRef.current?.destroy();

    const doc = new Y.Doc();
    seedDoc(doc, project.files);
    const awareness = new Awareness(doc);
    awareness.setLocalStateField("user", { name: session.name, color: userColor(device.id) });
    doc.on("update", (u: Uint8Array, origin: unknown) => {
      if (origin !== "remote") sendConn({ type: "ydoc", projectId: projectIdRef.current, u: b64encode(u) });
      scheduleDerive(); scheduleSave();
    });
    awareness.on("update", ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }) => {
      sendConn({ type: "awareness", projectId: projectIdRef.current, u: b64encode(encodeAwarenessUpdate(awareness, added.concat(updated, removed))) });
    });
    docRef.current = doc; awarenessRef.current = awareness;
    localProjectIdRef.current = project.id;
    titleRef.current = project.title;
    kindRef.current = project.kind;
    epochRef.current = crypto.randomUUID();
    // Only armed after a successful load, so a failed read can never lead to a
    // save that overwrites good work with an empty document.
    apiTokenRef.current = session.token;
    setFiles(docToFiles(doc)); setTitle(project.title); setKind(project.kind);
    setShareSlug(project.shareSlug ?? null);
    setHostRoom(room); setMemberCount(project.members || 0);
    setProjectOwner(project.owner ?? null); ownerRef.current = project.owner ?? null;
    setStep("room");
    setStatus(room ? "You are the one saving this shared project." : "Your work is saved to your account.");
    announceProject();
  }

  // Tell the teacher which project this is BEFORE sending its state, so they
  // drop the previous doc rather than merging two projects into one.
  function announceProject() {
    const doc = docRef.current;
    if (!doc || !projectIdRef.current) return;
    sendConn({ type: "project", projectId: projectIdRef.current, title: titleRef.current, kind: kindRef.current, epoch: epochRef.current });
    sendConn({ type: "ydoc", projectId: projectIdRef.current, u: b64encode(Y.encodeStateAsUpdate(doc)) });
  }

  async function backToPicker() {
    await flushSave();
    setStep("picker"); setStatus("");
  }

  /* The other browser stopped answering, so this one takes the project over.
     Its text goes to the account FIRST: the partner who was saving has gone,
     and everything typed since their last save exists only here. */
  async function takeOver(files: Record<string, string>) {
    const session = sessionRef.current, room = coeditRoom;
    if (!session || !room) return;
    setStep("waiting"); setStatus("Taking over…");
    try { await apiSaveProjectById(session.token, room.projectId, { files }); }
    catch { /* the claim below is still worth trying - the doc is unharmed */ }
    setCoeditRoom(null);
    await openProject(room.projectId, true);
  }

  // A signed-in student sees their saved classrooms (rendered below) and picks
  // one to open, instead of retyping a code. We intentionally do not auto-jump
  // into a class, so they can also see and forget saved classrooms here.
  useEffect(() => {
    const raw = localStorage.getItem("utg_account");
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as { token?: string; account?: { name?: string; role?: string } };
      if (!parsed.token || parsed.account?.role !== "student") return;
      setSavedToken(parsed.token);
      setName(parsed.account.name || "");
    } catch { /* ignore */ }
  }, []);

  function enterSaved(link: ApiClassroomLink) {
    const course = classroomForId(link.classId);
    if (!savedToken || !course) { setStatus("Sign in again to open this classroom."); return; }
    openSession(savedToken, name || "Student", course.className, link.classId);
  }

  // Connect to the teacher's live session — and keep quietly retrying if they
  // haven't opened the class yet (or they close it). Failed attempts are just a
  // tiny signaling check ("peer-unavailable"); no relay bandwidth is used until
  // a real connection exists, so a slow retry loop is essentially free.
  async function connectToTeacher(classId: string, token: string, studentName: string) {
    liveClassIdRef.current = classId; liveTokenRef.current = token; liveNameRef.current = studentName;
    await attemptConnect();
  }
  async function attemptConnect() {
    let room;
    try { room = await apiGetLiveRoom(liveTokenRef.current, liveClassIdRef.current); }
    catch { scheduleReconnect(); return; }
    if (!room) { setLive(false); setStatus("Your classroom is not open yet. Your project is still saved."); scheduleReconnect(); return; }
    const peer = peerRef.current;
    if (!peer || peer.destroyed) {
      try {
        const created = new Peer(await peerOptions(liveTokenRef.current));
        peerRef.current = created;
        created.on("open", () => { void attemptConnect(); });
        created.on("error", () => { setLive(false); scheduleReconnect(); });
        created.on("disconnected", () => { try { created.reconnect(); } catch { /* reconnect on the next poll */ } });
      } catch { scheduleReconnect(); }
      return;
    }
    if (!peer.open) { scheduleReconnect(); return; }
    if (connectionRef.current && connectionRef.current.open) return; // already live
    const connection = peer.connect(room.peerId); connectionRef.current = connection;
    connection.on("open", () => {
      closedPolls.current = 0;
      if (reconnectTimer.current !== null) { window.clearTimeout(reconnectTimer.current); reconnectTimer.current = null; }
      setStatus("Asking your teacher to let you in…");
      connection.send({ type: "join", name: liveNameRef.current, deviceId: device.id, deviceLabel: `${navigator.platform || "Desktop"} browser`, fingerprint: device.fingerprint } satisfies WireMessage);
    });
    connection.on("data", (data) => receive(data as WireMessage));
    connection.on("close", () => { setLive(false); setStatus("Teacher went offline — your work is saved. Will reconnect when they return."); scheduleReconnect(); });
    connection.on("error", () => { setLive(false); scheduleReconnect(); });
  }
  function scheduleReconnect() {
    if (reconnectTimer.current !== null) return;
    closedPolls.current += 1;
    const wait = closedPolls.current <= 8 ? 15000 : closedPolls.current <= 20 ? 30000 : 60000;
    reconnectTimer.current = window.setTimeout(() => {
      reconnectTimer.current = null;
      if (connectionRef.current && connectionRef.current.open) return;
      if (document.visibilityState === "hidden") { pollWhenVisible.current = true; return; }
      void attemptConnect();
    }, wait);
  }

  function receive(data: WireMessage) {
    if (data.type === "wait") setStatus(data.message);
    if (data.type === "approved") {
      // teacher is helping live: send them MY project so they join my doc
      projectIdRef.current = data.projectId;
      announceProject(); // no-op while the student is still on the picker
      setLive(true); setStatus("Live with your teacher — they can see and help.");
    }
    if (data.type === "ydoc") { if (docRef.current && data.projectId === projectIdRef.current) { Y.applyUpdate(docRef.current, b64decode(data.u), "remote"); scheduleDerive(); scheduleSave(); } }
    if (data.type === "awareness") { if (awarenessRef.current && data.projectId === projectIdRef.current) applyAwarenessUpdate(awarenessRef.current, b64decode(data.u), "remote"); }
    if (data.type === "close") setStatus(data.message);
  }

  if (step === "coedit" && coeditRoom && sessionRef.current) return <CoEditGuest
    token={sessionRef.current.token} name={sessionRef.current.name} room={coeditRoom} owned={coeditOwned}
    onLeave={() => { setCoeditRoom(null); setStep("picker"); setStatus(""); }}
    onCopied={(id) => { setCoeditRoom(null); void openProject(id); }}
    onTakeOver={(files) => { void takeOver(files); }}>
    {(props) => <CollabWorkspace {...props} token={sessionRef.current?.token} />}
  </CoEditGuest>;
  if (step === "picker" && sessionRef.current) return <ProjectPicker token={sessionRef.current.token} className={className} newProjectKind={classroomForId(sessionRef.current.classId)?.projectKind} status={status} live={live} onOpen={(id) => { void openProject(id); }} onJoinCoedit={(room) => { void openProject(room.projectId); }} onSignOut={() => { localStorage.removeItem("utg_account"); window.location.href = "../"; }} />;
  if (step !== "room" || !docRef.current || !awarenessRef.current) return <main className="join-screen"><section className="join-card">
    <a className="back" onClick={onExit}><img className="logo-img" src="https://s3.us-west-1.amazonaws.com/utg.pictures.videos/UTGWeb/utglogoh.svg" alt="UTG Academy" /></a>
    <p className="eyebrow">Student classroom</p>
    <h1>Open your project</h1>
    {savedToken && <SavedClassrooms token={savedToken} role="student" actionLabel="Open" onPick={enterSaved} onCount={setSavedCount} />}
    {savedToken && savedCount > 0 && !joinOther
      ? <button className="text-button join-other" onClick={() => setJoinOther(true)}>Join a different class</button>
      : <>
    <div className="signin-switch">
      <button className={useAccount ? "text-button" : "text-button on"} onClick={() => { setUseAccount(false); setStatus(""); }}>Join with a class code</button>
      <button className={useAccount ? "text-button on" : "text-button"} onClick={() => { setUseAccount(true); setStatus(""); }}>I have an account</button>
    </div>
    {useAccount ? <>
      <p>Your teacher made you an account. It follows you to any computer, and nobody else can open your work.</p>
      <label>Username<input value={username} autoComplete="username" placeholder="your username" onChange={(event) => setUsername(event.target.value)} /></label>
      <label>Password<input type="password" value={password} autoComplete="current-password" onChange={(event) => setPassword(event.target.value)} onKeyDown={(event) => event.key === "Enter" && joinWithAccount()} /></label>
      <button className="primary full" onClick={joinWithAccount}>Sign in</button>
    </> : <>
      <p>{initialGrant ? "Class access is verified. Enter your name to open your project." : savedToken ? "Or join a new class with a student code." : "Enter your student code and name. Sign in with the same name next time to return to your saved project."}</p>
      <label>Your name<input value={name} placeholder="Your first name" onChange={(event) => setName(event.target.value)} /></label>
      {!initialGrant && <label>Student code<input className="code-input" value={code} maxLength={32} placeholder="ABCD" onChange={(event) => setCode(event.target.value.toUpperCase())} /></label>}
      <button className="primary full" onClick={join}>Open my project</button>
    </>}
    <small>{useAccount ? "No account yet? Ask your teacher, or join with the class code instead." : "Sharing a first name with a classmate? Ask your teacher for an account so your work stays yours."}</small>
    </>}
    {status && <p className="notice">{status}</p>}
  </section></main>;
  return <main className="student-shell">
    <header className="room-header">
      <div>
        <a href="../"><img className="logo-img" src="https://s3.us-west-1.amazonaws.com/utg.pictures.videos/UTGWeb/utglogoh.svg" alt="UTG Academy" /></a>
        {/* Top left, next to the logo: the way back out of a project is the
            same control in the same place on every screen in the app. */}
        <button className="text-button projects-button" onClick={backToPicker}>◀ Projects</button>
        <span className="slash">/</span><strong>{className}</strong>
      </div>
      <div className="connection">
        <i className={live ? "online" : "offline"}></i>{live ? "Live with teacher" : "Saved to your account"}
        <GearMenu items={[
          ...(accountToken && !coediting
            ? [{ label: "Share this project", onClick: () => coeditRef.current?.start() }]
            : []),
          { label: "Export backup", onClick: () => downloadFile("my-utg-project.json", JSON.stringify({ title, files }, null, 2)) },
          { label: "Sign out", danger: true, onClick: () => { localStorage.removeItem("utg_account"); window.location.href = "../"; } },
        ]} />
      </div>
    </header>
    <section className="student-project">
      <div className="workspace-top project-top">
        <div>{(projectOwner || memberCount > 0 || hostRoom) && <p className="eyebrow">{projectOwner ? `${projectOwner}'s project, shared with you` : "Shared project"}</p>}<h1>{title}</h1></div>
        {status && <span className="project-status">{status}</span>}
      </div>
      {accountToken && kind === "web" && !projectOwner && <PublicLink token={accountToken} projectId={localProjectIdRef.current} initialSlug={shareSlug} />}
      {/* Keyed by project: switching projects must end the old session rather
          than quietly re-point a live code at different code. Two beats missed
          and somebody else holds this project: stop saving and join them,
          rather than both writing over the same record. */}
      {accountToken && <CoEditBox ref={coeditRef} key={localProjectIdRef.current} token={accountToken} projectId={localProjectIdRef.current}
                                  doc={docRef.current} awareness={awarenessRef.current} name={sessionRef.current?.name || "Me"}
                                  onOpenChange={setCoediting} initialRoom={hostRoom} members={memberCount} ownerName={projectOwner}
                                  onUsurped={(room) => { apiTokenRef.current = null; setHostRoom(null); setCoeditRoom(room); setCoeditOwned(true); setStep("coedit"); }} />}
      <CollabWorkspace doc={docRef.current} awareness={awarenessRef.current} files={files} kind={kind} title={title} token={accountToken ?? undefined}
                       saved={saved} save={() => { void flushSave(); }} />
      {accountToken && <MediaPanel token={accountToken} />}
    </section>
  </main>;
}

function MediaPanel({ token }: { token: string }) {
  const [items, setItems] = useState<ApiMedia[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => { apiListMedia(token).then(setItems).catch(() => {}); }, [token]);
  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    const isImg = file.type.startsWith("image/"), isAud = file.type.startsWith("audio/");
    if (!isImg && !isAud) { setNote("Only images or sound files can be uploaded."); return; }
    setBusy(true); setNote(isImg ? "Compressing image…" : "Re-encoding sound (this can take a moment)…");
    try {
      const c = isImg ? await compressImage(file) : await compressAudio(file);
      const m = await apiUploadMedia(token, isImg ? "image" : "audio", c.mime, c.name, c.blob);
      setItems((prev) => [m, ...prev]);
      setNote(`Uploaded ${m.name} (${Math.round(m.size / 1024)} KB).`);
    } catch (err) { setNote((err as Error).message || "Upload failed."); }
    setBusy(false);
  }
  async function del(id: string) { try { await apiDeleteMedia(token, id); setItems((p) => p.filter((m) => m.id !== id)); } catch { /* ignore */ } }
  function copyTag(m: ApiMedia) {
    const tag = m.kind === "image" ? `<img src="${m.url}" alt="${m.name}">` : `<audio controls src="${m.url}"></audio>`;
    if (navigator.clipboard) navigator.clipboard.writeText(tag);
    setNote("Copied the tag — paste it into your code (index.html).");
  }
  return <div className="media-panel">
    <div className="media-head">
      <strong>My media</strong>
      <label className="file-button" title="Pictures are saved as WebP and sounds as small MP3 files. Keep them small.">{busy ? "Working…" : "＋ Upload image or sound"}<input type="file" accept="image/*,audio/*" onChange={onFile} disabled={busy} /></label>
    </div>
    {note && <p className="notice">{note}</p>}
    <div className="media-list">{items.length === 0 ? <span className="muted">No media yet — upload a picture or a sound.</span> : items.map((m) =>
      <div className="media-item" key={m.id}>
        {m.kind === "image" ? <img src={m.url} alt={m.name} /> : <audio controls src={m.url} />}
        <div className="media-meta"><span className="media-name" title={m.name}>{m.name}</span><span className="muted">{Math.round(m.size / 1024)} KB</span></div>
        <div className="media-actions"><button className="text-button" onClick={() => copyTag(m)}>Copy tag</button><button className="text-button danger" onClick={() => del(m.id)}>Delete</button></div>
      </div>)}</div>
  </div>;
}

export function CollabWorkspace({ doc, awareness, files, kind = "web", title = "", readOnly, token, saved, save }: { doc: Y.Doc; awareness: Awareness; files: Record<string, string>; kind?: ProjectKind; title?: string; readOnly?: boolean; token?: string; saved?: boolean; save?: () => void }) {
  /* A game is not a folder of files with a page beside it, so it does not get
     the file tree: GameEditor shows the same shared document as classes,
     rooms and pictures, the way the offline editor does.

     Two components rather than one with a branch in it. Opening a different
     project keeps this element mounted, so a student going from a web page to
     a game would change which hooks run - React counts them, and mismatched
     counts is the crash where the editor goes blank mid-lesson. */
  if (kind === GAME_KIND) return <GameEditor doc={doc} awareness={awareness} files={files} token={token} readOnly={readOnly} saved={saved} onSave={save} />;
  return <FileWorkspace doc={doc} awareness={awareness} files={files} kind={kind} title={title} readOnly={readOnly} />;
}

/* What a new file starts with. A .java file opens with its class already
   declared, named after the file, because Java refuses a public class whose
   name does not match its file - the first thing a student would otherwise hit. */
function newFileText(path: string): string {
  if (!path.endsWith(".java")) return "";
  const className = path.split("/").pop()!.slice(0, -".java".length);
  return `public class ${className} {
  
}
`;
}

function FileWorkspace({ doc, awareness, files, kind, title, readOnly }: { doc: Y.Doc; awareness: Awareness; files: Record<string, string>; kind: ProjectKind; title: string; readOnly?: boolean }) {
  const names = Object.keys(files).length ? Object.keys(files) : fileNames(doc);
  // Where a run starts: the page for a web project, the first panel for a game.
  const entry = kind === GAME_KIND ? GAME_ENTRY : kind === "java" ? "Main.java" : kind === "python" ? "main.py" : ENTRY_FILE;
  const [file, setFile] = useState(names.includes(entry) ? entry : (names[0] || entry));
  useEffect(() => { if (names.length && !names.includes(file)) setFile(names[0]); }, [names, file]);

  /* File operations edit the shared document directly, so they sync to the
     teacher and reach autosave through the same update handler as typing.
     Folders are implicit: creating "css/style.css" creates the folder. */
  function addFile(path: string) {
    const map = filesMap(doc);
    if (!map.has(path)) map.set(path, new Y.Text(newFileText(path)));
    setFile(path);
  }
  function renameFile(from: string, to: string) {
    const map = filesMap(doc);
    const existing = map.get(from);
    if (!existing || map.has(to)) return;
    const contents = existing.toString();
    doc.transact(() => {
      const moved = new Y.Text();
      map.set(to, moved);
      moved.insert(0, contents);
      map.delete(from);
    });
    if (file === from) setFile(to);
  }
  function removeFile(path: string) {
    const warning = path === entry
      ? `${entry} is where your project starts. Delete it and there is nothing to run. Are you sure?`
      : `Delete ${path}? This cannot be undone.`;
    if (!window.confirm(warning)) return;
    filesMap(doc).delete(path);
  }

  /* The project as a .zip that runs in another editor as it is (see
     projectExport.ts). Read from the document rather than `files`, which
     trails typing by a moment. Offered on a read-only view as well: a
     teacher collecting a student's work is the same need. Pictures from My
     media are downloaded into it, which takes a moment, so the button says so
     and then says what happened - above all when a picture would not come. */
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState<{ text: string; failed: boolean } | null>(null);
  useEffect(() => {
    if (!exportNote) return;
    const timer = window.setTimeout(() => setExportNote(null), exportNote.failed ? 15000 : 6000);
    return () => window.clearTimeout(timer);
  }, [exportNote]);

  async function exportZip() {
    setExporting(true);
    setExportNote(null);
    try {
      const made = await exportProject(docToFiles(doc), kind, title);
      const url = URL.createObjectURL(made.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = made.name;
      link.click();
      // Not revoked straight away: some browsers have not started reading the
      // file when click() returns, and an early revoke makes the download fail.
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      const media = (count: number) => count === 1 ? "1 picture or sound" : `${count} pictures and sounds`;
      if (made.missed) {
        setExportNote({ failed: true, text: `Saved ${made.name}, but ${media(made.missed)} would not download, so ${made.missed === 1 ? "it still links" : "they still link"} to the classroom. ${made.missed === 1 ? "It" : "They"} may have been deleted from My media, or you may be offline.` });
      } else {
        setExportNote({ failed: false, text: made.copied ? `Saved ${made.name} with ${media(made.copied)} inside.` : `Saved ${made.name}.` });
      }
    } catch {
      setExportNote({ failed: true, text: "The .zip could not be made. Try again." });
    } finally {
      setExporting(false);
    }
  }

  return <div className="editor-grid">
    <FileTree files={names} active={file} entry={entry} kind={kind} onOpen={setFile} onAdd={addFile}
              onRename={renameFile} onDelete={removeFile} readOnly={readOnly} />
    <section className="code-panel">
      <div className="code-head">
        <span className="code-path">{file}</span>
        {exportNote && <span className={"export-note" + (exportNote.failed ? " failed" : "")} role="status">{exportNote.text}</span>}
        <button className="text-button export-button" onClick={exportZip} disabled={exporting}
                title="Download this project as a .zip that runs in another editor, pictures and all">{exporting ? "Exporting..." : "Export .zip"}</button>
      </div>
      <CollabEditor doc={doc} file={file} awareness={awareness} readOnly={readOnly} />
    </section>
    {kind === "java" ? <JavaRunPanel files={files} active={file} />
      : kind === "python" ? <PythonRunPanel files={files} active={file} />
      : <RunPanel files={files} kind={kind} />}
  </div>;
}

export default App;
