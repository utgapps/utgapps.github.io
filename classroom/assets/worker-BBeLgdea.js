(function(){"use strict";const g="/home/pyodide/project",R=`
import builtins, os, sys, time, traceback, runpy
from pyodide.ffi import run_sync, can_run_sync
import _utg_console

PROJECT = ${JSON.stringify(g)}
os.environ["PYTHON_COLORS"] = "0"   # the console colours errors itself
_real_sleep = time.sleep

def _flush():
    sys.stdout.flush()
    sys.stderr.flush()

def _read_line():
    _flush()
    if not can_run_sync():
        raise RuntimeError("This browser cannot pause a program to wait for typing, so input() does not work here. Open the classroom in Chrome or Edge.")
    line = run_sync(_utg_console.next_line())
    return None if line is None else str(line)

def input(prompt=""):
    sys.stdout.write(str(prompt))
    line = _read_line()
    if line is None:
        raise EOFError("EOF when reading a line")
    return line

class _Keyboard:
    """sys.stdin, for programs that read it directly: one typed line at a time."""
    encoding = "utf-8"
    def readable(self): return True
    def isatty(self): return True
    def readline(self, size=-1):
        line = _read_line()
        return "" if line is None else line + "\\n"
    def read(self, size=-1):
        lines = []
        while (line := self.readline()):
            lines.append(line)
        return "".join(lines)
    def readlines(self): return self.read().splitlines(keepends=True)
    def __iter__(self): return self
    def __next__(self):
        line = self.readline()
        if not line:
            raise StopIteration
        return line

def sleep(seconds):
    _flush()
    if can_run_sync():
        run_sync(_utg_console.sleep(max(0, float(seconds)) * 1000))
    else:
        _real_sleep(seconds)

builtins.input = input
sys.stdin = _Keyboard()
time.sleep = sleep

def _theirs(filename):
    # "main.py", or a module of theirs under the project; never "<frozen runpy>" or "<exec>"
    if filename.startswith("<"):
        return False
    return not filename.startswith("/") or filename.startswith(PROJECT + "/")

def run(start):
    """Run one file as __main__ and return its exit status."""
    os.chdir(PROJECT)
    if PROJECT not in sys.path:
        sys.path.insert(0, PROJECT)
    sys.argv = [start]
    try:
        runpy.run_path(start, run_name="__main__")
        return 0
    except SystemExit as exit:
        code = exit.code
        if code is None or code is True or code is False:
            return int(bool(code))
        if isinstance(code, int):
            return code
        print(code, file=sys.stderr)
        return 1
    except BaseException as error:
        # The traceback a terminal would show: the student's own lines, not
        # the machinery that started their file.
        frames = error.__traceback__
        while frames is not None and not _theirs(frames.tb_frame.f_code.co_filename):
            frames = frames.tb_next
        text = "".join(traceback.format_exception(type(error), error, frames))
        sys.stderr.write(text.replace(PROJECT + "/", ""))
        return 1
    finally:
        _flush()
`;async function F(e,n={}){let t=null;const r=await e({...n,fullStdLib:!1}),a=u=>{const c=new TextDecoder;return{isatty:!0,write(f){return t==null||t.write(u,c.decode(f,{stream:!0})),f.length}}};r.setStdout(a("out")),r.setStderr(a("err")),r.registerJsModule("_utg_console",{next_line:async()=>(t?await t.nextLine():null)??void 0,sleep:u=>new Promise(c=>setTimeout(c,u))}),r.runPython(R);const T=r.globals.get("run"),b=typeof WebAssembly.Suspending=="function";let S=!1;return{canPause:b,async run(u,c,f){if(S)throw new Error("a Python runner runs one program; start another for the next");S=!0,t=f;for(const s of u){const m=`${g}/${s.name}`;r.FS.mkdirTree(m.slice(0,m.lastIndexOf("/"))),r.FS.writeFile(m,s.source)}const L=u.filter(s=>s.name.endsWith(".py")).map(s=>s.source).join(`
`);try{await r.loadPackagesFromImports(L,{messageCallback:s=>{/^Loading /.test(s)&&f.write("note",s+`
`)},errorCallback:s=>f.write("note",s+`
`)})}catch{}const N=b?await T.callPromising(c):T(c);return Number(N)}}}const w="https://cdn.jsdelivr.net/pyodide/v314.0.8/full/",i=self,k=4096,E=30;let o=[],y=0,P=Date.now(),d=null;function _(){d!==null&&(clearTimeout(d),d=null),o.length&&(i.postMessage({type:"output",chunks:o}),o=[],y=0,P=Date.now())}function x(e,n){if(!n)return;const t=o[o.length-1];t&&t.stream===e?t.text+=n:o.push({stream:e,text:n}),y+=n.length,y>=k||Date.now()-P>=E?_():d===null&&(d=setTimeout(_,E))}const p=[];let h=!1,l=null;function C(){return p.length?Promise.resolve(p.shift()):h?Promise.resolve(null):(_(),i.postMessage({type:"waiting"}),new Promise(e=>{l=e}))}function O(){if(l){if(p.length){const e=l;l=null,e(p.shift())}else if(h){const e=l;l=null,e(null)}}}const D=(async()=>{try{const{loadPyodide:e}=await import(`${w}pyodide.mjs`),n=await F(e,{indexURL:w});return i.postMessage({type:"ready"}),n}catch(e){return i.postMessage({type:"failed",text:`Python could not start: ${e instanceof Error?e.message:String(e)}
Check the internet connection, then press Run again.
`}),null}})();i.onmessage=async e=>{const n=e.data;if(n.type==="input"){const t=n.text.split(`
`);t[t.length-1]===""&&t.pop(),p.push(...t),O()}else if(n.type==="eof")h=!0,O();else if(n.type==="run"){const t=await D;if(!t)return;let r=1;try{r=await t.run(n.files,n.start,{write:x,nextLine:C})}catch(a){x("err",`${a instanceof Error?a.message:String(a)}
`)}_(),i.postMessage({type:"exit",status:r})}}})();
