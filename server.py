"""MyOwnStory - an interactive story server: she writes what she does, the narrator writes what happens.

Runs the narrator's model itself (llama-cpp-python, in .venv), or uses narrator.py on another computer, and serves a small web UI.
Run:  .venv/Scripts/python server.py   (or "start MyOwnStory.bat").

The parts live in mos/: turns (what she wrote, and the versions of a scene), prompts (what the narrator is told), memory
(how a story is remembered), events (what she planned), questions (the small questions both ask the model), people
(characters), pictures, store (files), llm (the model and whose turn it is on the GPU) and text (comparing and shortening).
"""
import base64
import contextlib
import copy
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import signal
import sys
import threading
import time
import traceback
import uuid
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from mos import cafe, energy, events, memory, prompts, turns
from mos.config import CFG, DATA_ROOT, PIC_DIR, STATIC_DIR
from mos import llm
from mos.llm import (BACKEND, GEN_LOCK, MODEL, NarratorOff, chatml, gpu_first, look_again, model_list, model_of, models,
                     narrator_off, setting, turn_off, turn_on, wanted)
from mos.people import clean_cast, fill_one, lib_pic_file, library_delete, library_pic, library_save, library_view, named_in
from mos.pictures import (SCENE_DRAWING, adopt_library_pics, copy_pics, draw_missing_portrait, draw_scene, drop_scene_pic,
                          drop_turn_pics, pic_file, pic_type, set_pic)
from mos.prompts import LENGTHS, TONES
from mos.questions import Interrupted
from mos.store import STORY_LOCK, empty_story, list_stories, load_story, new_id, player, save_story, scene_count, story_path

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


def admin_password():
    """A second password (admin_password in config.local.json): it sees the test panel and plays stories for free."""
    return str(CFG.get("admin_password") or "")


def admin_token():
    return hmac.new(_SECRET, ("admin\0" + admin_password()).encode("utf-8"), hashlib.sha256).hexdigest()


REQUEST = threading.local()  # who sent the request this thread is answering (REQUEST.admin)


# ---------------------------------------------------------------- writing scenes
JOBS = {}
JOBS_LOCK = threading.Lock()
UPKEEP = set()  # story ids with background work on the GPU
CLOSING = threading.Event()  # the app is about to stop (an update, say): no new scenes


def job_status(sid):
    j = JOBS.get(sid)
    return j.status if j and not j.finished else None


def for_page(story):
    """A story as the page gets it: with what is being written right now."""
    j = JOBS.get(story["id"])
    return dict(story, job=job_status(story["id"]), rewriting=bool(j and not j.finished and j.hint is not None))


def start_job(story, hint=None, receipt=None):
    with JOBS_LOCK:
        if job_status(story["id"]):
            return None
        job = JOBS[story["id"]] = Job(story, hint, receipt)
    job.start()
    return job


class Job:
    """Writes one scene for one story in a background thread.

    The browser only *watches* a job, so leaving the page or switching to another
    story does not stop the writing. Jobs run one at a time on the GPU.

    hint: None for a new scene. Otherwise the newest scene is rewritten, with the change she asks for ("" for just
    another version). The old one stays in the story until the new one is there.

    receipt: the energy it cost. It comes back if no scene is written, unless she stopped it after it had begun.
    """

    def __init__(self, story, hint=None, receipt=None):
        self.sid = story["id"]
        self.hint = hint
        self.receipt = receipt
        self.wrote = self.done = False
        self.old_scene = None
        self.story = self.before_scene(story)
        self.events = []
        self.status = "queued"
        self.finished = False
        self.stop = False
        self.cond = threading.Condition()

    def before_scene(self, story):
        """The story up to the scene that is going to be written."""
        if self.hint is not None:
            old = story["turns"].pop()
            self.old_scene = old["narration"]
            events.rewind(story)
            story = turns.as_played(story, old)
        return story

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
                self.done = True
                threading.Thread(target=maintain, args=(self.sid,), daemon=True).start()
            elif self.stop:
                self.emit({"type": "stopped"})
        except (KeyError, Interrupted):
            self.emit({"type": "stopped"})  # the story was deleted, or she pressed Stop
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            self.emit({"type": "error", "text": str(e)})
        finally:
            if not self.done and not (self.stop and self.wrote):
                energy.refund(self.receipt)
            with self.cond:
                self.finished = True
                self.cond.notify_all()
            with JOBS_LOCK:
                if JOBS.get(self.sid) is self:
                    del JOBS[self.sid]

    def write(self):
        """Runs while holding the GPU. True when a scene was written and saved."""
        stopped = lambda: self.stop  # noqa: E731
        key = model_of(self.story)
        if key != BACKEND.key:
            self.emit({"type": "status", "text": f"Waking up {models()[key].get('name') or key}..."})
            BACKEND.use(key)
        # Normally done in the background, before it is needed: the older scenes are summed up when the story gets too long.
        while prompts.chat_size(self.story) > prompts.chat_room(self.story) and memory.next_chunk(self.story, prompts.chat_keep(self.story)):
            self.emit({"type": "status", "text": "The narrator is catching up on the story so far..."})
            self.story = self.before_scene(memory.compact(self.sid, self.story, prompts.chat_keep(self.story), stopped))
        event = events.due(self.story, stopped)
        self.status = "writing"
        raw = ""
        room = prompts.room_for(self.story, event, self.hint or "")
        rewrite = (self.hint, self.old_scene) if self.hint else None
        scene = BACKEND.stream(prompts.build_prompt(self.story, event, rewrite=rewrite),
                               prompts.reply_tokens(self.story, room), setting("temperature", 1.0), stopped,
                               what=f"{'rewrite' if rewrite else 'scene'} for {self.sid[:8]}")
        for tok in scene:
            raw += tok
            cut = prompts.enough(self.story, raw, room)
            if cut:
                raw = cut
                break
            self.wrote = True
            self.emit({"type": "token", "text": tok})
        scene.close()
        if self.stop:
            return False
        narration = prompts.clean_scene(raw)
        if not narration:
            self.emit({"type": "error", "text": "The narrator was speechless. Try again."})
            return False
        turn = {"role": "narrator", "narration": narration}
        if self.hint:
            turn["hint"] = self.hint
        happened = events.check(event, narration, stopped) if event else False
        if happened:
            turn["event"] = event["id"]
        if not self.story.get("free_text") and not self.stop:
            self.emit({"type": "status", "text": "Thinking of your options..."})
            view = dict(load_story(self.sid), turns=self.story["turns"] + [turn])  # for whom she plays now
            turn["choices"] = prompts.make_options(view, stop=stopped)
        with STORY_LOCK:
            story = load_story(self.sid)  # reload: notes, characters or plans may have changed meanwhile
            if self.hint is None:
                story["turns"].append(turn)
            else:
                events.rewind(story, len(story["turns"]) - 1)
                for old in turns.add_version(story["turns"][-1], turn):
                    drop_scene_pic(self.sid, old)
            if event:
                events.settle(story, event, happened)
            for c in story["cast"]:
                if c.get("introduce") and named_in(c["name"], narration):
                    c.pop("introduce")  # a character she added has now appeared
            save_story(story)
        self.emit({"type": "done", "turn": story["turns"][-1], "turns": len(story["turns"]), "events": story["events"],
                   "rewritten": self.hint is not None,
                   "happened": event["text"] if event and happened else None})
        return True


# ---------------------------------------------------------------- background upkeep
def name_story(sid, story):
    """A title from the first scenes, unless she gave one."""
    if not story.get("auto_title") or story["title"] != story["auto_title"] or story.get("named"):
        return
    text = turns.scenes_text(story["turns"][:3], prompts.my_name(story))[:3000]
    user = (f"GENRE: {story['setup'].get('genre')}\nPREMISE: {story['setup'].get('premise')}\n\nFIRST SCENES:\n{text}\n\n"
            "Give this story an evocative title of 2 to 5 words. Write only the title.")
    title = BACKEND.note(chatml("system", "You title novels.") + chatml("user", user) + "<|im_start|>assistant\n", 16,
                         wanted, ["\n"], r'root ::= [A-Z] [^\n":]{3,45}', 0.7, what="story title")
    if title is None:
        return
    with STORY_LOCK:
        fresh = load_story(sid)
        if fresh["title"] == fresh.get("auto_title"):
            fresh["title"] = fresh["auto_title"] = title.strip(" .'*")[:80] or fresh["title"]
            fresh["named"] = True
            save_story(fresh)


def maintain(sid):
    """While she reads: sum up the older scenes if the story gets too long to read whole, then draw a missing portrait. Everything
    stops as soon as a scene is requested and goes on after the next one."""
    if narrator_off():
        return
    with GEN_LOCK:
        UPKEEP.add(sid)  # marks the GPU as busy with background work, not with another story
        try:
            story = load_story(sid)
            name_story(sid, story)
            if prompts.chat_size(story) > 0.9 * prompts.chat_room(story):
                keep = prompts.chat_keep(story)
                while not wanted() and memory.next_chunk(story, keep):
                    story = memory.compact(sid, story, keep)
            for _ in range(int(CFG.get("portraits_per_pause", 3))):  # a few faces per pause, never during a scene
                if wanted() or not draw_missing_portrait(sid):
                    break
        except (KeyError, Interrupted, NarratorOff):
            pass  # story deleted, a scene needs the GPU, or the narrator was switched off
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

    def __init__(self, status, text, extra=None):
        super().__init__(text)
        self.status = status
        self.extra = extra or {}


def pay(key, what, extra=0):
    """Take what an action costs (key in energy.COSTS, plus extra). A receipt, to refund if it doesn't work.
    The admin pays nothing (no receipt)."""
    if getattr(REQUEST, "admin", False):
        return None
    try:
        return energy.spend(energy.cost(key) + extra, what)
    except energy.NoEnergy as e:
        raise ApiError(402, str(e), {"energy": energy.view()}) from None


@contextlib.contextmanager
def paid(key, what):
    """Pay for something that happens right here; the energy comes back if it fails."""
    receipt = pay(key, what)
    try:
        yield
    except BaseException:
        energy.refund(receipt)
        raise


def scene_cost(story, rewrite):
    """What writing (or rewriting) a scene costs, with the suggested options if they come after every scene."""
    key = "rewrite" if rewrite else "scene_" + (story["setup"].get("length") if story["setup"].get("length") in LENGTHS else "short")
    options = 0 if story.get("free_text") else energy.cost("options")
    what = ("Rewrite" if rewrite else "Scene") + (" + options" if options else "")
    return key, what, options


def card_model(body):
    """The model that writes a character card: the story's, or the one chosen on the new-story screen."""
    try:
        return model_of(load_story(str(body["sid"])) if body.get("sid") else {"setup": {"model": body.get("model")}})
    except KeyError:
        return model_of(None)


def need_model():
    if CLOSING.is_set():
        raise ApiError(503, "The app is being updated. Try again in a minute.", {"later": True})
    look_again()
    if off := narrator_off():
        raise ApiError(503, ("The narrator isn't connected" if off.get("away") else "The narrator is resting")
                       + (f": {off['text']}" if off["text"] else "") + ("." if off.get("away") else ". Back soon!"),
                       {"off": off})
    if MODEL["state"] == "error" and not models():  # otherwise it loads when needed (a failed load is tried again)
        raise ApiError(503, f"The narrator can't start. {MODEL['error'] or ''}".strip())


def clean_look(v):
    """How the page looks for this story (the page knows the themes), or "" to follow her general choice or the genre."""
    return re.sub(r"[^a-z]", "", str(v or ""))[:20]


MOST_PREMISE = 12000  # letters, about 3000 tokens; the page warns her (PREMISE_MAX)


def new_story(body):
    setup = {k: str(body.get(k, "")).replace("\r", "").strip() for k in ("genre", "premise", "world")}
    setup.update(genre=setup["genre"][:4000], world=setup["world"][:4000])
    if not setup["premise"]:
        raise ApiError(400, "Tell me what the story is about.")
    if len(setup["premise"]) > MOST_PREMISE:  # never cut it silently
        raise ApiError(400, f"What your story is about is too long: {len(setup['premise'])} letters, and {MOST_PREMISE} fit. "
                            "Move the descriptions of people to their character cards.")
    setup["theme"] = re.sub(r"[^a-z]", "", str(body.get("theme", "romance")))[:20] or "romance"
    setup["look"] = clean_look(body.get("look"))
    setup["tone"] = body.get("tone") if body.get("tone") in TONES else "soft"
    setup["length"] = body.get("length") if body.get("length") in LENGTHS else "short"
    setup["model"] = model_of({"setup": {"model": body.get("model")}})
    title = setup["premise"].split("\n")[0][:80]  # auto_title: replaced by the narrator's after the first scene
    cast, me = clean_cast(body.get("cast"))
    if not me:
        me = new_id()
        cast.insert(0, {"id": me, "name": "", "persona": ""})
    story = dict(empty_story(), id=uuid.uuid4().hex, title=title, auto_title=title, created=time.time(), setup=setup,
                 cast=cast, me=me, free_text=bool(body.get("free_text", True)))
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
    if body.get("model") in models():
        story["setup"]["model"] = body["model"]
    if "look" in body:
        story["setup"]["look"] = clean_look(body["look"])
    if "cast" in body:
        old, mine = story["cast"], player(story)
        story["cast"], me = clean_cast(body["cast"], old, begun=bool(story["turns"]))
        told = "\n".join(t.get("narration") or t.get("text") or "" for t in story["turns"])
        for c in story["cast"]:
            if c.get("introduce") and named_in(c["name"], told):
                c.pop("introduce")  # already in the story, only without a card: no second entrance
        if not any(c["id"] == mine["id"] for c in story["cast"]):
            if me and any(isinstance(c, dict) and c.get("id") == mine["id"] for c in body["cast"]):
                raise ApiError(400, "Give the character you played until now a name first.")
            if not me:
                me = mine["id"]
                story["cast"].insert(0, mine)
        if me and me != mine["id"]:
            if job_status(story["id"]):
                raise ApiError(409, "Wait until the scene is written, then switch to another character.")
            turns.switch_player(dict(story, cast=old), me)
            story["me"] = me
        names = {c["id"]: c["name"] for c in story["cast"] if c["name"]}
        for t in story["turns"]:
            if t.get("as"):
                t["as"]["name"] = names.get(t["as"]["id"], t["as"]["name"])
        shown = body.get("shown") or [c["id"] for c in old]  # the story may have added someone while she was editing
        here = {c["id"] for c in story["cast"]}
        story["cast"] += [c for c in old if c["id"] not in shown and c["id"] not in here]
        adopt_library_pics(story, body["cast"])
        kept = {c["id"] for c in story["cast"]}
        for c in old:  # a removed character is gone for good, with their picture
            if c["id"] not in kept:
                try:
                    os.remove(pic_file(story["id"], c["id"]))
                except (KeyError, OSError):
                    pass


def undo(story):
    """Remove the newest scene and what she wrote before it, with everything learned from them."""
    said = story["turns"]
    if said and said[-1]["role"] == "narrator":
        drop_turn_pics(story["id"], said.pop())
    if said and said[-1]["role"] == "user":
        said.pop()
    memory.rewind(story)
    events.rewind(story)


def add_action(story, text, kind):
    """Her turn. "go" lets the story go on without her. No text: write the scene that was stopped or failed."""
    said = story["turns"]
    scene_last = bool(said) and said[-1]["role"] == "narrator"
    if kind == "go":
        if scene_last:
            said.append({"role": "user", "text": "", "kind": "go"})
    elif text:
        if said and not scene_last:
            said.pop()  # replace a dangling action from a stopped/failed scene
        said.append({"role": "user", "text": text, "kind": kind})
    elif scene_last:
        raise ApiError(400, "Choose or write an action.")


def rewrite_hint(story, body):
    """What she wants different about the newest scene, or None if there is no scene yet to rewrite."""
    if not story["turns"] or story["turns"][-1]["role"] != "narrator":
        return None
    memory.rewind(story, len(story["turns"]) - 1)
    return " ".join(str(body.get("hint") or "").split())[:500]


def edit_turn(story, i, text):
    """She corrects the text of a scene, or of something she wrote."""
    if not 0 <= i < len(story["turns"]):
        raise KeyError(i)
    text = re.sub(r"\n{3,}", "\n\n", text.replace("\r", "")).strip()[:20000]
    if not text:
        raise ApiError(400, "It can't be empty. To remove a scene, use Undo.")
    turn = story["turns"][i]
    turn["narration" if turn["role"] == "narrator" else "text"] = text
    memory.changed(story, i)


def show_version(story, v):
    """Go to another version of the newest scene. What happened only in the one she leaves, didn't."""
    turn = story["turns"][-1] if story["turns"] else None
    if not turn or turn["role"] != "narrator":
        raise ApiError(400, "There is no scene to change.")
    turns.pick_version(turn, v)
    before = len(story["turns"]) - 1
    memory.rewind(story, before)
    events.rewind(story, before)
    events.happened_in(story, turn.get("event"))


def branch_story(sid, body):
    """ "What if": a copy of the story up to scene i, to take somewhere else. The original stays as it is."""
    with STORY_LOCK:
        old = load_story(sid)
        i = int(body.get("i", -1))
        if not 0 <= i < len(old["turns"]) or old["turns"][i]["role"] != "narrator":
            raise ApiError(400, "There is no scene there.")
        story = copy.deepcopy(old)
        story["turns"] = story["turns"][: i + 1]
        title = " ".join(str(body.get("title") or "").split())[:80] or f"{old['title'][:68]} (what if)"
        story.update(id=uuid.uuid4().hex, title=title, created=time.time(),
                     branch_of={"id": sid, "title": old["title"], "scene": scene_count(story)})
        then = turns.played_by(story, story["turns"][i])
        if any(c["id"] == then for c in story["cast"]):
            story["me"] = then  # she plays on as whom she was in that scene
        story.pop("auto_title", None)  # this title is hers: the narrator doesn't replace it
        memory.rewind(story)
        events.branch(story)
        copy_pics(story, sid)
        save_story(story)
    return story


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
    with paid("options", "💡 Options"):
        choices = gpu_first(lambda: prompts.make_options(story, seen), model_of(story))
        if len(choices) < 4:  # too much like the earlier ones
            choices = (choices + gpu_first(lambda: prompts.make_options(story, seen + choices, 1.2), model_of(story)))[:4]
        if len(choices) < 2:
            raise ApiError(502, "The narrator is out of new ideas for this moment. Try writing your own.")
    with STORY_LOCK:
        story = load_story(sid)
        if story["turns"] and story["turns"][-1].get("narration") == last["narration"]:
            story["turns"][-1].update(choices=choices, seen_choices=(seen + choices)[-40:])
            save_story(story)
    return {"choices": choices}


def sent_picture(body):
    """The picture in a request, or None when she removes it."""
    if not body.get("data"):
        return None
    try:
        data = base64.b64decode(str(body["data"]).split(",", 1)[-1], validate=False)
    except ValueError:
        raise ApiError(400, "That picture couldn't be read.") from None
    if not pic_type(data) or len(data) > 3_000_000:
        raise ApiError(400, "Please choose a JPEG, PNG or WebP picture under 3 MB.")
    return data


def save_picture(sid, body):
    """Set her own picture for a character, or remove it (a new one is drawn later)."""
    data = sent_picture(body)
    with STORY_LOCK:
        story = load_story(sid)
        set_pic(story, str(body.get("who", "")), data)
        save_story(story)
    return for_page(story)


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
        raise ApiError(400, "There is no image server running (image_url), so pictures can't be drawn.")
    if (sid, i) in SCENE_DRAWING:
        raise ApiError(409, "This scene is already being drawn.")
    receipt = pay("picture", "🖼 Picture")
    SCENE_DRAWING.add((sid, i))
    try:
        return {"pic": gpu_first(lambda: draw_scene(sid, i))}
    except BaseException:
        energy.refund(receipt)
        raise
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
    def cookie(self):
        c = SimpleCookie(self.headers.get("Cookie", ""))
        return c[COOKIE].value if COOKIE in c else ""

    def is_admin(self):
        return bool(admin_password()) and hmac.compare_digest(self.cookie().encode(), admin_token().encode())

    def authed(self):
        if not password() or self.is_admin():
            return True
        return hmac.compare_digest(self.cookie().encode(), auth_token().encode())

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
            REQUEST.admin = self.is_admin()
            out = route(path, body)
            if out is not None:
                self.send_json(out)
        except ApiError as e:
            self.send_json({"error": str(e), **e.extra}, e.status)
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
        if m := re.match(r"^/api/energy/sync/([\w-]+)$", path):
            return self.sync_steps(m.group(1))
        if not path.startswith("/api/"):
            return self.serve_static(path)
        self.answer(self.get)

    def do_POST(self):
        if m := re.match(r"^/api/energy/sync/([\w-]+)$", urlparse(self.path).path):
            return self.sync_steps(m.group(1))
        self.answer(self.post)

    def do_DELETE(self):
        self.answer(self.delete)

    def get(self, path, _body):
        if path == "/api/status":
            return {"state": MODEL["state"], "error": MODEL["error"], "auth": bool(password()), "admin": self.is_admin(), "model": MODEL["name"],
                    "loaded": MODEL["key"], "switching": MODEL.get("switching"), "models": model_list(),
                    "draw": MODEL["state"] in ("ready", "asleep", "loading") and BACKEND.can_draw(), "off": narrator_off(),
                    "remote": BACKEND.remote}
        if path == "/api/stories":
            return list_stories(job_status)
        if path == "/api/library":
            return library_view()
        if path == "/api/energy":
            return dict(energy.view(), admin=self.is_admin(), plays_free=self.is_admin())
        if path == "/api/energy/history":
            return energy.history()
        if path == "/api/energy/log":
            return energy.full_log()
        if path == "/api/cafe/album":
            return {"pages": cafe.album_pages()}
        if path == "/api/cafe":
            try:
                return cafe.view()
            except cafe.CafeError as e:  # her café file can't be read just now: say so, never start a new one
                raise ApiError(503, str(e)) from None
        if m := re.match(r"^/api/stories/([^/]+)/pic/([^/]+)$", path):
            return self.send_pic(pic_file(*m.groups()))
        if m := re.match(r"^/api/library/([^/]+)/pic$", path):
            return self.send_pic(lib_pic_file(m.group(1)))
        if m := re.match(r"^/api/stories/([^/]+)/stream$", path):
            return self.watch(JOBS[m.group(1)])
        if m := re.match(r"^/api/stories/([^/]+)$", path):
            story = load_story(m.group(1))
            if "open=1" in urlparse(self.path).query:  # she opened it (not a check for new pictures)
                llm.warm(model_of(story))  # wake the narrator now, so the first scene doesn't wait
            return for_page(story)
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
            given = str(body.get("password", "")).encode()
            if admin_password() and hmac.compare_digest(given, admin_password().encode()):
                token = admin_token()
            elif not password() or hmac.compare_digest(given, password().encode()):
                token = auth_token()
            else:
                time.sleep(1.5)  # slow down guessing
                raise ApiError(401, "Wrong password")
            cookie = f"{COOKIE}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={COOKIE_MAX_AGE}"
            return self.send_json({"ok": True}, headers=[("Set-Cookie", cookie)])
        if path == "/api/logout":
            return self.send_json({"ok": True}, headers=[("Set-Cookie", f"{COOKIE}=; Path=/; Max-Age=0")])
        if path == "/api/narrator":  # the admin switches the narrator off (to play a game, say) or on
            if not self.is_admin():
                raise ApiError(403, "Only the admin can switch the narrator off and on.")
            if body.get("on"):
                turn_on()
            elif not narrator_off():
                with JOBS_LOCK:
                    for job in JOBS.values():
                        job.stop = True  # a scene being written stops (and gives its energy back)
                turn_off(str(body.get("text") or ""))
            return {"off": narrator_off(), "state": MODEL["state"]}
        if path == "/api/stories":
            return new_story(body)
        if path == "/api/library":
            saved = library_save(body, pic_file)
            return dict(library_view(), id=saved["id"])
        if m := re.match(r"^/api/library/([^/]+)/pic$", path):
            library_pic(m.group(1), sent_picture(body))
            return library_view()
        if path == "/api/fillcard":  # a whole character card from her one-line idea
            need_model()
            with paid("card", "✨ Character card"):
                return gpu_first(lambda: fill_one(body, prompts.setup_text), card_model(body))
        if path == "/api/energy/charge":  # her ⚡ Charge up button: a one-time code for the Shortcut's address
            return {"code": energy.new_code()}
        if path == "/api/energy/test":
            if not self.is_admin():  # the 🔧 test section: only for the admin
                raise ApiError(403, "Only the admin can use the energy test section.")
            out = energy.test_op(body)
            return dict(energy.view(), admin=True, plays_free=self.is_admin(), walked=out)
        if m := re.match(r"^/api/cafe/(\w+)$", path):
            if m.group(1) not in cafe.ACTIONS:
                raise KeyError(path)
            try:
                out = cafe.act(m.group(1), body) or {}
            except cafe.CafeError as e:
                raise ApiError(400, str(e)) from None
            except energy.NoEnergy as e:
                raise ApiError(402, str(e), {"energy": energy.view()}) from None
            return dict(cafe.view(), **out)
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
        if action == "branch":
            return branch_story(sid, body)
        if action == "stop":
            if sid in JOBS:
                JOBS[sid].stop = True
            return {"ok": True}
        return self.change_story(sid, action, body)

    def change_story(self, sid, action, body):
        hint = receipt = None
        with STORY_LOCK:
            story = load_story(sid)
            if action == "update":
                update_story(story, body)
            elif action == "memory":  # her corrections to what is remembered
                memory.edit(story, body.get("op"), body.get("kind"), str(body.get("id", "")), body.get("text"))
            elif action == "events":  # what she plans
                events.apply(story, body)
            elif action in ("undo", "turn", "retry", "edit", "version"):
                if job_status(sid):
                    raise ApiError(409, "This story is still being written. Wait or press Stop.")
                if action in ("turn", "retry"):
                    need_model()
                if action == "turn":
                    add_action(story, str(body.get("action", "")).strip()[:6000],
                               body.get("kind") if body.get("kind") in turns.KINDS else "do")
                elif action == "retry":
                    hint = rewrite_hint(story, body)
                elif action == "undo":
                    undo(story)
                elif action == "edit":
                    edit_turn(story, int(body.get("i", -1)), str(body.get("text", "")))
                else:
                    show_version(story, int(body.get("v", -1)))
            else:
                raise KeyError(action)
            if action in ("turn", "retry"):
                key, what, options = scene_cost(story, hint is not None)
                receipt = pay(key, what, options)  # before saving: without energy her turn isn't kept
            save_story(story)  # what she wrote is saved right away
            if action not in ("turn", "retry"):
                return for_page(story)
            job = start_job(story, hint, receipt)
        return self.watch(job)

    def sync_steps(self, code):
        """Steps from her iPhone's Shortcut. It has no login: the one-time code from the app is the key. The answer is
        plain text, which the Shortcut shows her as a notification.

        The Shortcut only adds its number to the end of the address the app gave it (…/sync/CODE?steps=6420), so it
        needs no settings. A POST with {"today": …, "yesterday": …} works too."""
        status = 200
        try:
            body = {k: v[-1] for k, v in parse_qs(urlparse(self.path).query).items()}
            if self.command == "POST":
                body.update(self.read_json())
            if "steps" in body and "today" not in body:
                body["today"] = body.pop("steps")
            if not energy.on():
                text = "Energy is turned off, so there's nothing to charge."
            elif not energy.use_code(code):
                status, text = 403, "This charge link has expired. Tap ⚡ Charge up in the app again."
            else:
                text = energy.sync(body)
        except (ValueError, TypeError) as e:
            status, text = 400, f"Those steps couldn't be read: {e}"
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            status, text = 500, f"That didn't work: {e}"
        with contextlib.suppress(OSError):
            self.send_bytes(text.encode("utf-8"), "text/plain; charset=utf-8", "no-store", status)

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


def finish_scenes(most=100):
    """Before the app stops: no new scenes, and the ones being written are finished first (for at most that many seconds)."""
    CLOSING.set()
    end = time.time() + most
    while JOBS and time.time() < end:
        time.sleep(0.1)
    with JOBS_LOCK:
        late = list(JOBS.values())
        for job in late:  # it takes too long: stopped, as if she had pressed Stop
            job.stop = True
    while late and JOBS and time.time() < end + 5:
        time.sleep(0.1)
    time.sleep(0.5)  # her page gets the last words
    with STORY_LOCK:  # nothing is halfway saved
        pass


def main():
    llm.start()
    srv = ThreadingHTTPServer((CFG.get("host", "0.0.0.0"), CFG["port"]), Handler)
    srv.daemon_threads = True

    def close():
        finish_scenes()
        srv.shutdown()
    signal.signal(signal.SIGTERM, lambda *_: threading.Thread(target=close, daemon=True).start())  # how Docker stops it
    lock = "password protected" if password() else "NO password set"
    print(f"MyOwnStory running on http://localhost:{CFG['port']}  (listening on {CFG.get('host')}, {lock})", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    print("MyOwnStory stopped", flush=True)


if __name__ == "__main__":
    main()
