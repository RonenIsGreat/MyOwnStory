"""MyOwnStory - a choose-your-path interactive story server.

Loads a GGUF model directly with llama-cpp-python and serves a small web UI.
Run:  .venv\\Scripts\\python server.py   (or start.bat)
"""
import glob
import hashlib
import hmac
import json
import os
import re
import secrets
import sys
import threading
import time
import traceback
import uuid
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(ROOT, "static")
DATA_DIR = os.path.join(ROOT, "data", "stories")
os.makedirs(DATA_DIR, exist_ok=True)

# ---------------------------------------------------------------- config
CONFIG_PATH = os.environ.get("STORY_CONFIG", os.path.join(ROOT, "config.json"))
with open(CONFIG_PATH, encoding="utf-8") as f:
    CFG = json.load(f)
for key, cast in [("port", int), ("gpu_layers", int), ("context_size", int), ("password", str)]:
    env = os.environ.get("STORY_" + key.upper())
    if env is not None:
        CFG[key] = cast(env)

# Make the pip-installed CUDA runtime DLLs findable before importing llama_cpp.
_cuda_dirs = glob.glob(os.path.join(sys.prefix, "Lib", "site-packages", "nvidia", "*", "bin"))
if _cuda_dirs:
    os.environ["PATH"] = os.pathsep.join(_cuda_dirs) + os.pathsep + os.environ.get("PATH", "")
    for d in _cuda_dirs:
        try:
            os.add_dll_directory(d)
        except (OSError, AttributeError):
            pass

# ---------------------------------------------------------------- auth
_SECRET_PATH = os.path.join(ROOT, "data", "secret.key")
if not os.path.exists(_SECRET_PATH):
    with open(_SECRET_PATH, "w") as f:
        f.write(secrets.token_hex(32))
with open(_SECRET_PATH) as f:
    _SECRET = f.read().strip().encode()
COOKIE = "mos_auth"
COOKIE_MAX_AGE = 90 * 24 * 3600


def password():
    return str(CFG.get("password") or "")


def auth_token():
    # Changing the password in config.json logs everyone out.
    return hmac.new(_SECRET, password().encode("utf-8"), hashlib.sha256).hexdigest()


# ---------------------------------------------------------------- model
MODEL = {"llm": None, "state": "loading", "error": None, "gpu": None}
GEN_LOCK = threading.Lock()  # one GPU: scenes are written one at a time
STOP = ["<|im_end|>", "<|im_start|>"]


def load_model():
    try:
        from llama_cpp import Llama

        print(f"Loading model {CFG['model_path']} ...", flush=True)
        t = time.time()
        MODEL["llm"] = Llama(
            model_path=CFG["model_path"],
            n_gpu_layers=CFG.get("gpu_layers", -1),
            n_ctx=CFG.get("context_size", 16384),
            flash_attn=True,
            verbose=False,
        )
        import llama_cpp

        layers = int(MODEL["llm"].metadata.get("llama.block_count", 0) or 0)
        want = CFG.get("gpu_layers", -1)
        on_gpu = layers if want < 0 else min(want, layers)
        if not llama_cpp.llama_supports_gpu_offload():
            MODEL["gpu"] = "CPU only (this llama-cpp-python build has no GPU support)"
        else:
            MODEL["gpu"] = f"GPU: {on_gpu}/{layers} layers offloaded"
        MODEL["state"] = "ready"
        print(f"Model ready in {time.time() - t:.1f}s - {MODEL['gpu']}", flush=True)
    except Exception as e:  # noqa: BLE001
        MODEL["state"] = "error"
        MODEL["error"] = str(e)
        traceback.print_exc()


# ---------------------------------------------------------------- prompts
SYSTEM_TEMPLATE = """You are the narrator and game master of a private, interactive, choose-your-path story written for one adult reader. The reader is the protagonist.

PROTAGONIST: {name}{about}
GENRE / TONE: {genre}
PREMISE: {premise}
{notes}{plan}
RULES:
- Write in second person, present tense ("you"). The reader is {name}.
- Never decide {name}'s feelings, words or actions beyond the action the reader chose. Show the consequences of that action and how the world and other characters react.
- Give other characters distinct voices, desires and secrets. Write vivid, sensory, emotionally charged prose. Let tension build slowly; do not rush the plot.
- This is fiction for an adult who opted in: dark, mature, romantic and sensual themes are allowed when the story calls for them. All characters are adults.
- Each reply is 2-4 paragraphs of story, then stop at a moment where {name} must act.
- End EVERY reply with exactly four options for what {name} could do next, in exactly this format:

CHOICES:
1. <option>
2. <option>
3. <option>
4. <option>

Make the four options meaningfully different (for example: bold, cautious, emotional, unexpected). Each option is one short sentence starting with a verb. Write nothing after the options."""

OPENING_PROMPT = "Begin the story. Set the scene and introduce the situation, then give me my first four choices."
CHOICES_ONLY_PROMPT = "(Out of character: list four distinct options for what I could do next, in the CHOICES format. Write nothing else.)"


def build_system(story):
    s = story["setup"]
    name = s.get("name") or "the reader"
    about = f" - {s['about']}" if s.get("about") else ""
    notes = story.get("notes", "").strip()
    notes = f"STORY NOTES (keep these facts consistent):\n{notes}\n" if notes else ""
    plan = story.get("plan", "").strip()
    if plan:
        plan = ("\nYOUR SECRET STORY PLAN (for you only. Never reveal, quote or summarize it. Steer events gradually "
                "toward the next beat, plant foreshadowing, and let the reader's choices change how and when beats happen):\n"
                f"{plan}\n")
    return SYSTEM_TEMPLATE.format(
        name=name, about=about, genre=s.get("genre") or "interactive fiction",
        premise=s.get("premise") or "Surprise me.", notes=notes, plan=plan,
    )


# ---------------------------------------------------------------- story planning
PLANNER_SYSTEM = """You are a master novelist secretly planning an interactive, choose-your-path story in which the reader is the protagonist. You write private planning notes, not prose. Be specific and concrete (names, places, secrets). Favor slow-burn tension, emotional stakes, foreshadowing and satisfying twists. This is fiction for an adult who opted in; dark and mature themes are allowed. All characters are adults."""

PLAN_FORMAT = """Use exactly this format, concise bullet points, under 350 words:

TITLE: <an evocative story title, max 6 words>
CHARACTERS:
- <name> - <role>; wants <desire>; secret: <secret>
(2-4 key characters besides the protagonist)
CENTRAL CONFLICT: <one or two sentences>
ARC:
- Act 1: <setup and the hook>
- Act 2: <escalation, the midpoint turn>
- Act 3: <climax and possible endings, which depend on the protagonist's choices>
SO FAR: <what has happened, 1-4 bullets; "Nothing yet." at the start>
NEXT BEATS:
1. <the next thing that should happen>
2. ...
(4-6 beats in order, at least one twist or reveal)
THREADS: <foreshadowing planted or to plant, and mysteries to pay off later>"""


def setup_text(story):
    s = story["setup"]
    return (f"PROTAGONIST: {s.get('name') or 'the reader'}{' - ' + s['about'] if s.get('about') else ''}\n"
            f"GENRE / TONE: {s.get('genre') or 'interactive fiction'}\nPREMISE: {s.get('premise')}\n")


def plan_prompt(story):
    if not story.get("plan"):
        user = f"{setup_text(story)}\nPlan this story before it begins.\n\n{PLAN_FORMAT}"
    else:
        recent = []
        for t in story["turns"][-8:]:
            recent.append(f"[READER CHOSE] {t['text']}" if t["role"] == "user" else f"[SCENE] {t['narration']}")
        user = (f"{setup_text(story)}\nYOUR CURRENT PLAN:\n{story['plan']}\n\nTHE MOST RECENT SCENES:\n"
                + "\n\n".join(recent)
                + "\n\nRevise the plan for what comes next. Update SO FAR with the important events (merge older ones, "
                  "keep it short). Drop beats that already happened, adapt the remaining beats to the reader's choices, "
                  "and add a new complication if the story is stalling. Keep the same TITLE and characters unless the "
                  f"story changed them.\n\n{PLAN_FORMAT}")
    return chatml("system", PLANNER_SYSTEM) + chatml("user", user) + "<|im_start|>assistant\nTITLE:"


def clean_plan(raw):
    plan = ("TITLE:" + raw).strip()
    lines = plan.split("\n")
    while len(lines) > 1 and lines[1].strip().upper().startswith("TITLE:"):
        lines.pop(0)  # the model sometimes repeats the TITLE line
    plan = "\n".join(lines)
    m = re.search(r"^TITLE:\s*\**\s*(.+?)\s*\**\s*$", plan, re.M)
    title = m.group(1).strip(" \"'*") if m else None
    return plan, title


def chatml(role, content):
    return f"<|im_start|>{role}\n{content}<|im_end|>\n"


def turn_messages(story):
    """Turn list -> [(role, content)] alternating user/assistant, starting with the opening request."""
    msgs = [("user", OPENING_PROMPT)]
    for t in story["turns"]:
        if t["role"] == "user":
            msgs.append(("user", t["text"]))
        else:
            content = t["narration"]
            if t.get("choices"):
                content += "\n\nCHOICES:\n" + "\n".join(f"{i + 1}. {c}" for i, c in enumerate(t["choices"]))
            msgs.append(("assistant", content))
    return msgs


def build_prompt(story, extra_user=None, assistant_prefix=""):
    llm = MODEL["llm"]
    system = chatml("system", build_system(story))
    msgs = turn_messages(story)
    if extra_user:
        msgs.append(("user", extra_user))
    budget = CFG.get("context_size", 16384) - CFG.get("max_reply_tokens", 700) - 64

    def count(text):
        return len(llm.tokenize(text.encode("utf-8"), add_bos=False, special=True))

    sizes = [count(chatml(r, c)) for r, c in msgs]
    total = count(system) + sum(sizes)
    # Keep the opening exchange (first 2 messages) and drop the oldest middle ones until it fits.
    dropped = 0
    while total > budget and len(msgs) > 4:
        for _ in range(2):  # drop a user+assistant pair to keep alternation
            total -= sizes.pop(2)
            msgs.pop(2)
            dropped += 1
    body = ""
    for i, (r, c) in enumerate(msgs):
        if i == 2 and dropped:
            c = "[Some earlier scenes are omitted for length; continue consistently.]\n\n" + c
        body += chatml(r, c)
    return system + body + "<|im_start|>assistant\n" + assistant_prefix


MARKER_RE = re.compile(r"^[\s>#*_]*(choices|options|what (do|will) you do)\b[^\n]*$", re.I | re.M)
CHOICE_RE = re.compile(r"^\s*[>*_\-]*\s*\(?([1-9])[.):\]]\s*[*_]*\s*(.+?)\s*[*_]*\s*$")


def parse_reply(text):
    """Split model output into (narration, [choices])."""
    text = text.strip()
    markers = list(MARKER_RE.finditer(text))
    if markers:
        m = markers[-1]
        narration, tail = text[: m.start()], text[m.end():]
    else:
        # No header: take a trailing block of numbered lines.
        lines = text.split("\n")
        i = len(lines)
        while i > 0 and (CHOICE_RE.match(lines[i - 1]) or not lines[i - 1].strip()):
            i -= 1
        narration, tail = "\n".join(lines[:i]), "\n".join(lines[i:])
    choices = []
    for line in tail.split("\n"):
        cm = CHOICE_RE.match(line)
        if cm and len(choices) < 4:
            choices.append(cm.group(2).strip())
    narration = re.sub(r"\n\s*(-{3,}|\*{3,})\s*$", "", narration.strip()).strip()
    if len(choices) < 2:
        return text if not markers else narration, []
    return narration, choices


def sampling():
    return dict(
        max_tokens=CFG.get("max_reply_tokens", 700),
        temperature=CFG.get("temperature", 0.9),
        top_p=CFG.get("top_p", 0.95),
        min_p=CFG.get("min_p", 0.05),
        repeat_penalty=CFG.get("repeat_penalty", 1.08),
        stop=STOP,
    )


# ---------------------------------------------------------------- storage
STORY_LOCK = threading.RLock()
ID_RE = re.compile(r"^[a-f0-9]{32}$")


def story_path(sid):
    if not ID_RE.match(sid):
        raise KeyError(sid)
    return os.path.join(DATA_DIR, sid + ".json")


def load_story(sid):
    p = story_path(sid)
    if not os.path.exists(p):
        raise KeyError(sid)
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def save_story(story):
    story["updated"] = time.time()
    p = story_path(story["id"])
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(story, f, ensure_ascii=False, indent=1)
    os.replace(tmp, p)


def list_stories():
    out = []
    for p in glob.glob(os.path.join(DATA_DIR, "*.json")):
        try:
            with open(p, encoding="utf-8") as f:
                s = json.load(f)
            last = next((t["narration"] for t in reversed(s["turns"]) if t["role"] == "narrator"), "")
            out.append({"id": s["id"], "title": s["title"], "updated": s["updated"],
                        "turns": len(s["turns"]), "preview": last[:160], "job": job_status(s["id"])})
        except Exception:  # noqa: BLE001
            pass
    return sorted(out, key=lambda s: -s["updated"])


# ---------------------------------------------------------------- background jobs
class Job:
    """Writes one scene for one story in a background thread.

    The browser only *watches* a job, so leaving the page or switching to another
    story does not stop the writing. Jobs run one at a time on the GPU.
    """

    def __init__(self, story):
        self.sid = story["id"]
        self.story = story
        self.events = []
        self.status = "queued"
        self.finished = False
        self.stop = False
        self.cond = threading.Condition()
        threading.Thread(target=self.run, daemon=True).start()

    def emit(self, ev):
        with self.cond:
            self.events.append(ev)
            self.cond.notify_all()

    def run(self):
        with WAITING_LOCK:
            WAITING[0] += 1  # a background re-plan steps aside as soon as it sees this
        try:
            if GEN_LOCK.locked() and not PLANNING:
                self.emit({"type": "status", "text": "Waiting for another story to finish writing..."})
            with GEN_LOCK:
                with WAITING_LOCK:
                    WAITING[0] -= 1
                result = self.write()
            if result is None:
                return
            narration, choices = result
            if not narration:
                return self.emit({"type": "error", "text": "The narrator was speechless. Try again."})
            turn = {"role": "narrator", "narration": narration, "choices": choices}
            with STORY_LOCK:
                try:
                    story = load_story(self.sid)  # reload: notes/title may have changed meanwhile
                except KeyError:
                    return self.emit({"type": "stopped"})  # story was deleted
                story["turns"].append(turn)
                save_story(story)
            self.emit({"type": "done", "turn": turn, "turns": len(story["turns"])})
            scenes = sum(1 for t in story["turns"] if t["role"] == "narrator")
            every = int(CFG.get("replan_every", 3))
            if CFG.get("plan_ahead", True) and every > 0 and scenes % every == 0:
                threading.Thread(target=replan, args=(self.sid,), daemon=True).start()
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            self.emit({"type": "error", "text": str(e)})
        finally:
            with self.cond:
                self.finished = True
                self.cond.notify_all()
            with JOBS_LOCK:
                if JOBS.get(self.sid) is self:
                    del JOBS[self.sid]

    def write(self):
        """Runs while holding the GPU. Returns (narration, choices), or None if stopped."""
        if self.stop:
            return self.emit({"type": "stopped"})
        llm = MODEL["llm"]
        if not self.story.get("plan") and CFG.get("plan_ahead", True):
            self.status = "plotting"
            self.emit({"type": "status", "text": "The narrator is plotting your story..."})
            out = llm.create_completion(plan_prompt(self.story), **dict(sampling(), max_tokens=650, temperature=0.8))
            plan, title = clean_plan(out["choices"][0]["text"])
            self.story["plan"] = plan
            with STORY_LOCK:
                try:
                    story = load_story(self.sid)
                except KeyError:
                    return self.emit({"type": "stopped"})
                story["plan"] = plan
                if title and story["title"] == story.get("auto_title"):
                    story["title"] = story["auto_title"] = title[:80]
                    self.emit({"type": "title", "text": story["title"]})
                save_story(story)
            if self.stop:
                return self.emit({"type": "stopped"})
        self.status = "writing"
        raw = ""
        stream = llm.create_completion(build_prompt(self.story), stream=True, **sampling())
        try:
            for chunk in stream:
                if self.stop:
                    break
                tok = chunk["choices"][0]["text"]
                if tok:
                    raw += tok
                    self.emit({"type": "token", "text": tok})
        finally:
            stream.close()
        if self.stop:
            return self.emit({"type": "stopped"})
        narration, choices = parse_reply(raw)
        if not choices and narration:
            # The model forgot the options: ask for them separately.
            self.emit({"type": "status", "text": "Thinking of your options..."})
            tmp = dict(self.story, turns=self.story["turns"] + [{"role": "narrator", "narration": narration}])
            p2 = build_prompt(tmp, extra_user=CHOICES_ONLY_PROMPT, assistant_prefix="CHOICES:\n1.")
            out = llm.create_completion(p2, **dict(sampling(), max_tokens=200))
            _, choices = parse_reply("CHOICES:\n1." + out["choices"][0]["text"])
        return narration, choices


WAITING = [0]  # scenes waiting for the GPU
WAITING_LOCK = threading.Lock()
PLANNING = set()  # story ids being re-planned in the background


def replan(sid):
    """Re-think the story plan in the background while the reader reads.

    Gives way immediately if any scene is requested meanwhile (the old plan is kept)."""
    with GEN_LOCK:
        if WAITING[0]:
            return
        try:
            story = load_story(sid)
        except KeyError:
            return
        PLANNING.add(sid)
        try:
            t = time.time()
            raw = ""
            stream = MODEL["llm"].create_completion(plan_prompt(story), stream=True,
                                                    **dict(sampling(), max_tokens=650, temperature=0.8))
            try:
                for chunk in stream:
                    if WAITING[0]:
                        print("re-plan interrupted: a scene was requested", flush=True)
                        return
                    raw += chunk["choices"][0]["text"]
            finally:
                stream.close()
            plan, _ = clean_plan(raw)
            if "NEXT BEATS" not in plan:
                return  # malformed; keep the old plan
            with STORY_LOCK:
                try:
                    story = load_story(sid)
                except KeyError:
                    return
                story["plan"] = plan
                save_story(story)
            print(f"re-planned story {sid[:8]} in {time.time() - t:.1f}s", flush=True)
        except Exception:  # noqa: BLE001
            traceback.print_exc()
        finally:
            PLANNING.discard(sid)


JOBS = {}
JOBS_LOCK = threading.Lock()


def job_status(sid):
    j = JOBS.get(sid)
    return j.status if j and not j.finished else None


def start_job(story):
    with JOBS_LOCK:
        if job_status(story["id"]):
            return None
        job = Job(story)
        JOBS[story["id"]] = job
        return job


# ---------------------------------------------------------------- HTTP
MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".ico": "image/x-icon",
        ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json"}


class Disconnected(Exception):
    pass


class Handler(BaseHTTPRequestHandler):
    server_version = "MyOwnStory/1.1"

    def log_message(self, fmt, *args):
        if "/api/status" not in (args[0] if args else ""):
            sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    # -- helpers
    def authed(self):
        if not password():
            return True
        c = SimpleCookie(self.headers.get("Cookie", ""))
        return COOKIE in c and hmac.compare_digest(c[COOKIE].value, auth_token())

    def send_json(self, obj, status=200, headers=()):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in headers:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 200_000:
            raise ValueError("request too large")
        return json.loads(self.rfile.read(n) or b"{}") if n else {}

    def sse(self, obj):
        try:
            self.wfile.write(b"data: " + json.dumps(obj, ensure_ascii=False).encode("utf-8") + b"\n\n")
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError) as e:
            raise Disconnected() from e

    def watch(self, job):
        """Stream a job's events (replaying what was already written) until it finishes."""
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()
        i = 0
        try:
            while True:
                with job.cond:
                    while i >= len(job.events) and not job.finished:
                        job.cond.wait(timeout=15)
                        if i >= len(job.events) and not job.finished:
                            break  # heartbeat
                    new, i = job.events[i:], len(job.events)
                    finished = job.finished
                if not new and not finished:
                    self.wfile.write(b": ping\n\n")
                    self.wfile.flush()
                for ev in new:
                    self.sse(ev)
                if finished and i >= len(job.events):
                    return
        except (Disconnected, OSError):
            pass  # the browser left; the job keeps writing

    # -- routing
    def do_GET(self):
        path = urlparse(self.path).path
        if not path.startswith("/api/"):
            return self.serve_static(path)
        if not self.authed():
            return self.send_json({"error": "login required"}, 401)
        if path == "/api/status":
            return self.send_json({"state": MODEL["state"], "error": MODEL["error"],
                                   "busy": GEN_LOCK.locked(), "auth": bool(password()), "gpu": MODEL["gpu"],
                                   "model": os.path.basename(CFG["model_path"])})
        if path == "/api/stories":
            return self.send_json(list_stories())
        m = re.match(r"^/api/stories/([^/]+)(/stream)?$", path)
        if m:
            sid = m.group(1)
            if m.group(2):
                job = JOBS.get(sid)
                if not job:
                    return self.send_json({"error": "nothing is being written"}, 404)
                return self.watch(job)
            try:
                story = load_story(sid)
            except KeyError:
                return self.send_json({"error": "not found"}, 404)
            story["job"] = job_status(sid)
            return self.send_json(story)
        return self.send_json({"error": "not found"}, 404)

    def do_DELETE(self):
        if not self.authed():
            return self.send_json({"error": "login required"}, 401)
        m = re.match(r"^/api/stories/([^/]+)$", urlparse(self.path).path)
        if not m:
            return self.send_json({"error": "not found"}, 404)
        sid = m.group(1)
        job = JOBS.get(sid)
        if job:
            job.stop = True
        try:
            with STORY_LOCK:
                os.remove(story_path(sid))
        except (KeyError, FileNotFoundError):
            return self.send_json({"error": "not found"}, 404)
        return self.send_json({"ok": True})

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            body = self.read_json()
        except ValueError as e:
            return self.send_json({"error": str(e)}, 400)

        if path == "/api/login":
            if not password() or hmac.compare_digest(str(body.get("password", "")).encode(), password().encode()):
                cookie = f"{COOKIE}={auth_token()}; Path=/; HttpOnly; SameSite=Lax; Max-Age={COOKIE_MAX_AGE}"
                return self.send_json({"ok": True}, headers=[("Set-Cookie", cookie)])
            time.sleep(1.5)  # slow down guessing
            return self.send_json({"error": "Wrong password"}, 401)
        if path == "/api/logout":
            return self.send_json({"ok": True}, headers=[("Set-Cookie", f"{COOKIE}=; Path=/; Max-Age=0")])

        if not self.authed():
            return self.send_json({"error": "login required"}, 401)

        if path == "/api/stories":
            setup = {k: str(body.get(k, "")).strip()[:4000] for k in ("name", "about", "genre", "premise")}
            if not setup["premise"]:
                return self.send_json({"error": "Tell me what the story is about."}, 400)
            title = str(body.get("title") or setup["premise"]).strip().split("\n")[0][:80]
            story = {"id": uuid.uuid4().hex, "title": title, "created": time.time(), "updated": time.time(),
                     "setup": setup, "notes": "", "plan": "", "turns": []}
            if not body.get("title"):
                story["auto_title"] = title  # replaced by the narrator's title once the plan is written
            with STORY_LOCK:
                save_story(story)
            return self.send_json(story)

        m = re.match(r"^/api/stories/([^/]+)/(turn|retry|undo|update|stop)$", path)
        if not m:
            return self.send_json({"error": "not found"}, 404)
        sid, action = m.groups()

        if action == "stop":
            job = JOBS.get(sid)
            if job:
                job.stop = True
            return self.send_json({"ok": True})

        with STORY_LOCK:
            try:
                story = load_story(sid)
            except KeyError:
                return self.send_json({"error": "not found"}, 404)
            busy = job_status(sid)

            if action == "update":
                for k in ("title", "notes", "plan"):
                    if k in body:
                        story[k] = str(body[k])[:8000]
                save_story(story)
                story["job"] = busy
                return self.send_json(story)

            if busy:
                return self.send_json({"error": "This story is still being written. Wait or press Stop."}, 409)

            turns = story["turns"]
            if action == "undo":
                if turns and turns[-1]["role"] == "narrator":
                    turns.pop()
                if turns and turns[-1]["role"] == "user":
                    turns.pop()
                save_story(story)
                story["job"] = None
                return self.send_json(story)

            if action == "retry":
                if turns and turns[-1]["role"] == "narrator":
                    turns.pop()
            elif action == "turn":
                text = str(body.get("action", "")).strip()[:2000]
                if text:
                    if turns and turns[-1]["role"] == "user":
                        turns.pop()  # replace a dangling action from a stopped/failed scene
                    turns.append({"role": "user", "text": text})
                elif turns and turns[-1]["role"] == "narrator":
                    return self.send_json({"error": "Choose or write an action."}, 400)
            if MODEL["state"] != "ready":
                return self.send_json({"error": f"Model is {MODEL['state']}. {MODEL['error'] or 'Please wait.'}"}, 503)
            save_story(story)  # the chosen action is saved right away
            job = start_job(story)
        return self.watch(job)

    # -- static files (no secrets in here, so served without login)
    def serve_static(self, path):
        if path in ("", "/"):
            path = "/index.html"
        full = os.path.normpath(os.path.join(STATIC_DIR, path.lstrip("/")))
        if not full.startswith(STATIC_DIR) or not os.path.isfile(full):
            full = os.path.join(STATIC_DIR, "index.html")
        with open(full, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", MIME.get(os.path.splitext(full)[1], "application/octet-stream"))
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)


def main():
    threading.Thread(target=load_model, daemon=True).start()
    srv = ThreadingHTTPServer((CFG.get("host", "0.0.0.0"), CFG["port"]), Handler)
    srv.daemon_threads = True
    lock = "password protected" if password() else "NO password set"
    print(f"MyOwnStory running on http://localhost:{CFG['port']}  (listening on {CFG.get('host')}, {lock})", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
