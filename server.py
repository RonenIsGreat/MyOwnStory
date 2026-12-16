"""MyOwnStory - a choose-your-path interactive story server.

Talks to a running KoboldCpp app (http://localhost:5001) and serves a small web UI.
Run:  python server.py   (or start.bat). Needs only the Python standard library.
"""
import glob
import base64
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
# config.local.json (ignored by git) overrides config.json - keep the real password there.
_LOCAL = os.path.join(os.path.dirname(CONFIG_PATH), "config.local.json")
if os.path.exists(_LOCAL):
    with open(_LOCAL, encoding="utf-8") as f:
        CFG.update(json.load(f))
for key, cast in [("port", int), ("context_size", int), ("password", str), ("koboldcpp_url", str)]:
    env = os.environ.get("STORY_" + key.upper())
    if env is not None:
        CFG[key] = cast(env)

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


# ---------------------------------------------------------------- model backends
MODEL = {"state": "loading", "error": None, "engine": None, "name": None}
GEN_LOCK = threading.Lock()  # KoboldCpp runs one generation at a time: scenes take turns
STOP = ["<|im_end|>", "<|im_start|>"]


class KoboldBackend:
    """Uses a running KoboldCpp app (default http://localhost:5001) over its HTTP API."""

    def __init__(self):
        self.url = CFG.get("koboldcpp_url", "http://localhost:5001").rstrip("/")
        # Pictures come from the same KoboldCpp unless another one (with only an image model) is set.
        self.img_url = (CFG.get("image_url") or self.url).rstrip("/")
        self.context_size = CFG.get("context_size", 12288)  # match KoboldCpp's --contextsize
        self._counts = {}

    def _req(self, path, body=None, timeout=30, base=None):
        import urllib.request

        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request((base or self.url) + path, data=data, headers={"Content-Type": "application/json"})
        return urllib.request.urlopen(req, timeout=timeout)

    def _json(self, path, body=None, timeout=30, base=None):
        with self._req(path, body, timeout, base) as r:
            return json.loads(r.read())

    def load(self):
        print(f"Connecting to KoboldCpp at {self.url} ...", flush=True)
        while True:
            try:
                name = self._json("/api/v1/model", timeout=5)["result"]
                break
            except Exception as e:  # noqa: BLE001
                MODEL["error"] = f"Can't reach KoboldCpp at {self.url} - is it running? ({e.__class__.__name__})"
                time.sleep(5)
        MODEL["error"] = None
        try:  # never ask for more context than KoboldCpp was started with
            self.context_size = min(self.context_size, int(self._json("/api/extra/true_max_context_length")["value"]))
        except Exception:  # noqa: BLE001
            pass
        MODEL["name"] = name.split("/")[-1]
        MODEL["engine"] = f"KoboldCpp ({self.url}), context {self.context_size}"
        print(f"Connected to KoboldCpp: {MODEL['name']}, context {self.context_size} tokens", flush=True)

    def count(self, text):
        key = hashlib.sha1(text.encode("utf-8")).hexdigest()
        if key not in self._counts:
            try:
                self._counts[key] = int(self._json("/api/extra/tokencount", {"prompt": text})["value"])
            except Exception:  # noqa: BLE001
                return len(text) // 3 + 1  # rough estimate if KoboldCpp can't count
            if len(self._counts) > 5000:
                self._counts.clear()
        return self._counts[key]

    def _body(self, prompt, max_tokens, temperature, genkey, stop=None):
        return {"prompt": prompt, "max_length": max_tokens, "max_context_length": self.context_size,
                "temperature": temperature, "top_p": CFG.get("top_p", 0.95), "min_p": CFG.get("min_p", 0.05),
                "top_k": 0, "rep_pen": CFG.get("repeat_penalty", 1.08), "rep_pen_range": 2048,
                # DRY: penalizes repeating sequences from earlier in the story (the main cure for loops)
                "dry_multiplier": CFG.get("dry_multiplier", 0.8), "dry_base": 1.75, "dry_allowed_length": 2,
                "dry_sequence_breakers": ["\n", ":", "\"", "*"], "stop_sequence": stop or STOP,
                "trim_stop": True, "genkey": genkey}

    def stream(self, prompt, max_tokens, temperature, should_stop, stop=None):
        genkey = "KCPP" + secrets.token_hex(4)
        resp = self._req("/api/extra/generate/stream", self._body(prompt, max_tokens, temperature, genkey, stop),
                         timeout=600)
        try:
            for line in resp:
                if should_stop():
                    try:
                        self._json("/api/extra/abort", {"genkey": genkey}, timeout=5)
                    except Exception:  # noqa: BLE001
                        pass
                    return
                if line.startswith(b"data:"):
                    ev = json.loads(line[5:])
                    if ev.get("token"):
                        yield ev["token"]
                    if ev.get("finish_reason") not in (None, ""):
                        return
        finally:
            resp.close()

    def can_draw(self):
        """Does KoboldCpp have an image model loaded? Checked at most once a minute."""
        now = time.time()
        if now - getattr(self, "_draw_at", 0) > 60:
            self._draw_at = now
            try:
                self._draw = bool(self._json("/api/extra/version", timeout=5, base=self.img_url).get("txt2img"))
            except Exception:  # noqa: BLE001
                self._draw = False
        return self._draw

    def draw(self, prompt, negative, width=None, height=None):
        """One picture from KoboldCpp's image model (A1111-compatible API). Returns image bytes."""
        size = int(CFG.get("portrait_size", 768))
        body = {"prompt": prompt, "negative_prompt": negative, "width": width or size, "height": height or size,
                "steps": int(CFG.get("portrait_steps", 6)), "cfg_scale": float(CFG.get("portrait_cfg", 2)),
                "sampler_name": CFG.get("portrait_sampler", "Euler a"), "seed": -1}
        out = self._json("/sdapi/v1/txt2img", body, timeout=600, base=self.img_url)
        return base64.b64decode(out["images"][0].split(",")[-1])

    def complete(self, prompt, max_tokens, temperature):
        body = self._body(prompt, max_tokens, temperature, "KCPP" + secrets.token_hex(4))
        return self._json("/api/v1/generate", body, timeout=600)["results"][0]["text"]


BACKEND = KoboldBackend()


def load_model():
    try:
        BACKEND.load()
        MODEL["state"] = "ready"
    except Exception as e:  # noqa: BLE001
        MODEL["state"] = "error"
        MODEL["error"] = str(e)
        traceback.print_exc()


def max_reply():
    return CFG.get("max_reply_tokens", 700)


def temp():
    return CFG.get("temperature", 0.9)


# ---------------------------------------------------------------- prompts
# How dark a story gets: her choice per story. Stories from before this setting get the soft one.
TONES = {
    "sweet": {
        "name": "Sweet & funny",
        "brief": "warm, sweet and funny: a feel-good love story full of banter, flirting, playful teasing and laugh-out-loud "
                 "moments. Conflicts come from misunderstandings, jealousy, pride and comic mishaps, never real danger. "
                 "No violence, cruelty or abuse; heartbreak is always mended.",
        "allow": "romantic and sensual themes are allowed when the story calls for them",
    },
    "soft": {
        "name": "Soft dark",
        "brief": "soft dark romance: the romance is always the heart of the story, with lots of chemistry, tender moments, "
                 "witty banter and real humor even in tense scenes. A touch of danger, mystery, angst and possessive "
                 "or morally grey love interests is welcome, but keep it seductive rather than brutal: no graphic "
                 "violence, gore, torture or cruelty toward the protagonist, and love interests may be dangerous to "
                 "others but are never truly abusive to the protagonist. Light and dark scenes take turns; lean toward hope.",
        "allow": "romantic, sensual and mildly dark themes (danger, jealousy, secrets) are allowed when the story calls for them",
    },
    "dark": {
        "name": "Dark & intense",
        "brief": "dark and intense: high stakes, real danger, morally grey or villainous characters and heavy emotions. "
                 "Romance and humor still have their moments.",
        "allow": "dark, mature, romantic and sensual themes are allowed when the story calls for them",
    },
}


def tone_of(story):
    return TONES.get(story["setup"].get("tone")) or TONES["soft"]


SYSTEM_TEMPLATE = """You are the narrator and game master of a private, interactive, choose-your-path story written for one adult reader. The reader is the protagonist.

PROTAGONIST: {name}{about}
GENRE: {genre}
TONE: {tone}
WORLD / SETTING: {world}
{cast}{story_line}
{notes}{plan}
RULES:
- Write in second person, present tense ("you"). The reader is {name}.
- The reader's chosen action ALWAYS really happens. Begin each scene by carrying it out, then show its consequences and how the world and other characters react. Never skip, undo or replace it, even if it surprises you; adapt your plans to it.
- The reader leads the story. Every choice has real, lasting consequences: characters remember what {name} did and treat {name} differently because of it, and it opens some paths and closes others. Never steer the story back to where it was heading before the choice.
- When {name}'s choices foil a character's plan, that plan really fails: the character never gets it anyway. In character, they adapt: a new aim, or a new way to get what they want (for example, a stalker whose kidnapping attempt failed turns to blackmail).
- Keep every character in CHARACTERS true to their personality, voice, looks and history, and let them act on their own wants.
- Never decide {name}'s feelings, words or actions beyond the action the reader chose, and never write new lines of dialogue for {name}: when the reader gives words, use those; otherwise show {name} through what others say and do.
- Respect the WORLD / SETTING: its era, technology, society and whether magic or the supernatural exist. Nothing from outside that setting appears unless the premise asks for it.
- Give other characters distinct voices, desires and secrets. Write vivid, sensory, emotionally charged prose. Let tension build slowly; do not rush the plot.
- Keep to the TONE in every scene. Give other characters humor and charm as well as edges.
- This is fiction for an adult who opted in: {allow}. All characters are adults.
- When {name} asks about something already established (a name, a gift, a place, a plan, a promise), characters answer with those facts: they may tease, hesitate or add feelings, but they never dodge or forget it.
- Stay strictly consistent with the CONTINUITY RECORD you are given: relationships, where everyone lives, what has already happened and what each character knows. Never contradict it.
- Keep the prose fresh: never repeat sentences, descriptions or turns of phrase from earlier scenes, and vary how scenes open.
- Each reply is 3-5 rich paragraphs (about 250-450 words) of story, then stop at a moment where {name} must act.
{choice_rule}"""

CHOICE_RULE = """- End EVERY reply with exactly four options for what {name} could do next (unless the guidance tells you to end the chapter), in exactly this format:

CHOICES:
1. <option>
2. <option>
3. <option>
4. <option>

Make the four options lead the story in genuinely different directions, not four ways of doing the same thing: for example one bold, one tender or emotional, one cautious or cunning, and one that changes the course of the story (a confession, leaving, a betrayal, a risky move). Base them on the people, places and tensions in the scene. Each option is one short sentence starting with a verb. Write nothing after the options."""

FREE_RULE = """- The reader types {name}'s actions in their own words. Never list options or choices for them: end every reply on the story itself, at a moment that invites {name} to act, and write nothing after it."""

OPENING_PROMPT = "Begin the story. Set the scene and introduce the situation, then give me my first four choices."
OPENING_PROMPT_FREE = "Begin the story. Set the scene and introduce the situation, up to the moment I first act."


def free_text(story):
    """True when this story has the four options turned off: she types every action herself."""
    return bool(story.get("free_text"))
CHOICES_ONLY_PROMPT = "(Out of character: list four distinct options for what I could do next, in the CHOICES format. Write nothing else.)"


def build_system(story):
    s = story["setup"]
    name = s.get("name") or "the reader"
    about = f" - {s['about']}" if s.get("about") else ""
    notes = story.get("notes", "").strip()
    notes = f"STORY NOTES (keep these facts consistent):\n{notes}\n" if notes else ""
    plan = ""  # the plan changes every few scenes: it goes with the guidance at the end (see guidance)
    rule = (FREE_RULE if free_text(story) else CHOICE_RULE).format(name=name)
    return SYSTEM_TEMPLATE.format(
        name=name, about=about, genre=s.get("genre") or "interactive fiction", world=world_of(story),
        tone=tone_of(story)["brief"], allow=tone_of(story)["allow"],
        story_line=story_line(story), notes=notes, plan=plan, choice_rule=rule, cast=cast_text(story, notes=False),
    )


# ---------------------------------------------------------------- story planning
PLANNER_SYSTEM = """You are a master novelist secretly planning an interactive, choose-your-path story in which the reader is the protagonist. You write private planning notes, not prose. Be specific and concrete (names, places, secrets). Favor slow-burn tension, emotional stakes, foreshadowing and satisfying twists, and always plan to the story's TONE. This is fiction for an adult who opted in; mature themes are allowed when the TONE allows them. All characters are adults."""

PLAN_FORMAT = """Use exactly this format, concise bullet points, under 350 words:

TITLE: <an evocative title for this chapter, max 6 words>
CHARACTERS:
- <name> - <role>; wants <desire>; secret: <secret>
(2-4 key characters, NOT the protagonist: never invent a secret, past or feelings for the protagonist; the reader decides who they are. Characters given in CHARACTERS keep their names, personality and history; add new ones only if the story needs them)
CENTRAL CONFLICT: <one or two sentences>
GOALS:
- <character>: <what they are trying to achieve right now, and their next move toward it. Start from their "Wants" in CHARACTERS>
(one line for each person who drives the plot, especially rivals and antagonists; NOT the protagonist, and not pets)
ARC:
- Act 1: <setup and the hook>
- Act 2: <escalation, the midpoint turn>
- Act 3: <climax, which depends on the protagonist's choices>
ENDING: <a possible satisfying resolution for this chapter, e.g. a love confessed, a mystery solved, a battle won or lost. Give two different versions depending on the reader's choices>
NEXT BEATS:
1. <something that could happen next>
2. ...
(4-6 possibilities, at least one twist or reveal. They are options, not a script: the reader's choices decide which happen)
THREADS: <foreshadowing planted or to plant, and mysteries to pay off later>"""


DEFAULT_WORLD = "The present-day real world. Realistic: no magic, supernatural or sci-fi elements."


def world_of(story):
    return story["setup"].get("world") or DEFAULT_WORLD


def cast_of(story):
    cast = story.get("cast") or []
    for c in cast:  # older stories: give each character a stable id (used for their picture)
        c.setdefault("id", uuid.uuid4().hex[:12])
    return cast


def cast_text(story, notes=True):
    """The characters she defined plus (with notes) what the story has revealed about each, for the narrator."""
    cast = cast_of(story)
    if not cast:
        return ""
    lines = []
    for c in cast:
        line = f"- {c['name']}"
        if c.get("died"):
            line += (f" - DEAD ({c['died']}). They can no longer act, speak or appear, except in memories, dreams, "
                     "photographs or flashbacks")
        line += f"\n  Personality: {c['persona']}" if c.get("persona") else ""
        if c.get("goal") and not c.get("died"):
            line += f"\n  Wants: {c['goal']}"
        if notes and c.get("notes"):
            line += "\n  Known so far: " + "; ".join(c["notes"][-10:])
        lines.append(line)
    return ("CHARACTERS (canon: their personality, looks and history never change unless the story changes them. "
            "Each one acts on their own from their personality and what they want; how they react, and how far they "
            "go, follows from their personality):\n" + "\n".join(lines) + "\n")


def clean_cast(items, old=None, started=False):
    """Validate the cast from the page. Characters added after the story began get introduced by the narrator."""
    old_names = {c["name"].lower() for c in (old or [])}
    out = []
    for c in items if isinstance(items, list) else []:
        if not isinstance(c, dict):
            continue
        name = re.sub(r"\s+", " ", str(c.get("name", ""))).strip()[:60]
        if not name or name.lower() in (x["name"].lower() for x in out):
            continue
        notes = c.get("notes") or []
        if isinstance(notes, str):
            notes = notes.split("\n")
        notes = [str(n).strip(" -*\u2022")[:300] for n in notes if str(n).strip(" -*\u2022")][:20]
        prev = next((o for o in (old or []) if c.get("id") and o.get("id") == c.get("id")), None)
        item = {"id": prev["id"] if prev else uuid.uuid4().hex[:12], "name": name,
                "persona": str(c.get("persona", "")).strip()[:1500],
                "goal": str(c.get("goal", "")).strip()[:600], "notes": notes}
        if prev and prev.get("pic"):
            item["pic"] = prev["pic"]  # pictures change only through the picture endpoint
        for k in ("auto", "filled", "pic_fail", "died_at"):  # background bookkeeping survives her edits
            if prev and prev.get(k):
                item[k] = prev[k]
        died = re.sub(r"\s+", " ", str(c.get("died") or "")).strip()[:200]
        if died:
            item["died"] = died
        else:
            item.pop("died_at", None)
        if started and name.lower() not in old_names:
            item["introduce"] = True
        elif c.get("introduce") and name.lower() in old_names:
            item["introduce"] = True
        out.append(item)
    return out[:20]


def find_character(cast, name):
    n = name.lower()
    for c in cast:
        if c["name"].lower() == n:
            return c
    first = n.split()[0] if n.split() else n
    for c in cast:  # "Damien" matches "Damien Cross", and the other way around
        cn = c["name"].lower()
        if cn.split() and (cn.split()[0] == first or cn == first or n == cn.split()[0]):
            return c
    return None


NOTHING_RE = re.compile(r"^(unchanged|none|nothing|n/?a|no new|not mentioned|same)\b", re.I)


def merge_cast(cast, lines, protagonist):
    """Add what the latest scenes revealed about each character; new characters join the cast."""
    me = {"you", "protagonist", "the protagonist", "reader", "the reader", (protagonist or "").lower()}
    me |= {p.split()[0] for p in me if p.split()}
    added = 0
    for line in lines:
        m = re.match(r"^\**\s*([^:*\n]{1,60}?)\s*\**\s*[:\u2013\u2014]\s*\**\s*(.+)$", line)
        if not m:
            continue
        name = re.sub(r"\s*\(.*?\)\s*", " ", m.group(1)).strip(" *\"'")
        info = m.group(2).strip(" *")
        if not name or name.lower() in me or len(name.split()) > 4 or NOTHING_RE.match(info) or len(info) < 4:
            continue
        c = find_character(cast, name)
        words = set(re.findall(r"[a-z']{3,}", info.lower()))
        known = set(re.findall(r"[a-z']{3,}", " ".join([(c or {}).get("persona", ""), (c or {}).get("goal", "")]
                                                         + (c or {}).get("notes", [])).lower()))
        if c and words and len(words & known) >= 0.7 * len(words):
            continue  # nothing new: it repeats her description or earlier notes
        if name.upper() == name and len(name) > 3:
            continue  # a stray heading such as "SITUATION"
        if c is None:
            cast.append({"id": uuid.uuid4().hex[:12], "name": name[:60], "persona": "", "notes": [info[:300]], "auto": True})
            added += 1
        elif info.lower() not in (x.lower() for x in c.get("notes", [])):
            c.setdefault("notes", []).append(info[:300])
    return added


DEATH_RE = re.compile(r"\b(dies|died|dead|killed|kills|murdered|lifeless|last breath|corpse|body goes still)\b", re.I)


def deaths_in(lines, protagonist):
    """DEATHS lines -> [(name, how)], skipping "none" and the protagonist."""
    me = {"you", "protagonist", "the protagonist", (protagonist or "").lower()}
    out = []
    for line in lines:
        name, sep, how = line.partition(":")
        name = name.strip(" *\"'")
        if not sep or not name or name.lower() in me or NOTHING_RE.match(how.strip()) or NOTHING_RE.match(name):
            continue
        out.append((name, how.strip(" .*") or "died"))
    return out


# Characters the narrator brought in start with only notes: give their card a personality and a goal.
FILL_FORMAT = """For each character listed under FILL IN, write exactly:

NAME: <their name as given>
PERSONALITY: <two sentences: temperament, looks, past, how they treat the protagonist, and how far they would go when crossed>
GOAL: <one sentence: what they want or are planning right now>

Base it on the secret plan, the record and the scenes; where those say nothing, choose what fits the character and the genre. Never contradict what the story established. Write nothing else."""


def fill_cards(sid, story, stop):
    """Background: personality and goal for up to 3 characters whose card has neither (once per character)."""
    todo = [c for c in cast_of(story) if not c.get("persona") and not c.get("filled")
            and not c.get("died") and c.get("fill_fail", 0) < 2][:3]
    if not todo:
        return story
    t0 = time.time()
    who = "\n".join(f"- {c['name']}: " + ("; ".join(c.get("notes", [])[-6:]) or "(nothing known yet)") for c in todo)
    user = (f"{setup_text(story)}\nSECRET PLAN:\n{story.get('plan') or '(none)'}\n\n"
            f"RECORD:\n{story.get('memory') or '(none yet)'}\n\n"
            f"LATEST SCENES:\n{scenes_text(story['turns'][-6:])}\n\nFILL IN:\n{who}\n\n{FILL_FORMAT}")
    raw = "".join(BACKEND.stream(chatml("system", MEMORY_SYSTEM) + chatml("user", user) + "<|im_start|>assistant\n",
                                 120 * len(todo) + 60, 0.7, stop, MEMORY_STOP))
    if stop():
        return story
    got = {}
    lead = r"(?im)^[\s#*\-\u2022\d.)]*"  # tolerate "1.", "-", "**", "###" before a label
    blocks = re.split(lead + r"NAME\s*\**\s*:", raw)
    if len(blocks) == 1 and len(todo) == 1:
        blocks = ["", todo[0]["name"] + "\n" + raw]  # one character and no NAME line: it is theirs
    for block in blocks[1:]:
        name = block.split("\n", 1)[0].strip(" *\"'")
        pers = re.search(lead + r"PERSONALITY\s*\**\s*:\**\s*(.+)$", block)
        goal = re.search(lead + r"GOAL\s*\**\s*:\**\s*(.+)$", block)
        if name and pers:
            g = re.split(r"(?i);?\s*NEXT MOVE", goal.group(1))[0] if goal else ""
            got[name.lower()] = (pers.group(1).strip(" *")[:1500], g.strip(" *;")[:600])
    with STORY_LOCK:
        fresh = load_story(sid)
        done = []
        for t in todo:
            c = next((c for c in cast_of(fresh) if c["id"] == t["id"]), None)
            if not c or c.get("persona"):
                continue  # she filled it in herself meanwhile
            res = got.get(c["name"].lower()) or next((v for k, v in got.items() if c["name"].lower().split()[0] in k), None)
            if res:
                c["persona"], c["filled"] = res[0], True
                if not c.get("goal"):  # a goal the story already gave them stays
                    c["goal"] = res[1]
                done.append(c["name"])
            else:
                c["fill_fail"] = c.get("fill_fail", 0) + 1
        save_story(fresh)
    print(f"character cards filled for {sid[:8]} in {time.time() - t0:.1f}s: {', '.join(done) or 'none'}"
          + ("" if done else f" (model wrote: {raw[:160]!r})"), flush=True)
    return fresh


def chapter_no(story):
    return int(story.get("chapter", 1))


def story_line(story):
    """The premise, or for later chapters: what happened before plus what this chapter is about."""
    if not story.get("chapters"):
        return f"PREMISE: {story['setup'].get('premise') or 'Surprise me.'}"
    chs = story["chapters"]
    blocks = []
    for k, c in enumerate(chs):
        b = f"- Chapter {c['n']}{' - ' + c['title'] if c.get('title') else ''}: {c['summary']}"
        if c.get("events") and k >= len(chs) - 3:  # the latest chapters in detail, older ones in brief
            b += "\n  Key events:\n" + "\n".join("  - " + e for e in c["events"])
        blocks.append(b)
    last = chs[-1]
    if last.get("threads"):
        blocks.append(f"STILL OPEN after Chapter {last['n']} (promises, secrets, unanswered questions):\n"
                      + "\n".join("- " + t for t in last["threads"]))
    prev = "\n".join(blocks)
    when = story.get("chapter_when") or ""
    return (f"THE STORY SO FAR (previous chapters):\n{prev}\n"
            f"NOW: CHAPTER {chapter_no(story)}{' (' + when + ')' if when else ''}. This chapter is about: "
            f"{story.get('chapter_premise') or 'what happens next'}\n"
            "Same protagonist, characters and established facts as before; continue the same story.")


def setup_text(story):
    s = story["setup"]
    return (f"PROTAGONIST: {s.get('name') or 'the reader'}{' - ' + s['about'] if s.get('about') else ''}\n"
            f"GENRE: {s.get('genre') or 'interactive fiction'}\nTONE: {tone_of(story)['brief']}\n"
            f"WORLD / SETTING: {world_of(story)}\n"
            f"{cast_text(story)}{story_line(story)}\n")


def chapter_scenes(story):
    """Narrator scenes written so far in the current chapter."""
    return sum(1 for t in story["turns"][int(story.get("chapter_start", 0)):] if t["role"] == "narrator")


def chapter_length():
    return max(4, int(CFG.get("chapter_length", 16)))


def ending_phase(story):
    """For the scene about to be written: 'must' end, 'may' end, 'near' the end, or None."""
    turns = story["turns"]
    if turns and turns[-1]["role"] == "user" and turns[-1].get("finale"):
        return "must"
    n, L = chapter_scenes(story) + 1, chapter_length()
    if n >= L + 4:
        return "must"
    if n >= L:
        return "may"
    if n >= round(L * 0.65):
        return "near"
    return None


def plan_prompt(story):
    if not story.get("plan") and story.get("chapters"):
        memory = story.get("memory", "").strip()
        user = (f"{setup_text(story)}\n" + (f"CONTINUITY RECORD (what is true now):\n{memory}\n\n" if memory else "")
                + f"Plan Chapter {chapter_no(story)} before it begins. It continues the same story with the same "
                  "characters and facts, and follows the reader's wishes for this chapter. Bring in new tension or a "
                  f"new character if it fits.\n\n{PLAN_FORMAT}")
    elif not story.get("plan"):
        user = f"{setup_text(story)}\nPlan this story before it begins.\n\n{PLAN_FORMAT}"
    else:
        memory = story.get("memory", "").strip()
        user = (f"{setup_text(story)}\nYOUR CURRENT PLAN:\n{story['plan']}\n\n"
                + (f"CONTINUITY RECORD (what is true so far):\n{memory}\n\n" if memory else "")
                + "THE MOST RECENT SCENES:\n" + scenes_text(story["turns"][-6:])
                + turning_text(story)
                + "\n\nRevise the plan for what comes next. First check each line of GOALS against what happened: if "
                  "the reader's choices foiled or blocked a goal, it has FAILED and must not happen anyway. Give that "
                  "character a NEW goal that fits who they are and what just happened (a foiled kidnapper might turn to "
                  "blackmail, a rejected rival might spread rumors), and rebuild the beats around it. "
                  "The reader's choices matter most: build the next beats on "
                  "what the reader actually did and its consequences, and if the reader has taken the story in a new "
                  "direction, follow it, even if that changes the ENDING. Drop beats that already happened or no longer "
                  "fit, and add a new complication if the story is stalling. Keep the same TITLE and characters."
                  f"\n\n{PLAN_FORMAT}")
    return chatml("system", PLANNER_SYSTEM) + chatml("user", user) + "<|im_start|>assistant\nTITLE:"


def turning_text(story):
    tp = story.get("turning_points") or []
    if not tp:
        return ""
    return ("\n\nTURNING POINTS since your last plan (the reader caused these; they are final):\n"
            + "\n".join("- " + t for t in tp))


GOALS_RE = re.compile(r"^GOALS:[^\n]*\n((?:[ \t]*[-*].*\n?|[ \t]*\(.*\n?)+)", re.M)

GOAL_CHECK_FORMAT = """For each goal above, decide whether the protagonist's choices in the recent scenes have FOILED it: defeated it, escaped it, exposed it, or made it impossible for now (for example, the protagonist fought back, got away, called the police, or refused for good). A character whose goal is merely delayed is still ON TRACK.

Answer with one line per goal, in exactly one of these two forms:
- <Name>: ON TRACK
- <Name>: FOILED because <how the protagonist stopped it>. NEW GOAL: <a different aim or a different method that fits who they are and what just happened, and their next move>

A foiled character never simply tries the same thing again: they adapt, and their PERSONALITY in CHARACTERS decides how: a vindictive or possessive person escalates and gets personal (for example, a stalker whose kidnapping failed turns to blackmail by taking something she loves), a proud one schemes for revenge, a gentle one may give up or try honesty. The NEW GOAL is a concrete new scheme with a clear next move, not just "regroup" or "wait". Only judge what happens in THE RECENT SCENES: the goals already take earlier events into account. Write nothing else."""


def check_goals(story, stop):
    """Did her choices foil anyone's plan? Returns ([new goal lines], [turning points]). Call while holding the GPU."""
    m = GOALS_RE.search(story.get("plan", ""))
    goals = [l.strip() for l in (m.group(1) if m else "").split("\n") if l.strip().startswith(("-", "*"))]
    if not goals:
        return [], []
    turns = story["turns"]  # only what is new since the last check (at least the latest exchange)
    recent = turns[max(int(story.get("chapter_start", 0)), min(story.get("goals_at", 0), len(turns) - 2)):]
    user = (f"{setup_text(story)}\nCURRENT GOALS:\n" + "\n".join(goals)
            + f"\n\nTHE RECENT SCENES:\n{scenes_text(recent)}\n\n{GOAL_CHECK_FORMAT}")
    raw = "".join(BACKEND.stream(chatml("system", PLANNER_SYSTEM) + chatml("user", user) + "<|im_start|>assistant\n-",
                                 300, 0.6, stop, MEMORY_STOP))
    if stop():
        return [], []
    new, turning = list(goals), []
    for line in ("-" + raw).split("\n"):
        fm = re.match(r"^\s*[-*]\s*\**([^:*]{1,60}?)\**\s*:\s*\**\s*FOILED\b[\s,:.-]*(?:because\s*)?(.*?)\s*NEW GOAL\s*:\s*(.+)$",
                      line, re.I)
        if not fm:
            continue
        name, why, goal = fm.group(1).strip(), fm.group(2).strip(" .,"), fm.group(3).strip()
        for i, g in enumerate(new):
            if name.lower().split()[0] in g.lower()[:len(name) + 6]:
                new[i] = f"- {name}: {goal}"
                turning.append(f"{name}'s plan was foiled ({why}). New goal: {goal}" if why else f"{name}: {goal}")
    return new, turning


def apply_goal_check(sid, story, stop):
    """Run the goal check; a foiled goal is replaced in the plan at once and triggers a re-plan."""
    t0 = time.time()
    new, turning = check_goals(story, stop)
    with STORY_LOCK:
        fresh = load_story(sid)
        fresh["goals_at"] = len(story["turns"])
        if turning and fresh.get("plan") == story.get("plan"):
            m = GOALS_RE.search(fresh["plan"])
            fresh["plan"] = fresh["plan"][:m.start(1)] + "\n".join(new) + "\n" + fresh["plan"][m.end(1):]
            fresh["turning_points"] = (fresh.get("turning_points") or [])[-3:] + turning
            for line in new:  # the card shows what they want now; the old plan becomes part of their story
                nm, _, goal = line.lstrip("-* ").partition(":")
                c = find_character(cast_of(fresh), nm.strip())
                if c and not c.get("died") and goal.strip() and any(t.startswith(nm.strip() + "'s plan") for t in turning):
                    if c.get("goal"):
                        c.setdefault("notes", []).append(f"Their plan failed: {c['goal'][:200]}")
                    c["goal"] = goal.strip()[:600]
            print(f"goal check for {sid[:8]} in {time.time() - t0:.1f}s: " + " | ".join(turning)[:300], flush=True)
        save_story(fresh)
    return fresh


def save_plan(sid, plan):
    """Store a revised plan; the turning points it answered are done."""
    with STORY_LOCK:
        st = load_story(sid)
        st["plan"], st["plan_at"], st["turning_points"] = plan, chapter_scenes(st), []
        save_story(st)
    return st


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


def scenes_text(turns):
    return "\n\n".join(f"[READER CHOSE] {t['text']}" if t["role"] == "user" else f"[SCENE] {t['narration']}"
                       for t in turns)


# ---------------------------------------------------------------- continuity record ("memory")
MEMORY_SYSTEM = """You keep the continuity record of a long interactive story, so the narrator never forgets or contradicts anything. You are precise and factual; you never invent events. This is fiction for an adult who opted in; dark and mature themes are allowed. All characters are adults."""

EXTRACT_FORMAT = """From the NEW SCENES only, extract what the narrator must remember. Use exactly this format:

HOME: <where the protagonist lives right now and with whom, or "unchanged">
RELATIONSHIPS: <the protagonist's current relationship with each key character in a few words, e.g. "Name: lover and roommate; Name: enemy", or "unchanged">
CHARACTERS:
- <Name>: <what these scenes newly revealed about this character, in one sentence: looks, job, past, personality, habits, what they want, what they know or feel about the protagonist>
(one line for each named character who appears in the new scenes, new characters too, but not the protagonist; skip a character if nothing new was revealed)
DEATHS:
- <Name>: <how they died, in a few words>
(only a named character who clearly and certainly died in the new scenes: not hurt, unconscious, missing, captured or "as good as dead". Write "none" if nobody died, which is almost always)
FACTS:
- <each new or changed fact that will matter later, as one full standalone sentence with names: where people live, important places and objects, injuries, secrets revealed, promises and deals, what the protagonist did or said that others will remember. Details about one character go under CHARACTERS. Skip small talk and trivia>
EVENTS:
- <1-3 lines: what happened in these scenes, in order>
SITUATION: <one or two sentences: where the protagonist is right now, with whom, and what is going on>

[READER CHOSE] lines are canon: the protagonist really did that. If a fact changes an earlier one (for example, the protagonist moved in with someone), write the new version; it replaces the old one. Do not repeat facts already in the record unless they changed. Write nothing after SITUATION."""

MEMORY_STOP = STOP + ["[READER", "[SCENE", "NEW SCENES", "CURRENT RECORD"]


def parse_memory(text):
    """Record text -> {"facts": [...], "events": [...], "situation": str}."""
    out, cur = {"home": "", "bonds": "", "facts": [], "events": [], "situation": "", "chars": [], "turning": "",
                "deaths": []}, "facts"  # text before any heading = facts
    for line in (text or "").split("\n"):
        l = line.strip()
        head = l.upper()
        line_field = {"HOME": "home", "RELATIONSHIPS": "bonds"}.get(head.split(":", 1)[0].strip())
        if line_field:
            cur = line_field
            rest = l.split(":", 1)[1].strip() if ":" in l else ""
            rest = re.sub(r"(?i)[;.]?\s*unchanged\b[^;]*", "", rest).strip(" ;.") if "nchanged" in rest else rest
            if rest:
                out[line_field] = rest
        elif head.startswith("TURNING POINT"):
            cur = "turning"
            out["turning"] = l.split(":", 1)[1].strip(" *") if ":" in l else ""
        elif head.startswith("CHARACTERS"):
            cur = "chars"
        elif head.startswith("DEATHS"):
            cur = "deaths"
        elif head.startswith(("ESTABLISHED FACTS", "FACTS")):
            cur = "facts"
        elif head.startswith(("STORY SO FAR", "EVENTS")):
            cur = "events"
        elif head.startswith(("CURRENT SITUATION", "SITUATION")):
            cur = "situation"
            rest = l.split(":", 1)[1].strip() if ":" in l else ""
            if rest:
                out["situation"] = rest
        elif l and cur in ("home", "bonds"):
            out[cur] = (out[cur] + " " + l.lstrip("-* ")).strip()
        elif l and cur == "turning":
            pass  # one line only
        elif l and cur in ("chars", "deaths"):
            item = l.lstrip("-*\u2022 ").strip()
            if item and not item.startswith("("):
                out[cur].append(item)
        elif l and cur == "situation":
            out["situation"] = (out["situation"] + " " + l.lstrip("-* ")).strip()
        elif l and cur in ("facts", "events"):  # bullets or plain lines (her own edits)
            item = l.lstrip("-*•0123456789.) ").strip()
            if item and item.lower() not in (x.lower() for x in out[cur]):
                out[cur].append(item)
    return out


def render_memory(m):
    parts = []
    if m.get("home"):
        parts.append("HOME: " + m["home"])
    if m.get("bonds"):
        parts.append("RELATIONSHIPS: " + m["bonds"])
    if m["situation"]:
        parts.append("CURRENT SITUATION: " + m["situation"])
    if m["facts"]:
        parts.append("ESTABLISHED FACTS (later lines override earlier ones):\n" + "\n".join("- " + f for f in m["facts"]))
    if m["events"]:
        parts.append("STORY SO FAR:\n" + "\n".join("- " + e for e in m["events"]))
    return "\n\n".join(parts)


def memory_prompt(story, new_turns):
    current = story.get("memory", "").strip() or "Nothing recorded yet."
    user = (f"{setup_text(story)}\nCURRENT RECORD:\n{current}\n\nNEW SCENES:\n{scenes_text(new_turns)}\n\n"
            f"{EXTRACT_FORMAT}")
    return chatml("system", MEMORY_SYSTEM) + chatml("user", user) + "<|im_start|>assistant\nHOME:"


def condense_prompt(kind, items):
    if kind.startswith("char:"):
        task = (f"These are details about the character {kind[5:]}, in the order the story revealed them; later ones "
                "override earlier ones. Rewrite them as one clean list of at most 6 lines: merge duplicates, drop "
                "details a later one replaced, and keep looks, background, personality and their history with the protagonist. "
                "Keep the latest 'After Chapter' line word for word.")
        user = f"{task}\n\n" + "\n".join("- " + x for x in items) + "\n\nOutput only the list, one item per line starting with '- '."
        return chatml("system", MEMORY_SYSTEM) + chatml("user", user) + "<|im_start|>assistant\n-"
    task = ("These facts are listed in the order they were established; later facts override earlier ones. "
            "Rewrite them as one clean list: merge duplicates, drop facts that a later fact replaced, and keep "
            "every fact that matters for the story; drop small talk and trivia. At most 12 lines." if kind == "facts" else
            "Condense these story events into at most 10 lines in order, keeping every turning point, "
            "relationship change and revelation.")
    user = f"{task}\n\n" + "\n".join("- " + x for x in items) + "\n\nOutput only the list, one item per line starting with '- '."
    return chatml("system", MEMORY_SYSTEM) + chatml("user", user) + "<|im_start|>assistant\n-"


def set_memory(story, memory, upto):
    story["memory"], story["memory_upto"] = memory, upto
    snaps = [x for x in story.get("memory_snapshots", []) if x["upto"] < upto]
    story["memory_snapshots"] = (snaps + [{"upto": upto, "memory": memory}])[-8:]


def rewind_memory(story):
    """After undo/rewrite: forget record updates that covered scenes which no longer exist."""
    n = len(story["turns"])
    if story.get("memory_upto", 0) <= n:
        return
    snaps = [x for x in story.get("memory_snapshots", []) if x["upto"] <= n]
    story["memory_snapshots"] = snaps
    story["memory"], story["memory_upto"] = (snaps[-1]["memory"], snaps[-1]["upto"]) if snaps else ("", 0)
    story["chapter_log"] = [x for x in story.get("chapter_log", []) if x["upto"] <= story["memory_upto"]]


def guidance(story, action=None):
    """Reminder placed right before the narrator writes: where small models pay the most attention."""
    memory = story.get("memory", "").strip()
    g = "\n\n[NARRATOR GUIDANCE - not part of the story]\n"
    plan = story.get("plan", "").strip()
    if plan:
        g += ("YOUR SECRET IDEAS FOR THIS CHAPTER (for you only; never reveal, quote or summarize them). This is a loose "
              "sketch, not a script: use it for tension, foreshadowing and surprises, but the reader's choices decide "
              "where the story goes. If they take it somewhere else, follow them and drop or rework these ideas:\n"
              f"{plan}\n\n")
    known = [f"- {c['name']}: " + "; ".join(c["notes"][-10:]) for c in cast_of(story) if c.get("notes")]
    if known:
        g += "WHAT THE STORY HAS REVEALED ABOUT THE CHARACTERS (canon):\n" + "\n".join(known) + "\n\n"
    if memory:
        g += (f"CONTINUITY RECORD (true facts; never contradict them):\n{memory}\n\n"
              "Read the reader's words through this record: for example \"home\" means where they live now "
              "according to HOME, and characters treat each other according to RELATIONSHIPS.\n\n")
    for c in cast_of(story):
        if c.get("introduce"):
            g += (f"NEW CHARACTER the reader added: {c['name']}" + (f" ({c['persona'][:300]})" if c.get("persona") else "")
                  + ". Bring them into the story in this scene or the next, in a natural way.\n\n")
    turns = story["turns"]
    if len(turns) == int(story.get("chapter_start", 0)) and story.get("chapters"):
        g += (f"This is the opening scene of CHAPTER {chapter_no(story)}"
              f"{' (' + story['chapter_when'] + ')' if story.get('chapter_when') else ''}. Make the passage of time "
              "clear and show what has changed and where things stand now, then set up what this chapter is about. "
              "Keep writing in second person, present tense.\n\n")
    g += f"TONE: {tone_of(story)['name']} - {tone_of(story)['brief']}\n"
    if story["setup"].get("tone", "soft") in ("sweet", "soft"):
        g += ("Every scene has at least one light moment: witty banter, teasing, flirting or a funny detail, "
              "even when the scene is tense.\n")
    g += "\n"
    if action:  # last, right before the instruction: what a small model follows best
        g += (f"THE READER CHOSE: \"{action}\"\nThis really happens, all of it: open the scene by carrying out every "
              "part of it exactly (every thing they say or do in it), then show what follows. If it changes the "
              "situation (moving, a relationship step, a betrayal), it is now part of the story and your plan adapts "
              "to it. Show a real consequence of this choice: how people react to it, and what it makes possible or "
              "impossible now. Do not steer the story back to where it was heading before.\n\n")
    scene = ("Write the next scene in second person, present tense (\"you walk\", not \"you walked\"): 3-5 vivid "
             "paragraphs, 250-450 words and never more than 500, with fresh wording that does not repeat earlier scenes and is consistent "
             "with everything established.")
    choices = (" Then the four CHOICES: each is ONE short sentence (under 20 words) starting with a verb, "
               "with no dialogue or quotes.")
    if free_text(story):
        choices = (" Stop at a moment that invites the reader to act. Do NOT list options or choices, and do not end "
                   "with lines like \"The choice is yours\" or a summary of what they could do: "
                   "the reader will type what they do. Keep writing in second person, present tense (\"you walk\", not \"you walked\").")
    phase = ending_phase(story)
    if phase == "must":
        scene = ("Write the final scene: 4-6 vivid paragraphs (350-600 words) with fresh wording, consistent with "
                 "everything established.")
        return g + (scene + " THIS IS THE FINAL SCENE OF THE CHAPTER: bring it to a satisfying, emotional ending "
                    "(built on the reader's choices; use the ENDING in your plan only if it still fits), resolving this chapter's central "
                    "conflict. Close it conclusively: no open question and nothing left waiting for the reader's answer; "
                    "finish on a final, lingering image. Do NOT give choices. End with a line containing only: THE END")
    if phase == "may":
        return g + (scene + " PACING: this chapter is in its final stretch. Move toward an ending that grows out of the reader's choices. Only if this scene "
                    "truly resolves the chapter's central conflict, close it conclusively (no open question, nothing "
                    "waiting for the reader's answer) and end with a line containing only THE END, with no choices. "
                    "Otherwise continue as usual." + choices)
    if phase == "near":
        return g + (scene + " PACING: the chapter is entering its final act. Raise the stakes and move toward a "
                    "resolution that grows out of the reader's choices, but do not end yet." + choices)
    return g + scene + choices


def turn_messages(story, start=0, keep_choices=2):
    """Turns from `start` -> [(role, content)], always beginning with a user message."""
    turns = story["turns"]
    cs = int(story.get("chapter_start", 0))
    if start == 0:
        first = OPENING_PROMPT_FREE if free_text(story) else OPENING_PROMPT
    elif start == cs and story.get("chapters"):
        first = (f"Begin Chapter {chapter_no(story)}. Open it by showing where things stand now, "
                 + ("up to the moment I first act." if free_text(story) else "then give me my first four choices."))
    else:
        first = "[Earlier scenes are summarized in the continuity record. Continue the story.]"
    msgs = [("user", first)]
    if start == cs and story.get("chapters") and cs > 0 and turns[cs - 1]["role"] == "narrator":
        # Lead into a new chapter from how the last one ended: keeps the voice, tense and continuity.
        msgs = [("user", "[How the previous chapter ended]"), ("assistant", turns[cs - 1]["narration"]), ("user", first)]
    last_narr = [i for i, t in enumerate(turns) if t["role"] == "narrator"][-keep_choices:]
    for i in range(start, len(turns)):
        t = turns[i]
        if t["role"] == "user":
            msgs.append(("user", t["text"]))
        else:
            content = t["narration"]
            # Only the latest scenes keep their option lists: fewer repeated patterns for the model to copy.
            if t.get("choices") and i in last_narr:
                content += "\n\nCHOICES:\n" + "\n".join(f"{k + 1}. {c}" for k, c in enumerate(t["choices"]))
            msgs.append(("assistant", content))
    return msgs


def build_prompt(story, extra_user=None, assistant_prefix="", reserve=None):
    """System prompt + the current chapter word for word (as much as fits) + guidance with the continuity record.

    Earlier chapters live in their chronicles and the record. recent_turns > 0 limits the scenes kept word for word
    (the old behaviour, for a small context); 0 keeps the whole chapter. The parts that change between scenes come
    last, so KoboldCpp can reuse the processed start of the prompt."""
    turns = story["turns"]
    upto = story.get("memory_upto", 0) if story.get("memory") else 0
    cs = int(story.get("chapter_start", 0))  # earlier chapters live in their summaries + the record
    recent = int(CFG.get("recent_turns", 0))
    start = cs if recent <= 0 else max(cs, min(upto, max(0, len(turns) - recent)))
    if start < len(turns) and turns[start]["role"] == "user":  # start on a narrator scene
        start = start - 1 if start - 1 >= cs else start + 1
    system = chatml("system", build_system(story))
    msgs = turn_messages(story, start)
    if extra_user:
        msgs.append(("user", extra_user))
    elif msgs[-1][0] == "user":
        action = turns[-1]["text"] if turns and turns[-1]["role"] == "user" else None
        msgs[-1] = ("user", msgs[-1][1] + guidance(story, action))
    budget = BACKEND.context_size - (reserve or max_reply()) - 64
    sizes = [BACKEND.count(chatml(r, c)) for r, c in msgs]
    total = BACKEND.count(system) + sum(sizes)
    dropped = False
    while total > budget and len(msgs) > 3:  # still too long: drop the oldest scenes (the record covers them)
        for _ in range(2):
            total -= sizes.pop(1)
            msgs.pop(1)
        dropped = True
    if dropped:
        msgs[0] = ("user", "[The chapter's earlier scenes are summarized in the continuity record. Continue the story.]")
    body = "".join(chatml(r, c) for r, c in msgs)
    return system + body + "<|im_start|>assistant\n" + assistant_prefix


MARKER_RE = re.compile(r"^[\s>#*_]*(choices|options|what (do|will) you do)\b[^\n]*$", re.I | re.M)
CHOICE_RE = re.compile(r"^\s*[>*_\-]*\s*\(?([1-9])[.):\]]\s*[*_]*\s*(.+?)\s*[*_]*\s*$")


def short_choice(c):
    """Options must fit on a phone: keep a long one to its first sentence, before any dialogue."""
    if len(c) <= 140:
        return c
    cut = re.split(r'(?<=[.!?])\s|\s*["\u201c]', c, maxsplit=1)[0].strip().rstrip(",;:")
    return cut if len(cut) >= 15 else c


END_RE = re.compile(r"^[\s>#*_~\-]*(the end|end of (the )?chapter[^\n]{0,40}|fin)[\s.!*_~\-]*$", re.I | re.M)


def split_ending(text):
    """-> (text without the THE END line, True if the narrator ended the chapter)."""
    marks = [m for m in END_RE.finditer(text) if m.start() > len(text) * 0.4]
    if not marks:
        return text, False
    m = marks[-1]
    return (text[: m.start()] + text[m.end():]).strip(), True


def trim_unfinished(text):
    """If the narrator ran out of room mid-sentence, end at the last complete sentence."""
    t = text.rstrip()
    if not t or t[-1] in ".!?\"\u201d\u2019'\u2026*)_~":
        return t
    m = list(re.finditer(r"[.!?\u2026][\"\u201d\u2019*_)]*(?=\s)", t))
    return t[: m[-1].end()] if m and m[-1].end() > len(t) * 0.6 else t


STOPWORDS = set("a an the and or to of in on at for with your you yourself his her him them their it its this that "
                "about into from up out back over as is be by".split())


def similar(a, b):
    """Two options are the same idea if most of their meaningful words match."""
    wa = {w for w in re.findall(r"[a-z']+", a.lower()) if w not in STOPWORDS}
    wb = {w for w in re.findall(r"[a-z']+", b.lower()) if w not in STOPWORDS}
    return bool(wa and wb) and len(wa & wb) >= 0.6 * min(len(wa), len(wb))


def parse_options(text):
    """A numbered list -> short options (any number)."""
    out = []
    for line in text.split("\n"):
        cm = CHOICE_RE.match(line)
        if cm:
            c = short_choice(cm.group(2).strip())
            if c and not any(similar(c, x) for x in out):
                out.append(c)
    return out


META_END_RE = re.compile(r"^[*_\s]*(it'?s (all )?up to you|the (choice|decision|next move) (is|hangs|rests)|"
                         r"the decision hangs|what (will|do) you (do|say|choose)|whatever you (choose|decide)|"
                         r"you have (a|one) (choice|decision) to make)", re.I)


def drop_meta_ending(narration):
    """Drop a closing paragraph that talks to the reader about their choice ("It's up to you now...")."""
    paras = narration.rstrip().split("\n\n")
    if len(paras) > 2 and META_END_RE.match(paras[-1].strip()) and len(paras[-1]) < 400:
        return "\n\n".join(paras[:-1]).rstrip()
    return narration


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
            choices.append(short_choice(cm.group(2).strip()))
    narration = re.sub(r"\n\s*(-{3,}|\*{3,})\s*$", "", narration.strip()).strip()
    # Drop a stray all-caps heading the model sometimes puts right before its options ("CHANGING THE GAME").
    narration = re.sub(r"\n\s*[*#_ ]*[A-Z][A-Z0-9 ,'!?:.\-]{2,40}[*#_ ]*\s*$", "", narration).strip()
    if len(choices) < 2:
        return drop_meta_ending(text if not markers else narration), []
    return drop_meta_ending(narration), choices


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
                        "turns": len(s["turns"]), "preview": last[:160],
                        "scenes": sum(1 for t in s["turns"] if t["role"] == "narrator"), "job": job_status(s["id"]),
                        "theme": s["setup"].get("theme", "romance"), "chapter": chapter_no(s),
                        "ended": bool(s["turns"] and s["turns"][-1].get("ending")), "finished": bool(s.get("finished"))})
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
            narration, choices, ended = result
            if not narration:
                return self.emit({"type": "error", "text": "The narrator was speechless. Try again."})
            turn = {"role": "narrator", "narration": narration, "choices": [] if ended else choices}
            if ended:
                turn["ending"] = True
            with STORY_LOCK:
                try:
                    story = load_story(self.sid)  # reload: notes/title may have changed meanwhile
                except KeyError:
                    return self.emit({"type": "stopped"})  # story was deleted
                story["turns"].append(turn)
                save_story(story)
            self.emit({"type": "done", "turn": turn, "turns": len(story["turns"])})
            threading.Thread(target=maintain, args=(self.sid,), daemon=True).start()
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
        if not self.story.get("plan") and CFG.get("plan_ahead", True):
            self.status = "plotting"
            self.emit({"type": "status", "text": "The narrator is plotting your story..."})
            plan, title = clean_plan(BACKEND.complete(plan_prompt(self.story), 700, 0.8))
            self.story["plan"] = plan
            with STORY_LOCK:
                try:
                    story = load_story(self.sid)
                except KeyError:
                    return self.emit({"type": "stopped"})
                story["plan"], story["plan_at"] = plan, 0
                if title:
                    story["chapter_title"] = self.story["chapter_title"] = title[:80]
                    self.emit({"type": "chapter_title", "text": title[:80]})
                if title and not story.get("chapters") and story["title"] == story.get("auto_title"):
                    story["title"] = story["auto_title"] = title[:80]
                    self.emit({"type": "title", "text": story["title"]})
                save_story(story)
            if self.stop:
                return self.emit({"type": "stopped"})
        # If she picks faster than the background upkeep can run, catch up first so nothing is forgotten.
        upto = self.story.get("memory_upto", 0) if self.story.get("memory") else 0
        lag = sum(1 for t in self.story["turns"][upto:] if t["role"] == "narrator")
        if lag >= max(4, 2 * int(CFG.get("memory_every", 2))):
            self.emit({"type": "status", "text": "The narrator is catching up on the story so far..."})
            st = update_memory(self.sid, self.story, lambda: self.stop)
            if self.stop:
                return self.emit({"type": "stopped"})
            if st:
                self.story = st
        every = int(CFG.get("replan_every", 3))
        if (CFG.get("plan_ahead", True) and every > 0 and self.story.get("plan")
                and (chapter_scenes(self.story) - self.story.get("plan_at", 0) >= 3 * every
                     or self.story.get("turning_points"))):
            self.emit({"type": "status", "text": "The narrator is rethinking where the story goes..."})
            plan, _ = clean_plan("".join(BACKEND.stream(plan_prompt(self.story), 650, 0.8, lambda: self.stop)))
            if self.stop:
                return self.emit({"type": "stopped"})
            if "NEXT BEATS" in plan:
                save_plan(self.sid, plan)
                self.story.update(plan=plan, plan_at=chapter_scenes(self.story), turning_points=[])
        self.status = "writing"
        raw = ""
        phase = ending_phase(self.story)
        limit = max_reply() + (500 if phase in ("may", "must") else 0)  # room for a full final scene
        for tok in BACKEND.stream(build_prompt(self.story, reserve=limit), limit, temp(), lambda: self.stop):
            raw += tok
            self.emit({"type": "token", "text": tok})
        if self.stop:
            return self.emit({"type": "stopped"})
        body, ended = split_ending(raw)
        if phase not in ("may", "must"):
            ended = False  # too early for this chapter to end: keep going
        narration, choices = parse_reply(body)
        if phase == "must":
            ended = True
        narration = trim_unfinished(narration)
        if ended:
            return narration, [], True
        if free_text(self.story):
            return narration, [], False  # she types her own actions: drop any options the model added anyway
        if not choices and narration:
            # The model forgot the options: ask for them separately.
            self.emit({"type": "status", "text": "Thinking of your options..."})
            tmp = dict(self.story, turns=self.story["turns"] + [{"role": "narrator", "narration": narration}])
            p2 = build_prompt(tmp, extra_user=CHOICES_ONLY_PROMPT, assistant_prefix="CHOICES:\n1.")
            _, choices = parse_reply("CHOICES:\n1." + BACKEND.complete(p2, 200, temp()))
        return narration, choices, False


WAITING = [0]  # scenes waiting for the GPU
WAITING_LOCK = threading.Lock()
PLANNING = set()  # story ids being re-planned in the background


def update_memory(sid, story, stop):
    """Add the scenes since the last update to the continuity record. Returns the saved story,
    or None if interrupted (the old record is kept). Call while holding the GPU."""
    t0 = time.time()
    turns = story["turns"]
    upto = story.get("memory_upto", 0) if story.get("memory") else 0
    new = turns[upto:]
    raw = "".join(BACKEND.stream(memory_prompt(story, new[-12:]), 650, 0.3, stop, MEMORY_STOP))
    if stop():
        return None
    found = parse_memory("HOME:" + raw)
    mem = parse_memory(story.get("memory", ""))
    for f in found["facts"]:
        if f.lower() not in (x.lower() for x in mem["facts"]):
            mem["facts"].append(f)
    mem["events"] += found["events"][:3]
    log_events = found["events"][:3]
    for k in ("situation", "home", "bonds"):  # the essentials are replaced, not appended
        mem[k] = found[k] or mem[k]
    # Tidy long lists (a rewrite of one list is a much easier job for a small model).
    for kind, limit in (("facts", 18), ("events", 14)):
        if len(mem[kind]) > limit and not stop():
            out = "".join(BACKEND.stream(condense_prompt(kind, mem[kind]), 600, 0.2, stop, MEMORY_STOP))
            tidy = [x.strip(" -*\u2022") for x in ("-" + out).split("\n") if x.strip().startswith(("-", "*", "\u2022"))]
            if not stop() and len(tidy) >= 5:
                mem[kind] = [x for x in tidy if x]
    with STORY_LOCK:
        fresh = load_story(sid)
        # Only if the scenes it read are still the story's scenes (not undone or rewritten meanwhile).
        if fresh["turns"][:len(turns)] != turns:
            return fresh
        cast = cast_of(fresh)
        added = merge_cast(cast, found["chars"], fresh["setup"].get("name", ""))
        for name, how in deaths_in(found["deaths"], fresh["setup"].get("name", "")):
            c = find_character(cast, name)
            if c and not c.get("died"):
                c["died"], c["died_at"] = how[:200], len(turns)  # died_at: their lines before this keep their face
                mem["facts"].append(f"{c['name']} is dead ({how[:150]}).")
                print(f"{c['name']} died in story {sid[:8]}: {how[:100]}", flush=True)
        set_memory(fresh, render_memory(mem), len(turns))
        if log_events:  # the chapter's own event list: never condensed, the backbone of its chronicle
            fresh.setdefault("chapter_log", []).append({"upto": len(turns), "events": log_events})
        seen = " ".join(t.get("narration", "") for t in new).lower()
        for c in cast:  # a character she added has now appeared: no need to keep asking for them
            if c.get("introduce") and c["name"].lower().split()[0] in seen:
                c.pop("introduce")
        fresh["cast"] = cast
        save_story(fresh)
    print(f"continuity record updated for {sid[:8]} in {time.time() - t0:.1f}s (+{len(found['facts'])} facts, "
          f"{len(found['chars'])} character notes, {added} new characters)", flush=True)
    # Keep each character's notes short (a separate, small job per character).
    for c in [c for c in cast_of(fresh) if len(c.get("notes", [])) > 10]:
        if stop():
            break
        out = "".join(BACKEND.stream(condense_prompt("char:" + c["name"], c["notes"]), 400, 0.2, stop, MEMORY_STOP))
        tidy = [x.strip(" -*\u2022") for x in ("-" + out).split("\n") if x.strip().startswith(("-", "*", "\u2022"))]
        tidy = [x for x in tidy if x]
        if stop() or len(tidy) < 3:
            continue
        with STORY_LOCK:
            fresh = load_story(sid)
            cur = find_character(cast_of(fresh), c["name"])
            if cur and cur.get("notes") == c["notes"]:  # unless she edited them meanwhile
                cur["notes"] = tidy
                save_story(fresh)
    return fresh


def _upkeep(sid):
    """Record, goals and plan (see maintain). Returns early when a scene is requested."""
    if WAITING[0]:
        return
    story = load_story(sid)
    turns = story["turns"]
    upto = story.get("memory_upto", 0) if story.get("memory") else 0
    new = turns[upto:]
    ended = bool(turns and turns[-1].get("ending"))
    grave = any(DEATH_RE.search(t.get("narration", "")) for t in new if t["role"] == "narrator")
    if new and (ended or grave or sum(t["role"] == "narrator" for t in new) >= int(CFG.get("memory_every", 2))):
        story = update_memory(sid, story, lambda: WAITING[0] > 0)
        if story is None:
            return print("record update interrupted: a scene was requested", flush=True)
    if story.get("turns") and not WAITING[0]:
        story = fill_cards(sid, story, lambda: WAITING[0] > 0)
    if (not ended and story.get("plan") and len(story["turns"]) > story.get("goals_at", 0)
            and chapter_scenes(story) >= 2 and not WAITING[0]):
        story = apply_goal_check(sid, story, lambda: WAITING[0] > 0)
    if ended:
        if not WAITING[0] and not wrap_ready(story):
            t0 = time.time()
            wrap = make_wrap(story, lambda: WAITING[0] > 0)
            if wrap and not WAITING[0]:
                with STORY_LOCK:
                    fresh = load_story(sid)
                    if len(fresh["turns"]) == len(story["turns"]):
                        fresh["chapter_wrap"] = wrap
                        save_story(fresh)
                print(f"chapter wrap-up for {sid[:8]} in {time.time() - t0:.1f}s", flush=True)
        return
    scenes = chapter_scenes(story)
    every = int(CFG.get("replan_every", 3))
    due = scenes % every == 0 or bool(story.get("turning_points"))  # a turning point can't wait
    if not (CFG.get("plan_ahead", True) and every > 0 and due) or WAITING[0]:
        return
    t0 = time.time()
    raw = "".join(BACKEND.stream(plan_prompt(story), 650, 0.8, lambda: WAITING[0] > 0))
    if WAITING[0]:
        return print("re-plan interrupted: a scene was requested", flush=True)
    plan, _ = clean_plan(raw)
    if "NEXT BEATS" not in plan:
        return  # malformed; keep the old plan
    save_plan(sid, plan)
    print(f"re-planned story {sid[:8]} in {time.time() - t0:.1f}s", flush=True)


def maintain(sid):
    """Background upkeep while the reader reads: refresh the continuity record, then the plan, then a missing
    portrait. Everything gives way as soon as a scene is requested (the old versions are kept)."""
    with GEN_LOCK:
        PLANNING.add(sid)  # marks the GPU as busy with background work, not with another story
        try:
            _upkeep(sid)
            for _ in range(int(CFG.get("portraits_per_pause", 3))):  # a few faces per pause, never during a scene
                if WAITING[0] or not draw_missing_portrait(sid):
                    break
        except KeyError:
            pass  # story deleted
        except Exception:  # noqa: BLE001
            traceback.print_exc()
        finally:
            PLANNING.discard(sid)


# ---------------------------------------------------------------- pictures
PIC_DIR = os.path.join(ROOT, "data", "pictures")
WHO_RE = re.compile(r"^(me|[a-f0-9]{12}|s[a-f0-9]{12})$")  # me, a character id, or a scene picture
PIC_TYPES = ((b"\xff\xd8\xff", "image/jpeg"), (b"\x89PNG", "image/png"), (b"RIFF", "image/webp"), (b"GIF8", "image/gif"))


def pic_file(sid, who):
    if not ID_RE.match(sid) or not WHO_RE.match(who):
        raise KeyError(who)
    return os.path.join(PIC_DIR, sid, who + ".img")


def pic_type(data):
    for magic, mime in PIC_TYPES:
        if data.startswith(magic) and (mime != "image/webp" or data[8:12] == b"WEBP"):
            return mime
    return None


def pic_meta(story, who):
    """Where a picture's info lives: story["me_pic"] for the player, character["pic"] otherwise."""
    if who == "me":
        return story.get("me_pic")
    c = next((c for c in cast_of(story) if c["id"] == who), None)
    return c.get("pic") if c else None


def set_pic(story, who, data, auto=False):
    """Store (or with data=None remove) a picture. Call with STORY_LOCK held; the caller saves the story."""
    path = pic_file(story["id"], who)
    meta = {"v": int(time.time() * 1000), "auto": auto} if data else None
    if who != "me":
        c = next((c for c in cast_of(story) if c["id"] == who), None)
        if c is None:
            raise KeyError(who)
    if data:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)
    elif os.path.exists(path):
        os.remove(path)
    if who == "me":
        story["me_pic"] = meta
    else:
        c["pic"] = meta
        c.pop("pic_fail", None)
    if who == "me" and not data:
        story.pop("me_pic_fail", None)


PORTRAIT_STYLE = {
    "romance": "romantic cinematic portrait photo, soft warm candlelight, shallow depth of field",
    "fantasy": "fantasy character portrait, detailed painterly illustration, dramatic lighting",
    "scifi": "science fiction character portrait, cinematic, neon rim light, futuristic",
    "mystery": "film noir portrait, dramatic shadows, moody 1940s photograph",
    "horror": "dark gothic portrait, candlelight, eerie atmosphere, muted colors",
    "fiction": "natural portrait photo, soft daylight, realistic",
}
PORTRAIT_NEGATIVE = ("nsfw, nude, naked, cleavage, child, teen, minor, deformed face, extra limbs, blurry, lowres, "
                     "text, watermark, signature, multiple people, frame")


def appeared(story, name):
    first = name.lower().split()[0] if name.split() else name.lower()
    return any(first in t.get("narration", "").lower() for t in story["turns"] if t["role"] == "narrator")


def portrait_wanted(story):
    """Who still needs a picture: the reader first, then characters who have entered the story."""
    if not any(t["role"] == "narrator" for t in story["turns"]):
        return None
    if not story.get("me_pic") and story.get("me_pic_fail", 0) < 2:
        return "me"
    for c in cast_of(story):
        if not c.get("pic") and c.get("pic_fail", 0) < 2 and appeared(story, c["name"]):
            return c["id"]
    return None


def describe_for_portrait(story, who):
    s = story["setup"]
    if who == "me":
        return f"{s.get('name') or 'The protagonist'} (the protagonist). {s.get('about') or ''}"
    c = next(c for c in cast_of(story) if c["id"] == who)
    return f"{c['name']}. {c.get('persona', '')} " + " ".join(c.get("notes", [])[-6:])


def portrait_prompt(story, who, stop):
    """A short image prompt (visual tags only) written by the chat model from the character's description."""
    user = (f"GENRE: {story['setup'].get('genre') or 'fiction'}\nWORLD / SETTING: {world_of(story)}\n"
            f"CHARACTER: {describe_for_portrait(story, who)}\n\n"
            "Write an image-generation prompt for a head-and-shoulders portrait of this character: comma-separated "
            "visual details only (man or woman, approximate adult age, hair, eyes, face, expression, clothing that fits "
            "the setting, simple background). If a detail is unknown, choose one that fits the character. "
            "No names, no actions, no story events. Under 40 words, one line.")
    raw = "".join(BACKEND.stream(chatml("system", "You write short prompts for an image generator.")
                                 + chatml("user", user) + "<|im_start|>assistant\n", 100, 0.6, stop, MEMORY_STOP))
    return re.sub(r"\s+", " ", raw.split("\n")[0]).strip(" .\"'")[:400]


def draw_missing_portrait(sid):
    """Background, GPU held: give one more character a picture, if KoboldCpp can draw. One per call.
    Returns True if it tried someone (so the caller may go on to the next)."""
    if not CFG.get("portraits", True) or not BACKEND.can_draw():
        return False
    story = load_story(sid)
    who = portrait_wanted(story)
    if not who:
        return False
    stop = lambda: WAITING[0] > 0  # noqa: E731
    t0 = time.time()
    tags = portrait_prompt(story, who, stop)
    if stop() or not tags:
        return False
    style = PORTRAIT_STYLE.get(story["setup"].get("theme"), PORTRAIT_STYLE["fiction"])
    try:  # the drawing itself can't be interrupted; it takes a few seconds
        prefix = CFG.get("portrait_prefix", "")
        data = BACKEND.draw(f"{prefix + ', ' if prefix else ''}{style}, {tags}, adult, head and shoulders portrait, "
                            "fully clothed, detailed face", PORTRAIT_NEGATIVE)
    except Exception as e:  # noqa: BLE001
        data = None
        print(f"portrait for {sid[:8]}/{who} failed: {e}", flush=True)
    with STORY_LOCK:
        fresh = load_story(sid)
        if pic_meta(fresh, who):
            return True  # she uploaded one meanwhile
        if data and pic_type(data):
            set_pic(fresh, who, data, auto=True)
            print(f"portrait for {sid[:8]}/{who} in {time.time() - t0:.1f}s: {tags[:100]}", flush=True)
        elif who == "me":
            fresh["me_pic_fail"] = fresh.get("me_pic_fail", 0) + 1
        else:
            c = next((c for c in cast_of(fresh) if c["id"] == who), None)
            if c:
                c["pic_fail"] = c.get("pic_fail", 0) + 1
        save_story(fresh)
    return True


# ---------------------------------------------------------------- scene pictures
SCENE_STYLE = {
    "romance": "romantic cinematic film still, soft warm candlelight, shallow depth of field",
    "fantasy": "fantasy illustration, detailed painterly art, dramatic lighting",
    "scifi": "science fiction cinematic film still, neon rim light, futuristic",
    "mystery": "film noir still, dramatic shadows, moody 1940s photograph",
    "horror": "dark gothic film still, candlelight, eerie atmosphere, muted colors",
    "fiction": "cinematic film still, natural light, realistic",
}
SCENE_NEGATIVE = ("nsfw, nude, naked, cleavage, child, teen, minor, deformed face, extra limbs, bad hands, blurry, "
                  "lowres, text, watermark, signature, frame, split screen, collage")
SCENE_DRAWING = set()  # (story id, turn index) being drawn


def people_in(story, text):
    """Who appears in a scene: the reader, plus living characters whose first name it mentions."""
    low = text.lower()
    out = ["me"]
    for c in cast_of(story):
        first = c["name"].lower().split()[0] if c["name"].split() else ""
        if first and re.search(r"\b" + re.escape(first) + r"\b", low) and not c.get("died"):
            out.append(c["id"])
    return out[:4]


def scene_prompt(story, text, stop):
    """A short image prompt for one moment of a scene, written by the chat model."""
    looks = "\n".join(f"- {describe_for_portrait(story, w)[:500]}" for w in people_in(story, text))
    user = (f"GENRE: {story['setup'].get('genre') or 'fiction'}\nWORLD / SETTING: {world_of(story)}\n"
            f"PEOPLE WHO MAY BE IN THE PICTURE (how they look):\n{looks}\n\nSCENE:\n{text[-3000:]}\n\n"
            "Write an image-generation prompt for ONE illustration of the most striking moment of this scene: "
            "comma-separated visual details only (the place, light and time of day; who is there - man or woman, "
            "approximate adult age, hair, clothing; their poses and expressions; the mood). At most two people, both "
            "fully clothed adults. No names, no dialogue, no text. Under 60 words, one line.")
    raw = "".join(BACKEND.stream(chatml("system", "You write short prompts for an image generator.")
                                 + chatml("user", user) + "<|im_start|>assistant\n", 140, 0.6, stop, MEMORY_STOP))
    return re.sub(r"\s+", " ", raw.split("\n")[0]).strip(" .\"'")[:500]


def scene_key(turn):
    return (turn.get("pic") or {}).get("key")


def drop_scene_pic(sid, turn):
    """Delete a scene's picture file (the scene is being rewritten or undone, or she removed the picture)."""
    key = scene_key(turn)
    if key:
        try:
            os.remove(pic_file(sid, key))
        except (KeyError, OSError):
            pass
    turn.pop("pic", None)


def draw_scene(sid, i):
    """Draw a picture of scene i (GPU held by the caller). Returns the turn's new pic info."""
    story = load_story(sid)
    turn = story["turns"][i]
    text = visible_text(turn)
    tags = scene_prompt(story, text, lambda: False)
    if not tags:
        raise RuntimeError("The narrator couldn't describe this scene. Try again.")
    style = SCENE_STYLE.get(story["setup"].get("theme"), SCENE_STYLE["fiction"])
    prefix = CFG.get("portrait_prefix", "")
    w, h = (int(x) for x in CFG.get("scene_size", [1024, 640]))
    data = BACKEND.draw(f"{prefix + ', ' if prefix else ''}{style}, {tags}, adults, fully clothed, detailed faces",
                        SCENE_NEGATIVE, w, h)
    if not pic_type(data):
        raise RuntimeError("KoboldCpp didn't return a picture.")
    with STORY_LOCK:
        fresh = load_story(sid)
        t = fresh["turns"][i] if i < len(fresh["turns"]) else None
        if not t or t["role"] != "narrator" or t.get("narration") != turn.get("narration"):
            raise RuntimeError("The scene changed while it was being drawn.")
        drop_scene_pic(sid, t)
        key = "s" + uuid.uuid4().hex[:12]
        path = pic_file(sid, key)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)
        t["pic"] = {"key": key, "v": int(time.time() * 1000)}
        save_story(fresh)
    print(f"scene picture for {sid[:8]}/{i}: {tags[:100]}", flush=True)
    return t["pic"]


def visible_text(turn):
    """A scene's prose without the options list."""
    return split_ending(MARKER_RE.split(turn.get("narration", ""))[0])[0] if turn.get("narration") else ""


# ---------------------------------------------------------------- character library
# Her own saved characters (data/library.json) plus ready-made ones shipped with the app (characters.json).
LIB_PATH = os.path.join(ROOT, "data", "library.json")
LIB_PIC_DIR = os.path.join(PIC_DIR, "library")
READY_PATH = os.path.join(ROOT, "characters.json")
LIB_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{2,40}$")
LIB_LOCK = threading.Lock()


def lib_clean(c, theme=None):
    return {"id": c["id"], "name": re.sub(r"\s+", " ", str(c.get("name", ""))).strip()[:60],
            "role": str(c.get("role", "")).strip()[:40], "persona": str(c.get("persona", "")).strip()[:1500],
            "goal": str(c.get("goal", "")).strip()[:600],
            "theme": re.sub(r"[^a-z]", "", str(theme or c.get("theme") or "romance"))[:20] or "romance"}


def load_library():
    try:
        with open(LIB_PATH, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return []


def save_library(items):
    os.makedirs(os.path.dirname(LIB_PATH), exist_ok=True)
    tmp = LIB_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=1)
    os.replace(tmp, LIB_PATH)


def ready_characters():
    try:
        with open(READY_PATH, encoding="utf-8") as f:
            return [dict(lib_clean(c), ready=True) for c in json.load(f) if LIB_ID_RE.match(str(c.get("id", "")))]
    except (OSError, ValueError):
        return []


def lib_pic_file(lid):
    if not LIB_ID_RE.match(lid):
        raise KeyError(lid)
    return os.path.join(LIB_PIC_DIR, lid + ".img")


def library_view():
    mine = load_library()
    for c in mine:
        c["pic"] = os.path.exists(lib_pic_file(c["id"]))
    return {"mine": mine, "ready": ready_characters()}


def library_save(body):
    """Save (or update, by name and genre) a character in her library, with the story's picture if given."""
    item = lib_clean(dict(body, id="x" * 12), body.get("theme"))
    if not item["name"]:
        raise ValueError("A character needs a name.")
    with LIB_LOCK:
        items = load_library()
        old = next((c for c in items if c["name"].lower() == item["name"].lower() and c["theme"] == item["theme"]), None)
        item["id"] = old["id"] if old else uuid.uuid4().hex[:12]
        item["saved"] = time.time()
        items = [c for c in items if c is not old] + [item]
        sid, cid = str(body.get("sid", "")), str(body.get("cid", ""))
        if sid and cid:
            try:
                src = pic_file(sid, cid)
                if os.path.exists(src):
                    os.makedirs(LIB_PIC_DIR, exist_ok=True)
                    shutil.copyfile(src, lib_pic_file(item["id"]))
            except KeyError:
                pass
        save_library(items[-200:])
    return item


def library_delete(lid):
    with LIB_LOCK:
        items = load_library()
        if not any(c["id"] == lid for c in items):
            raise KeyError(lid)
        save_library([c for c in items if c["id"] != lid])
        try:
            os.remove(lib_pic_file(lid))
        except (KeyError, OSError):
            pass


def adopt_library_pics(story, items):
    """Characters added from her library bring their picture into the story."""
    for raw in items if isinstance(items, list) else []:
        lid = str((raw or {}).get("lib") or "") if isinstance(raw, dict) else ""
        if not lid:
            continue
        c = find_character(cast_of(story), str(raw.get("name", "")).strip())
        try:
            src = lib_pic_file(lid)
        except KeyError:
            continue
        if c and not c.get("pic") and os.path.exists(src):
            with open(src, "rb") as f:
                data = f.read()
            if pic_type(data):
                set_pic(story, c["id"], data)


# ---------------------------------------------------------------- one-line character fill-in
FILL_ONE_FORMAT = """Use exactly this format:
NAME: <keep the given name; if none is given, invent a fitting first name, or first and last name>
PERSONALITY: <3-4 sentences: temperament, looks, background, how they treat the protagonist, and how far they go when crossed>
GOAL: <1-2 sentences: what they want or are secretly planning>"""


def fill_one(body):
    """Turn her one-line idea into a full character card (name, personality, goal). GPU held by the caller."""
    idea = str(body.get("idea", "")).strip()[:600]
    name = re.sub(r"\s+", " ", str(body.get("name", ""))).strip()[:60]
    goal = str(body.get("goal", "")).strip()[:600]
    ctx = [f"GENRE: {str(body.get('genre') or 'Romance')[:60]}"]
    sid = str(body.get("sid", ""))
    story = None
    if sid:
        try:
            story = load_story(sid)
        except KeyError:
            story = None
    if story:
        ctx.append(setup_text(story).strip())
        others = [c["name"] for c in cast_of(story) if c["name"].lower() != name.lower()]
        if others:
            ctx.append("OTHER CHARACTERS (don't reuse their names): " + ", ".join(others))
    else:
        for k, label in (("world", "WORLD / SETTING"), ("premise", "STORY"), ("me", "PROTAGONIST")):
            v = str(body.get(k, "")).strip()[:1500]
            if v:
                ctx.append(f"{label}: {v}")
    want = [f"GIVEN NAME: {name or '(none: invent one)'}", f"THE READER'S IDEA FOR THIS CHARACTER: {idea or '(none: invent a compelling character who fits the story)'}"]
    if goal:
        want.append(f"THEIR GOAL (keep it): {goal}")
    user = ("\n".join(ctx) + "\n\n" + "\n".join(want) + "\n\nWrite this character's card for the story, faithful to the "
            "reader's idea and adding vivid, specific detail. All characters are adults.\n" + FILL_ONE_FORMAT)
    raw = BACKEND.complete(chatml("system", PLANNER_SYSTEM) + chatml("user", user) + "<|im_start|>assistant\nNAME:",
                           320, 0.9)
    return parse_card("NAME:" + raw, name, goal)


def parse_card(text, name="", goal=""):
    out = {"name": name, "persona": "", "goal": goal}
    keys = {"NAME": "name", "PERSONALITY": "persona", "PERSONA": "persona", "GOAL": "goal", "GOALS": "goal"}
    cur = None
    for line in text.splitlines():
        m = re.match(r"^[\s#*\-•]*(NAME|PERSONALITY|PERSONA|GOALS?)\s*[*_]*\s*:\s*[*_]*\s*(.*)$", line, re.I)
        if m:
            cur = keys[m.group(1).upper()]
            val = m.group(2).strip()
            if cur == "name" and name:
                cur = None
                continue
            if cur == "goal" and goal:
                cur = None
                continue
            out[cur] = val
        elif cur and line.strip() and cur != "name":
            out[cur] = (out[cur] + " " + line.strip()).strip()
    out["name"] = re.sub(r"[*_\"]", "", out["name"]).strip()[:60]
    out["persona"] = out["persona"].strip(" *_")[:1500]
    out["goal"] = out["goal"].strip(" *_")[:600]
    if not out["persona"]:
        raise RuntimeError("The narrator couldn't write this character. Try again.")
    return out


# ---------------------------------------------------------------- chapters
CHRONICLE_FORMAT = """This chapter of the story has just ended. Write the rest of its chronicle, so that later chapters remember it exactly. Use exactly this format:

RELATIONSHIPS:
- <Name>: <where they stand with the protagonist at the end of this chapter, and why, in one sentence>
(one line for each important character)
OPEN THREADS:
- <a promise made, a secret still hidden or just revealed, an unanswered question, a plan in motion, unfinished business>
(write "- none" if there are none)
CHARACTERS:
- <Name>: <one sentence: who they are now and what this chapter changed about them>
(one line for each important character, not the protagonist)
SUMMARY: <4-6 sentences that retell the KEY EVENTS from the first one to the last (start with how the chapter began), then how it ended and where the protagonist's life and relationships stand now. Use names>

Only what really happened in the chapter: never invent events. Write nothing after the SUMMARY."""

CHRONICLE_EVENTS = """KEY EVENTS:
- <8-16 lines, in order from the chapter's first scene to its end: decisions, confessions, kisses, fights, betrayals, moves, gifts, promises and discoveries, each one full sentence with names>
"""

IDEAS_FORMAT = """Suggest what the next chapter could be about. Use exactly this format:

IDEAS:
1. <short name, 2-5 words>: <ONE sentence, under 30 words: what the next chapter could be about>
2. ...
3. ...
4. ...

The four ideas continue the same story with the same characters, each in a clearly different direction that fits the genre and the TONE: for example a happy milestone, an unexpected complication, a secret from the past returning, a new rival or danger, a big life change. Build on the open threads. Write nothing after the ideas."""

PART_FORMAT = """List what happened in these scenes, in order: 5-10 lines, each one full sentence with names, covering every important event, decision, confession, revelation and change in a relationship. Output only the list, one item per line starting with '- '."""


def wrap_ready(story):
    w = story.get("chapter_wrap")
    return bool(w and w.get("upto") == len(story["turns"]) and w.get("summary"))


def numbered_scenes(turns, first=1):
    """Scenes labelled [SCENE n], each with the reader's choice that led to it."""
    out, n = [], first - 1
    for t in turns:
        if t["role"] == "user":
            out.append(f"[READER CHOSE] {t['text']}")
        else:
            n += 1
            out.append(f"[SCENE {n}] {t['narration']}")
    return "\n\n".join(out)


def chapter_material(story, should_stop):
    """The current chapter for its chronicle: word for word if it fits the context, otherwise notes of its parts
    (each part summarized on its own) plus the last scenes word for word. None if interrupted."""
    cs = int(story.get("chapter_start", 0))
    turns = story["turns"][cs:]
    budget = BACKEND.context_size - 1100 - BACKEND.count(setup_text(story) + story.get("memory", "")) - 600
    full = numbered_scenes(turns)
    if BACKEND.count(full) <= budget:
        return "THE WHOLE CHAPTER, scene by scene:\n" + full
    tail = turns[-4:]
    parts, cur = [], []
    for t in turns[:-4]:
        cur.append(t)
        if BACKEND.count(scenes_text(cur)) > min(budget, 7000):
            parts.append(cur[:-1] or cur)
            cur = [] if len(cur) == 1 else [t]
    if cur:
        parts.append(cur)
    notes = []
    for i, part in enumerate(parts):
        user = f"{setup_text(story)}\nSCENES:\n{scenes_text(part)}\n\n{PART_FORMAT}"
        out = "".join(BACKEND.stream(chatml("system", MEMORY_SYSTEM) + chatml("user", user) + "<|im_start|>assistant\n-",
                                     450, 0.3, should_stop, MEMORY_STOP))
        if should_stop():
            return None
        notes.append(f"Part {i + 1}:\n" + "\n".join("- " + x.strip(" -*•") for x in ("-" + out).split("\n")
                                                     if x.strip(" -*•")))
    first = sum(1 for t in turns[:-4] if t["role"] == "narrator") + 1
    return ("THE CHAPTER (notes on its earlier parts, in order):\n" + "\n\n".join(notes)
            + "\n\nTHE LAST SCENES OF THE CHAPTER, word for word:\n" + numbered_scenes(tail, first))


def parse_chronicle(text):
    out = {"summary": "", "events": [], "bonds": [], "threads": [], "chars": []}
    keys = {"SUMMARY": "summary", "KEY EVENTS": "events", "EVENTS": "events", "RELATIONSHIPS": "bonds",
            "OPEN THREADS": "threads", "THREADS": "threads", "CHARACTERS": "chars"}
    cur = None
    for line in text.split("\n"):
        l = line.strip()
        m = re.match(r"^[#*_\s]*(SUMMARY|KEY EVENTS|EVENTS|RELATION\w*|OPEN THREADS|THREADS|CHARACTERS)[*_\s]*:(.*)$", l, re.I)
        if m:
            head = m.group(1).upper()
            cur = keys["RELATIONSHIPS" if head.startswith("RELATION") else head]
            rest = m.group(2).strip(" *_")
            if cur == "summary":
                out["summary"] = rest
            elif rest:
                out[cur].append(rest)
            continue
        if not l or not cur:
            continue
        if cur == "summary":
            out["summary"] = (out["summary"] + " " + l).strip()
            continue
        item = l.lstrip("-*•").strip()
        item = re.sub(r"^\d+[.)]\s*", "", item).replace("**", "").strip()
        item = re.sub(r"(?i)^\[?scene \d+\]?\s*[:.\-]\s*", "", item)
        if item and not item.startswith("(") and not NOTHING_RE.match(item):
            out[cur].append(item[:400])
    out["summary"] = " ".join(out["summary"].split())[:1500]
    for k, n in (("events", 30), ("bonds", 10), ("threads", 10), ("chars", 12)):
        out[k] = out[k][:n]
    return out


def chapter_events(story):
    """The events the continuity record collected while the chapter was written, in order."""
    out = []
    for x in story.get("chapter_log", []):
        for e in x["events"]:
            if e.lower() not in (o.lower() for o in out):
                out.append(e)
    return out


def make_wrap(story, should_stop=lambda: False):
    """The chapter's chronicle + four ideas for the next chapter. None if interrupted.

    The key events come from the chapter's event log (written a couple of scenes at a time, while each scene was
    fresh); a small model asked to list a whole chapter at once skips and mixes up scenes. The rest is written from
    that list, the continuity record and the last scenes word for word."""
    memory = story.get("memory", "").strip()
    events = chapter_events(story)
    cs = int(story.get("chapter_start", 0))
    if events:
        first = sum(1 for t in story["turns"][cs:-4] if t["role"] == "narrator") + 1
        material = ("THE CHAPTER'S KEY EVENTS, in order:\n" + "\n".join("- " + e for e in events)
                    + "\n\nTHE LAST SCENES OF THE CHAPTER, word for word:\n" + numbered_scenes(story["turns"][cs:][-4:], first))
        fmt, prefix = CHRONICLE_FORMAT, "RELATIONSHIPS:\n-"
    else:  # older stories: no event log yet
        material = chapter_material(story, should_stop)
        if material is None:
            return None
        fmt, prefix = CHRONICLE_EVENTS + CHRONICLE_FORMAT.split("format:", 1)[1], "KEY EVENTS:\n-"
        fmt = "This chapter of the story has just ended. Write its chronicle, so that later chapters remember it exactly. Use exactly this format:\n\n" + fmt
    user = (f"{setup_text(story)}\n" + (f"CONTINUITY RECORD:\n{memory}\n\n" if memory else "")
            + material + f"\n\n{fmt}")
    prompt = chatml("system", MEMORY_SYSTEM) + chatml("user", user) + "<|im_start|>assistant\n" + prefix
    raw = "".join(BACKEND.stream(prompt, 1100, 0.3, should_stop, MEMORY_STOP))
    if should_stop():
        return None
    chron = parse_chronicle(prefix + raw)
    if events:
        chron["events"] = events[:30]
    if not chron["summary"]:
        return None
    user = (f"{setup_text(story)}\nTHE CHAPTER THAT JUST ENDED:\n{chron['summary']}\n"
            + ("OPEN THREADS:\n" + "\n".join("- " + t for t in chron["threads"]) + "\n" if chron["threads"] else "")
            + f"\n{IDEAS_FORMAT}")
    raw = "".join(BACKEND.stream(chatml("system", PLANNER_SYSTEM) + chatml("user", user) + "<|im_start|>assistant\nIDEAS:\n1.",
                                 450, 0.8, should_stop, MEMORY_STOP))
    if should_stop():
        return None
    raw = "1." + raw
    if len(parse_ideas(raw)) < 2:
        print(f"chapter ideas unreadable: {raw[:300]!r}", flush=True)
    return dict(chron, upto=len(story["turns"]), ideas=parse_ideas(raw))


def parse_ideas(raw):
    """Four numbered ideas, also when the model ran them together on one line ("...acting.2. Name: ...")."""
    text, pos = raw, 0
    for n in (2, 3, 4):  # split only at the next number in order, right after the end of a sentence
        m = re.compile(rf"(?<=[.!?\"\u201d)])[ \t]*{n}[.)]\s+").search(text, pos)
        if not m:
            break
        text = text[:m.start()] + "\n" + text[m.start():].lstrip(" \t")
        pos = m.start() + 2
    ideas = []
    for line in text.split("\n"):
        cm = CHOICE_RE.match(line)
        if cm and len(ideas) < 4:
            idea = re.sub(r"^(next chapter|chapter \d+|idea \d*)\s*[:\-\u2013]\s*", "", cm.group(2).strip().strip("*"), flags=re.I)
            idea = re.sub(r'^["\u201c](.{2,60}?)["\u201d]\s*:', r"\1:", idea.replace("**", ""))
            ideas.append(idea.strip())
    return ideas


def start_chapter(story, premise, when):
    """Close the current chapter and set up the next one (its plan is written with its first scene)."""
    turns = story["turns"]
    wrap = story["chapter_wrap"]
    n = chapter_no(story)
    story.setdefault("chapters", []).append({
        "n": n, "title": story.get("chapter_title") or (story["title"] if n == 1 else ""),
        "premise": story.get("chapter_premise") or story["setup"].get("premise", ""),
        "summary": wrap["summary"], "events": wrap.get("events", []), "bonds": wrap.get("bonds", []),
        "threads": wrap.get("threads", []), "start": int(story.get("chapter_start", 0)), "end": len(turns)})
    # Each character keeps a line on where the chapter left them (their notes carry into every chapter).
    cast = cast_of(story)
    for line in wrap.get("chars", []):
        name, _, what = line.partition(":")
        c = find_character(cast, name.strip(" *"))
        if c and what.strip() and not c.get("died"):
            c.setdefault("notes", []).append(f"After Chapter {n}: {what.strip()[:280]}")
    # Carry over who is who and what is true; the events now live in the chapter chronicle.
    mem = parse_memory(story.get("memory", ""))
    mem["events"], mem["situation"] = [], ""
    if wrap.get("bonds"):
        mem["bonds"] = "; ".join(wrap["bonds"])[:900]
    set_memory(story, render_memory(mem), len(turns))
    story.update({"chapter": n + 1, "chapter_start": len(turns), "chapter_premise": premise, "chapter_when": when,
                  "chapter_title": "", "plan": "", "plan_at": 0, "finished": False, "chapter_log": []})
    story.pop("chapter_wrap", None)


def gpu_first(fn):
    """Run fn() on the GPU ahead of background upkeep (which steps aside)."""
    with WAITING_LOCK:
        WAITING[0] += 1
    try:
        GEN_LOCK.acquire()
    finally:
        with WAITING_LOCK:
            WAITING[0] -= 1
    try:
        return fn()
    finally:
        GEN_LOCK.release()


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
        if n > (4_000_000 if self.path.endswith("/pic") else 200_000):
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
                                   "busy": GEN_LOCK.locked(), "auth": bool(password()), "engine": MODEL["engine"],
                                   "model": MODEL["name"], "features": ["scene_pic", "library", "fill", "tone"],
                                   "tones": {k: v["name"] for k, v in TONES.items()},
                                   "draw": MODEL["state"] == "ready" and BACKEND.can_draw()})
        if path == "/api/stories":
            return self.send_json(list_stories())
        if path == "/api/library":
            return self.send_json(library_view())
        m = re.match(r"^/api/stories/([^/]+)/pic/([^/]+)$", path) or re.match(r"^/api/library/([^/]+)/pic$", path)
        if m:
            try:
                with open(pic_file(*m.groups()) if len(m.groups()) == 2 else lib_pic_file(m.group(1)), "rb") as f:
                    data = f.read()
            except (KeyError, OSError):
                return self.send_json({"error": "no picture"}, 404)
            self.send_response(200)
            self.send_header("Content-Type", pic_type(data) or "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "private, max-age=31536000")  # the page asks with ?v=<version>
            self.end_headers()
            return self.wfile.write(data)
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
        lm = re.match(r"^/api/library/([^/]+)$", urlparse(self.path).path)
        if lm:
            try:
                library_delete(lm.group(1))
            except KeyError:
                return self.send_json({"error": "not found"}, 404)
            return self.send_json(library_view())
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
        shutil.rmtree(os.path.join(PIC_DIR, sid), ignore_errors=True)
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
            setup = {k: str(body.get(k, "")).strip()[:4000] for k in ("name", "about", "genre", "premise", "world")}
            setup["theme"] = re.sub(r"[^a-z]", "", str(body.get("theme", "romance")))[:20] or "romance"
            setup["tone"] = body.get("tone") if body.get("tone") in TONES else "soft"
            if not setup["premise"]:
                return self.send_json({"error": "Tell me what the story is about."}, 400)
            title = str(body.get("title") or setup["premise"]).strip().split("\n")[0][:80]
            story = {"id": uuid.uuid4().hex, "title": title, "created": time.time(), "updated": time.time(),
                     "setup": setup, "notes": "", "plan": "", "turns": [], "free_text": bool(body.get("free_text", True)),  # free text unless she asks for suggestions
                     "cast": clean_cast(body.get("cast"))}
            if not body.get("title"):
                story["auto_title"] = title  # replaced by the narrator's title once the plan is written
            with STORY_LOCK:
                adopt_library_pics(story, body.get("cast"))
                save_story(story)
            return self.send_json(story)

        m = re.match(r"^/api/stories/([^/]+)/pic$", path)
        if m:
            return self.picture(m.group(1), body)
        if path == "/api/library":
            try:
                library_save(body)
            except ValueError as e:
                return self.send_json({"error": str(e)}, 400)
            return self.send_json(library_view())
        if path == "/api/fillcard":
            return self.fill_card(body)
        m = re.match(r"^/api/stories/([^/]+)/scenepic$", path)
        if m:
            return self.scene_picture(m.group(1), body)

        m = re.match(r"^/api/stories/([^/]+)/(turn|retry|undo|update|stop|choices|ideas|chapter)$", path)
        if not m:
            return self.send_json({"error": "not found"}, 404)
        sid, action = m.groups()

        if action == "stop":
            job = JOBS.get(sid)
            if job:
                job.stop = True
            return self.send_json({"ok": True})

        if action == "choices":
            return self.other_choices(sid)
        if action in ("ideas", "chapter"):
            return self.chapter_action(sid, action, body)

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
                if "finished" in body:
                    story["finished"] = bool(body["finished"])
                if "free_text" in body:
                    story["free_text"] = bool(body["free_text"])
                if body.get("tone") in TONES:
                    story["setup"]["tone"] = body["tone"]
                if "cast" in body:  # her edits to the characters
                    old = cast_of(story)
                    story["cast"] = clean_cast(body["cast"], old, started=bool(story["turns"]))
                    adopt_library_pics(story, body["cast"])
                    kept = {c["id"] for c in story["cast"]}
                    for c in old:  # a removed character's picture goes too
                        if c["id"] not in kept:
                            try:
                                os.remove(pic_file(sid, c["id"]))
                            except (KeyError, OSError):
                                pass
                if "memory" in body:  # her corrections to what the narrator remembers
                    set_memory(story, str(body["memory"])[:8000], story.get("memory_upto", 0))
                save_story(story)
                story["job"] = busy
                return self.send_json(story)

            if busy:
                return self.send_json({"error": "This story is still being written. Wait or press Stop."}, 409)

            turns = story["turns"]
            if action == "undo" and len(turns) <= int(story.get("chapter_start", 0)) + 1:
                if story.get("chapters"):
                    return self.send_json({"error": f"This is where Chapter {chapter_no(story)} begins. "
                                                    "Use \u201cRewrite last scene\u201d to try another opening."}, 400)
            if action == "undo":
                if turns and turns[-1]["role"] == "narrator":
                    drop_scene_pic(sid, turns.pop())
                if turns and turns[-1]["role"] == "user":
                    turns.pop()
                rewind_memory(story)
                save_story(story)
                story["job"] = None
                return self.send_json(story)

            if action == "retry":
                if turns and turns[-1]["role"] == "narrator" and len(turns) > int(story.get("chapter_start", 0)):
                    drop_scene_pic(sid, turns.pop())
                rewind_memory(story)
            elif action == "turn":
                text = str(body.get("action", "")).strip()[:2000]
                opening = bool(story.get("chapters")) and len(turns) == int(story.get("chapter_start", 0))
                if turns and turns[-1].get("ending") and not opening:
                    return self.send_json({"error": "This chapter has ended. Start a new chapter to continue."}, 400)
                if body.get("finale"):
                    if turns and turns[-1]["role"] == "user":
                        turns.pop()
                    turns.append({"role": "user", "text": text or "Bring this chapter to its ending.", "finale": True})
                elif text:
                    if turns and turns[-1]["role"] == "user":
                        turns.pop()  # replace a dangling action from a stopped/failed scene
                    turns.append({"role": "user", "text": text})
                elif turns and turns[-1]["role"] == "narrator" and not opening:
                    return self.send_json({"error": "Choose or write an action."}, 400)
            if MODEL["state"] != "ready":
                return self.send_json({"error": f"Model is {MODEL['state']}. {MODEL['error'] or 'Please wait.'}"}, 503)
            save_story(story)  # the chosen action is saved right away
            job = start_job(story)
        return self.watch(job)

    def chapter_action(self, sid, action, body):
        """ideas: the chapter summary + suggestions (cached). chapter: start the next chapter."""
        if job_status(sid):
            return self.send_json({"error": "The narrator is busy. Try again in a moment."}, 409)
        try:
            story = load_story(sid)
        except KeyError:
            return self.send_json({"error": "not found"}, 404)
        if not (story["turns"] and story["turns"][-1].get("ending")):
            return self.send_json({"error": "This chapter hasn't ended yet."}, 400)
        premise = str(body.get("premise", "")).strip()[:4000]
        if action == "chapter" and not premise:
            return self.send_json({"error": "Tell me how the next chapter should go."}, 400)
        need_memory = action == "chapter" and story.get("memory_upto", 0) < len(story["turns"])
        if not wrap_ready(story) or need_memory:
            if MODEL["state"] != "ready":
                return self.send_json({"error": "The narrator isn't ready yet."}, 503)

            def catch_up():
                st = load_story(sid)
                if action == "chapter" and st.get("memory_upto", 0) < len(st["turns"]):
                    st = update_memory(sid, st, lambda: False) or st  # the last scenes' facts must carry over
                if not wrap_ready(st):
                    wrap = make_wrap(st)
                    if not wrap:
                        return None
                    with STORY_LOCK:
                        st = load_story(sid)
                        st["chapter_wrap"] = wrap
                        save_story(st)
                return st
            try:
                story = gpu_first(catch_up)
            except Exception as e:  # noqa: BLE001
                return self.send_json({"error": f"Couldn't reach the narrator: {e}"}, 502)
            if not story:
                return self.send_json({"error": "The narrator lost its train of thought. Try again."}, 502)
        if action == "ideas":
            w = story["chapter_wrap"]
            return self.send_json({"summary": w["summary"], "events": w.get("events", []), "threads": w.get("threads", []),
                                   "ideas": w["ideas"], "chapter": chapter_no(story) + 1})
        with STORY_LOCK:
            story = load_story(sid)
            if not wrap_ready(story):
                return self.send_json({"error": "The story changed. Try again."}, 409)
            start_chapter(story, premise, str(body.get("when", "")).strip()[:200])
            save_story(story)
        story["job"] = None
        return self.send_json(story)

    def picture(self, sid, body):
        """Set her own picture for someone ("me" or a character id), or remove it (a new one is drawn later)."""
        who = str(body.get("who", ""))
        raw = body.get("data")
        data = None
        if raw:
            try:
                data = base64.b64decode(str(raw).split(",", 1)[-1], validate=False)
            except ValueError:
                return self.send_json({"error": "That picture couldn't be read."}, 400)
            if not pic_type(data) or len(data) > 3_000_000:
                return self.send_json({"error": "Please choose a JPEG, PNG or WebP picture under 3 MB."}, 400)
        with STORY_LOCK:
            try:
                story = load_story(sid)
                set_pic(story, who, data)
            except KeyError:
                return self.send_json({"error": "not found"}, 404)
            save_story(story)
        story["job"] = job_status(sid)
        return self.send_json(story)

    def scene_picture(self, sid, body):
        """Draw a picture of one scene (or with remove: true, delete it)."""
        try:
            story = load_story(sid)
            i = int(body.get("i", -1))
        except (KeyError, ValueError, TypeError):
            return self.send_json({"error": "not found"}, 404)
        if not 0 <= i < len(story["turns"]) or story["turns"][i]["role"] != "narrator":
            return self.send_json({"error": "There is no scene there."}, 400)
        if body.get("remove"):
            with STORY_LOCK:
                story = load_story(sid)
                drop_scene_pic(sid, story["turns"][i])
                save_story(story)
            return self.send_json({"pic": None})
        if MODEL["state"] != "ready":
            return self.send_json({"error": "The narrator isn't connected yet."}, 503)
        if not BACKEND.can_draw():
            return self.send_json({"error": "KoboldCpp has no image model loaded, so it can't draw."}, 400)
        if (sid, i) in SCENE_DRAWING:
            return self.send_json({"error": "This scene is already being drawn."}, 409)
        SCENE_DRAWING.add((sid, i))
        try:
            pic = gpu_first(lambda: draw_scene(sid, i))
        except Exception as e:  # noqa: BLE001
            return self.send_json({"error": f"Couldn't draw it: {e}"}, 502)
        finally:
            SCENE_DRAWING.discard((sid, i))
        return self.send_json({"pic": pic})

    def fill_card(self, body):
        """Write a whole character card from her one-line idea."""
        if MODEL["state"] != "ready":
            return self.send_json({"error": "The narrator isn't connected yet."}, 503)
        try:
            return self.send_json(gpu_first(lambda: fill_one(body)))
        except Exception as e:  # noqa: BLE001
            return self.send_json({"error": f"Couldn't fill it in: {e}"}, 502)

    def other_choices(self, sid):
        """Write four new options for the latest scene (she didn't like the ones offered)."""
        if MODEL["state"] != "ready" or job_status(sid):
            return self.send_json({"error": "The narrator is busy. Try again in a moment."}, 409)
        try:
            story = load_story(sid)
        except KeyError:
            return self.send_json({"error": "not found"}, 404)
        last = story["turns"][-1] if story["turns"] else None
        if not last or last["role"] != "narrator":
            return self.send_json({"error": "There is no scene to choose from yet."}, 400)
        if last.get("ending"):
            return self.send_json({"error": "This chapter has ended."}, 400)
        # Every option already shown for this scene. They are NOT put in the prompt: a small model copies
        # what it is shown. Instead it writes eight fresh ones and the repeats are filtered out here.
        seen = list(dict.fromkeys((last.get("seen_choices") or []) + (last.get("choices") or [])))
        view = dict(story, turns=story["turns"][:-1] + [dict(last, choices=[])])
        ask = ("(Out of character: list EIGHT distinct options for what I could do next, as a numbered list. Each one "
               "leads somewhere different: bold, tender, cunning, reckless, unexpected. Each is ONE short sentence "
               "starting with a verb, with no dialogue. Write nothing else.)")
        fresh = []
        try:
            for attempt in range(2):
                with WAITING_LOCK:
                    WAITING[0] += 1  # background upkeep steps aside
                with GEN_LOCK:
                    with WAITING_LOCK:
                        WAITING[0] -= 1
                    raw = BACKEND.complete(build_prompt(view, extra_user=ask, assistant_prefix="1."), 360,
                                           1.05 + 0.1 * attempt)
                for c in parse_options("1." + raw):
                    if not any(similar(c, x) for x in seen + fresh):
                        fresh.append(c)
                if len(fresh) >= 4:
                    break
        except Exception as e:  # noqa: BLE001
            return self.send_json({"error": f"Couldn't reach the narrator: {e}"}, 502)
        choices = fresh[:4]
        if len(choices) < 2:
            return self.send_json({"error": "The narrator is out of new ideas for this moment. Try writing your own."}, 502)
        with STORY_LOCK:
            story = load_story(sid)
            if story["turns"] and story["turns"][-1]["role"] == "narrator":
                story["turns"][-1]["choices"] = choices
                story["turns"][-1]["seen_choices"] = (seen + choices)[-40:]
                save_story(story)
        return self.send_json({"choices": choices})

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
