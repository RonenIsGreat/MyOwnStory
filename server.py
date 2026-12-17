"""MyOwnStory - an interactive story server: she writes what she does, the narrator writes what happens.

Talks to a running KoboldCpp app (http://localhost:5001) and serves a small web UI.
Run:  python server.py   (or "start MyOwnStory.bat"). Needs only the Python standard library.

The parts live in mos/: prompts (what the narrator is told), memory (how a story is remembered), events (what she
planned), questions (the small questions both ask the model), people (characters), pictures, store (files), kobold (the
KoboldCpp client) and text (comparing and shortening).
"""
import base64
import contextlib
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import sys
import threading
import time
import traceback
import uuid
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

from mos import events, memory, prompts
from mos.config import CFG, DATA_ROOT, PIC_DIR, STATIC_DIR
from mos.kobold import BACKEND, GEN_LOCK, MODEL, chatml, gpu_first, load_model, wanted
from mos.people import cast_of, clean_cast, fill_one, lib_pic_file, library_delete, library_save, library_view
from mos.pictures import (SCENE_DRAWING, adopt_library_pics, draw_missing_portrait, draw_scene, drop_scene_pic, pic_file,
                          pic_type, set_pic)
from mos.prompts import LENGTHS, TONES
from mos.questions import Interrupted
from mos.store import STORY_LOCK, empty_story, list_stories, load_story, save_story, story_path

# ---------------------------------------------------------------- auth
_SECRET_PATH = os.path.join(DATA_ROOT, "secret.key")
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


# ---------------------------------------------------------------- writing scenes
JOBS = {}
JOBS_LOCK = threading.Lock()
UPKEEP = set()  # story ids with background work on the GPU


def job_status(sid):
    j = JOBS.get(sid)
    return j.status if j and not j.finished else None


def start_job(story):
    with JOBS_LOCK:
        if job_status(story["id"]):
            return None
        job = JOBS[story["id"]] = Job(story)
    job.start()
    return job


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

    def start(self):
        threading.Thread(target=self.run, daemon=True).start()

    def emit(self, ev):
        with self.cond:
            self.events.append(ev)
            self.cond.notify_all()

    def run(self):
        try:
            if GEN_LOCK.locked() and not UPKEEP:
                self.emit({"type": "status", "text": "Waiting for another story to finish writing..."})
            if gpu_first(self.write):
                threading.Thread(target=maintain, args=(self.sid,), daemon=True).start()
            elif self.stop:
                self.emit({"type": "stopped"})
        except (KeyError, Interrupted):
            self.emit({"type": "stopped"})  # the story was deleted, or she pressed Stop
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
        """Runs while holding the GPU. True when a scene was written and saved."""
        stopped = lambda: self.stop  # noqa: E731
        # Memory normally keeps up in the background. Only if she was much faster does it have to catch up here:
        # the scenes not yet in memory must still fit in the prompt, word for word.
        limit = int(CFG.get("recent_tokens", 5500)) * 1.3
        while memory.next_chunk(self.story) and BACKEND.count(
                memory.scenes_text(self.story["turns"][self.story["mem_upto"]:], "me")) > limit:
            self.emit({"type": "status", "text": "The narrator is catching up on the story so far..."})
            self.story = memory.remember(self.sid, self.story, stopped)
        event = events.due(self.story, stopped)
        self.status = "writing"
        raw = ""
        scene = BACKEND.stream(prompts.build_prompt(self.story, event), prompts.reply_tokens(self.story, event),
                               CFG.get("temperature", 1.0), stopped)
        for tok in scene:
            raw += tok
            cut = prompts.enough(self.story, raw, event)
            if cut:
                raw = cut
                break
            self.emit({"type": "token", "text": tok})
        scene.close()
        if self.stop:
            return False
        narration = prompts.clean_scene(raw)
        if not narration:
            self.emit({"type": "error", "text": "The narrator was speechless. Try again."})
            return False
        turn = {"role": "narrator", "narration": narration}
        happened = events.check(event, narration, stopped) if event else False
        if not self.story.get("free_text") and not self.stop:
            self.emit({"type": "status", "text": "Thinking of your options..."})
            view = dict(self.story, turns=self.story["turns"] + [turn])
            turn["choices"] = prompts.make_options(view, stop=stopped)
        with STORY_LOCK:
            story = load_story(self.sid)  # reload: notes, characters or plans may have changed meanwhile
            story["turns"].append(turn)
            if event:
                events.settle(story, event, happened)
            save_story(story)
        self.emit({"type": "done", "turn": turn, "turns": len(story["turns"]), "events": story["events"],
                   "happened": event["text"] if event and happened else None})
        return True


# ---------------------------------------------------------------- background upkeep
def name_story(sid, story):
    """A title from the first scenes, unless she gave one."""
    if not story.get("auto_title") or story["title"] != story["auto_title"] or story.get("named"):
        return
    text = memory.scenes_text(story["turns"][:3], prompts.my_name(story))[:3000]
    user = (f"GENRE: {story['setup'].get('genre')}\nPREMISE: {story['setup'].get('premise')}\n\nFIRST SCENES:\n{text}\n\n"
            "Give this story an evocative title of 2 to 5 words. Write only the title.")
    title = BACKEND.note(chatml("system", "You title novels.") + chatml("user", user) + "<|im_start|>assistant\n", 16,
                         wanted, ["\n"], r'root ::= [A-Z] [^\n":]{3,45}', 0.7)
    if title is None:
        return
    with STORY_LOCK:
        fresh = load_story(sid)
        if fresh["title"] == fresh.get("auto_title"):
            fresh["title"] = fresh["auto_title"] = title.strip(" .'*")[:80] or fresh["title"]
            fresh["named"] = True
            save_story(fresh)


def maintain(sid):
    """While she reads: note down new scenes, keep the story so far short, then draw a missing portrait. Everything
    stops as soon as a scene is requested and goes on after the next one."""
    with GEN_LOCK:
        UPKEEP.add(sid)  # marks the GPU as busy with background work, not with another story
        try:
            story = load_story(sid)
            name_story(sid, story)
            while not wanted() and memory.next_chunk(story):
                story = memory.remember(sid, story)
            memory.fold(sid, story, prompts.window_start(story))
            for _ in range(int(CFG.get("portraits_per_pause", 3))):  # a few faces per pause, never during a scene
                if wanted() or not draw_missing_portrait(sid):
                    break
        except (KeyError, Interrupted):
            pass  # story deleted, or a scene needs the GPU
        except Exception:  # noqa: BLE001
            traceback.print_exc()
        finally:
            UPKEEP.discard(sid)


# ---------------------------------------------------------------- HTTP
MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".ico": "image/x-icon",
        ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json"}


class ApiError(Exception):
    """Shown to her as the reason something didn't work."""

    def __init__(self, status, text):
        super().__init__(text)
        self.status = status


def need_model():
    if MODEL["state"] != "ready":
        raise ApiError(503, f"The narrator isn't connected yet. {MODEL['error'] or 'Please wait.'}")


def new_story(body):
    setup = {k: str(body.get(k, "")).strip()[:4000] for k in ("name", "about", "genre", "premise", "world")}
    if not setup["premise"]:
        raise ApiError(400, "Tell me what the story is about.")
    setup["theme"] = re.sub(r"[^a-z]", "", str(body.get("theme", "romance")))[:20] or "romance"
    setup["tone"] = body.get("tone") if body.get("tone") in TONES else "soft"
    setup["length"] = body.get("length") if body.get("length") in LENGTHS else "short"
    title = setup["premise"].split("\n")[0][:80]  # auto_title: replaced by the narrator's after the first scene
    story = dict(empty_story(), id=uuid.uuid4().hex, title=title, auto_title=title, created=time.time(), setup=setup,
                 cast=clean_cast(body.get("cast")), free_text=bool(body.get("free_text", True)))
    with STORY_LOCK:
        adopt_library_pics(story, body.get("cast"))
        save_story(story)
    return story


def update_story(story, body):
    """Her changes to the title, her wishes, the settings or the characters."""
    for k in ("title", "notes"):
        if k in body:
            story[k] = str(body[k])[:4000]
    if "free_text" in body:
        story["free_text"] = bool(body["free_text"])
    if body.get("tone") in TONES:
        story["setup"]["tone"] = body["tone"]
    if body.get("length") in LENGTHS:
        story["setup"]["length"] = body["length"]
    if "cast" in body:
        old = cast_of(story)
        story["cast"] = clean_cast(body["cast"], old, begun=bool(story["turns"]))
        shown = body.get("shown") or [c["id"] for c in old]  # the story may have added someone while she was editing
        story["cast"] += [c for c in old if c["id"] not in shown]
        adopt_library_pics(story, body["cast"])
        kept = {c["id"] for c in story["cast"]}
        for c in old:  # a removed character is gone for good: picture, facts, and the story won't add them again
            if c["id"] not in kept:
                story["not_cast"] += c["name"].split()
                gone = memory.facts_about(story, c["name"])
                story["facts"] = [f for f in story["facts"] if f not in gone]
                try:
                    os.remove(pic_file(story["id"], c["id"]))
                except (KeyError, OSError):
                    pass


def take_back(story, also_action):
    """Remove the newest scene, and with also_action what she wrote before it, with everything learned from them."""
    turns = story["turns"]
    if turns and turns[-1]["role"] == "narrator":
        drop_scene_pic(story["id"], turns.pop())
    if also_action and turns and turns[-1]["role"] == "user":
        turns.pop()
    memory.rewind(story)
    events.rewind(story)


def add_action(story, text):
    turns = story["turns"]
    if text:
        if turns and turns[-1]["role"] == "user":
            turns.pop()  # replace a dangling action from a stopped/failed scene
        turns.append({"role": "user", "text": text})
    elif turns and turns[-1]["role"] == "narrator":
        raise ApiError(400, "Choose or write an action.")


def other_choices(sid):
    """Four options for the newest scene, unlike the ones she has already seen."""
    need_model()
    if job_status(sid):
        raise ApiError(409, "The narrator is busy. Try again in a moment.")
    story = load_story(sid)
    last = story["turns"][-1] if story["turns"] else None
    if not last or last["role"] != "narrator":
        raise ApiError(400, "There is no scene yet.")
    seen = list(dict.fromkeys((last.get("seen_choices") or []) + (last.get("choices") or [])))
    choices = gpu_first(lambda: prompts.make_options(story, seen))
    if len(choices) < 4:  # too much like the earlier ones
        choices = (choices + gpu_first(lambda: prompts.make_options(story, seen + choices, 1.2)))[:4]
    if len(choices) < 2:
        raise ApiError(502, "The narrator is out of new ideas for this moment. Try writing your own.")
    with STORY_LOCK:
        story = load_story(sid)
        if story["turns"] and story["turns"][-1].get("narration") == last["narration"]:
            story["turns"][-1].update(choices=choices, seen_choices=(seen + choices)[-40:])
            save_story(story)
    return {"choices": choices}


def save_picture(sid, body):
    """Set her own picture for someone ("me" or a character id), or remove it (a new one is drawn later)."""
    data = None
    if body.get("data"):
        try:
            data = base64.b64decode(str(body["data"]).split(",", 1)[-1], validate=False)
        except ValueError:
            raise ApiError(400, "That picture couldn't be read.") from None
        if not pic_type(data) or len(data) > 3_000_000:
            raise ApiError(400, "Please choose a JPEG, PNG or WebP picture under 3 MB.")
    with STORY_LOCK:
        story = load_story(sid)
        set_pic(story, str(body.get("who", "")), data)
        save_story(story)
    return dict(story, job=job_status(sid))


def scene_picture(sid, body):
    """Draw a picture of one scene (or with remove: true, delete it)."""
    story = load_story(sid)
    i = int(body.get("i", -1))
    if not 0 <= i < len(story["turns"]) or story["turns"][i]["role"] != "narrator":
        raise ApiError(400, "There is no scene there.")
    if body.get("remove"):
        with STORY_LOCK:
            story = load_story(sid)
            drop_scene_pic(sid, story["turns"][i])
            save_story(story)
        return {"pic": None}
    need_model()
    if not BACKEND.can_draw():
        raise ApiError(400, "KoboldCpp has no image model loaded, so it can't draw.")
    if (sid, i) in SCENE_DRAWING:
        raise ApiError(409, "This scene is already being drawn.")
    SCENE_DRAWING.add((sid, i))
    try:
        return {"pic": gpu_first(lambda: draw_scene(sid, i))}
    finally:
        SCENE_DRAWING.discard((sid, i))


def delete_story(sid):
    if sid in JOBS:
        JOBS[sid].stop = True
    with STORY_LOCK:
        os.remove(story_path(sid))
    shutil.rmtree(os.path.join(PIC_DIR, sid), ignore_errors=True)
    return {"ok": True}


class Handler(BaseHTTPRequestHandler):
    server_version = "MyOwnStory/3.0"

    def log_message(self, fmt, *args):
        if "/api/status" not in str(args[0] if args else ""):
            sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    # -- helpers
    def authed(self):
        if not password():
            return True
        c = SimpleCookie(self.headers.get("Cookie", ""))
        return COOKIE in c and hmac.compare_digest(c[COOKIE].value, auth_token())

    def send_bytes(self, data, mime, cache, status=200, headers=()):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", cache)
        for k, v in headers:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def send_json(self, obj, status=200, headers=()):
        self.send_bytes(json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8",
                        "no-store", status, headers)

    def read_json(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > (4_000_000 if self.path.endswith("/pic") else 200_000):
            raise ValueError("That's too large.")
        body = json.loads(self.rfile.read(n) or b"{}") if n else {}
        return body if isinstance(body, dict) else {}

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
                    if i >= len(job.events) and not job.finished:
                        job.cond.wait(timeout=15)
                    new, finished = job.events[i:], job.finished
                i += len(new)
                for ev in new:
                    self.wfile.write(b"data: " + json.dumps(ev, ensure_ascii=False).encode("utf-8") + b"\n\n")
                if finished:
                    return
                if not new:
                    self.wfile.write(b": ping\n\n")
                self.wfile.flush()
        except OSError:
            pass  # the browser left; the job keeps writing

    # -- routing
    def answer(self, route):
        """Run a route (path, body) -> what to send as JSON, or None if it answered by itself."""
        path = urlparse(self.path).path
        try:
            body = self.read_json() if self.command == "POST" else {}
            if path not in ("/api/login", "/api/logout") and not self.authed():
                raise ApiError(401, "login required")
            out = route(path, body)
            if out is not None:
                self.send_json(out)
        except ApiError as e:
            self.send_json({"error": str(e)}, e.status)
        except (KeyError, FileNotFoundError) as e:
            self.log_message("not found: %r", e)
            self.send_json({"error": "That's no longer there."}, 404)
        except (ValueError, TypeError) as e:
            self.send_json({"error": str(e)}, 400)
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            with contextlib.suppress(OSError):  # the browser may have left
                self.send_json({"error": f"That didn't work: {e}"}, 502)

    def do_GET(self):
        path = urlparse(self.path).path
        if not path.startswith("/api/"):
            return self.serve_static(path)
        self.answer(self.get)

    def do_POST(self):
        self.answer(self.post)

    def do_DELETE(self):
        self.answer(self.delete)

    def get(self, path, _body):
        if path == "/api/status":
            return {"state": MODEL["state"], "error": MODEL["error"], "auth": bool(password()), "model": MODEL["name"],
                    "draw": MODEL["state"] == "ready" and BACKEND.can_draw()}
        if path == "/api/stories":
            return list_stories(job_status)
        if path == "/api/library":
            return library_view()
        if m := re.match(r"^/api/stories/([^/]+)/pic/([^/]+)$", path):
            return self.send_pic(pic_file(*m.groups()))
        if m := re.match(r"^/api/library/([^/]+)/pic$", path):
            return self.send_pic(lib_pic_file(m.group(1)))
        if m := re.match(r"^/api/stories/([^/]+)/stream$", path):
            return self.watch(JOBS[m.group(1)])
        if m := re.match(r"^/api/stories/([^/]+)$", path):
            return dict(load_story(m.group(1)), job=job_status(m.group(1)))
        raise KeyError(path)

    def delete(self, path, _body):
        if m := re.match(r"^/api/library/([^/]+)$", path):
            library_delete(m.group(1))
            return library_view()
        if m := re.match(r"^/api/stories/([^/]+)$", path):
            return delete_story(m.group(1))
        raise KeyError(path)

    def post(self, path, body):
        if path == "/api/login":
            if password() and not hmac.compare_digest(str(body.get("password", "")).encode(), password().encode()):
                time.sleep(1.5)  # slow down guessing
                raise ApiError(401, "Wrong password")
            cookie = f"{COOKIE}={auth_token()}; Path=/; HttpOnly; SameSite=Lax; Max-Age={COOKIE_MAX_AGE}"
            return self.send_json({"ok": True}, headers=[("Set-Cookie", cookie)])
        if path == "/api/logout":
            return self.send_json({"ok": True}, headers=[("Set-Cookie", f"{COOKIE}=; Path=/; Max-Age=0")])
        if path == "/api/stories":
            return new_story(body)
        if path == "/api/library":
            library_save(body, pic_file)
            return library_view()
        if path == "/api/fillcard":  # a whole character card from her one-line idea
            need_model()
            return gpu_first(lambda: fill_one(body, prompts.setup_text))
        m = re.match(r"^/api/stories/([^/]+)/(\w+)$", path)
        if not m:
            raise KeyError(path)
        sid, action = m.groups()
        if action == "pic":
            return save_picture(sid, body)
        if action == "scenepic":
            return scene_picture(sid, body)
        if action == "choices":
            return other_choices(sid)
        if action == "stop":
            if sid in JOBS:
                JOBS[sid].stop = True
            return {"ok": True}
        return self.change_story(sid, action, body)

    def change_story(self, sid, action, body):
        with STORY_LOCK:
            story = load_story(sid)
            if action == "update":
                update_story(story, body)
            elif action == "memory":  # her corrections to what is remembered
                memory.edit(story, body.get("op"), body.get("kind"), str(body.get("id", "")), body.get("text"))
            elif action == "events":  # what she plans
                events.apply(story, body)
            elif action in ("undo", "turn", "retry"):
                if job_status(sid):
                    raise ApiError(409, "This story is still being written. Wait or press Stop.")
                if action != "undo":
                    need_model()
                if action == "turn":
                    add_action(story, str(body.get("action", "")).strip()[:2000])
                else:
                    take_back(story, also_action=action == "undo")
            else:
                raise KeyError(action)
            save_story(story)  # what she wrote is saved right away
            if action not in ("turn", "retry"):
                return dict(story, job=job_status(sid))
            job = start_job(story)
        return self.watch(job)

    def send_pic(self, path):
        with open(path, "rb") as f:
            data = f.read()
        self.send_bytes(data, pic_type(data) or "application/octet-stream", "private, max-age=31536000")  # asked with ?v=

    def serve_static(self, path):
        """The page itself: no secrets in here, so no login needed."""
        full = os.path.normpath(os.path.join(STATIC_DIR, path.lstrip("/") or "index.html"))
        if not full.startswith(STATIC_DIR + os.sep) or not os.path.isfile(full):
            full = os.path.join(STATIC_DIR, "index.html")
        with open(full, "rb") as f:
            self.send_bytes(f.read(), MIME.get(os.path.splitext(full)[1], "application/octet-stream"), "no-cache")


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
