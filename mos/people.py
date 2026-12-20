"""The characters: their cards, finding them in text, and the library of reusable characters."""
import json
import os
import re
import shutil
import threading
import time

from .config import CFG, DATA_ROOT, PIC_DIR, ROOT
from .llm import BACKEND, chatml, setting
from .store import load_story, new_id
from .text import trim_unfinished

TITLES = {"dr", "mr", "mrs", "ms", "miss", "lady", "lord", "sir", "king", "queen", "prince", "princess", "captain",
          "detective", "professor", "aunt", "uncle", "father", "mother", "sister", "brother", "the", "von", "van", "de",
          "la", "el", "of", "jr", "sr", "duke", "count", "countess", "baron", "officer", "agent", "doctor"}


def name_parts(name):
    """The words of a name worth looking for in a text: "Dr. Adrian Hale" -> ["Adrian", "Hale"]."""
    words = re.findall(r"[^\W\d_][\w'’\-]*", name)
    parts = [w for w in words if w.lower() not in TITLES and len(w) > 1]
    return parts or words


def named_in(name, text):
    return any(re.search(r"\b" + re.escape(w) + r"\b", text, re.I if w.islower() else 0) for w in name_parts(name))


def cast_of(story):
    """Everyone but the character she plays."""
    return [c for c in story["cast"] if c["id"] != story["me"]]


def on_stage(story, text):
    """Living characters the text names, in cast order."""
    return [c for c in cast_of(story) if not c.get("died") and named_in(c["name"], text)]


def find_character(cast, name):
    n = " ".join(name.lower().split())
    for c in cast:
        if c["name"].lower() == n:
            return c
    mine = [w.lower() for w in name_parts(name)]
    if not mine:
        return None
    for c in cast:  # "Damien" matches "Damien Cross", and the other way around
        theirs = [w.lower() for w in name_parts(c["name"])]
        if theirs and (theirs[0] == mine[0] or (len(mine) == 1 and mine[0] in theirs)
                       or (len(theirs) == 1 and theirs[0] in mine)):
            return c
    return None


def one_line(v, n):
    return re.sub(r"\s+", " ", str(v or "")).strip()[:n]


def clean_cast(items, old=(), begun=False):
    """Validate the cast from the page: (characters, id of the one she plays or None). Characters added after the story
    began get introduced by the narrator. Only her own may have no name."""
    out, me = [], None
    for c in items if isinstance(items, list) else []:
        if not isinstance(c, dict):
            continue
        name = one_line(c.get("name"), 60)
        mine = bool(c.get("me")) and not me
        if not (name or mine) or name.lower() in (x["name"].lower() for x in out):
            continue
        prev = next((o for o in old if c.get("id") and o.get("id") == c.get("id")), None)
        item = dict(prev) if prev else {"id": new_id()}
        item["name"] = name
        persona = str(c.get("persona", "")).strip()[:1500]
        if prev and prev.get("auto") and persona != prev.get("persona"):
            item.pop("auto")  # she made this character hers: undoing a scene must not remove them
        item["persona"] = persona
        died = one_line(c.get("died"), 200)
        if died and not mine:
            item["died"] = died
        else:
            item.pop("died", None)
            item.pop("died_at", None)
        if begun and not prev:
            item["introduce"] = True
        if mine:
            me = item["id"]
            item.pop("introduce", None)
            item.pop("auto", None)
            out.insert(0, item)
        else:
            out.append(item)
    return out[:20], me


# ---------------------------------------------------------------- character library
# Her own saved characters (data/library.json) plus ready-made ones shipped with the app (characters.json).
LIB_PATH = os.path.join(DATA_ROOT, "library.json")
LIB_PIC_DIR = os.path.join(PIC_DIR, "library")
READY_PATH = os.path.join(ROOT, "characters.json")
LIB_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{2,40}$")
LIB_LOCK = threading.Lock()


def lib_clean(c, theme=None):
    return {"id": c["id"], "name": one_line(c.get("name"), 60), "role": str(c.get("role", "")).strip()[:40],
            "persona": str(c.get("persona", "")).strip()[:1500],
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


def library_save(body, pic_file):
    """Save a character in her library and return it. Updates the one with this id, or else with the same name and genre.
    With sid and cid, the picture comes from that story."""
    item = lib_clean(dict(body, id="x" * 12), body.get("theme"))
    if not item["name"]:
        raise ValueError("A character needs a name.")
    with LIB_LOCK:
        items = load_library()
        old = next((c for c in items if c["id"] == body.get("id")), None) or next(
            (c for c in items if c["name"].lower() == item["name"].lower() and c["theme"] == item["theme"]), None)
        item["role"] = item["role"] or (old or {}).get("role", "")
        item["id"] = old["id"] if old else new_id()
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


def library_pic(lid, data):
    """Set (or with None remove) a saved character's picture."""
    with LIB_LOCK:
        items = load_library()
        item = next((c for c in items if c["id"] == lid), None)
        if not item:
            raise KeyError(lid)
        if data:
            os.makedirs(LIB_PIC_DIR, exist_ok=True)
            with open(lib_pic_file(lid), "wb") as f:
                f.write(data)
        elif os.path.exists(lib_pic_file(lid)):
            os.remove(lib_pic_file(lid))
        item["saved"] = time.time()  # also the picture's version
        save_library(items)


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


# ---------------------------------------------------------------- one-line character fill-in
FILL_SYSTEM = ("You create vivid, believable characters for an interactive story. Be specific and concrete. This is "
               "fiction for an adult who opted in. All characters are adults.")
FILL_FORMAT = """Use exactly this format:
NAME: <keep the given name; if none is given, invent a fitting first name, or first and last name>
PERSONALITY: <3-4 sentences: temperament, looks, background, how they speak, how they treat the protagonist, and how they react when crossed>"""


def fill_one(body, setup_text):
    """Turn her one-line idea into a full character card (name and personality). GPU held by the caller."""
    idea = str(body.get("idea", "")).strip()[:600]
    name = one_line(body.get("name"), 60)
    ctx = [f"GENRE: {str(body.get('genre') or 'Romance')[:60]}"]
    story = None
    if body.get("sid"):
        try:
            story = load_story(str(body["sid"]))
        except KeyError:
            pass
    if story:
        ctx.append(setup_text(story).strip())
        others = [c["name"] for c in story["cast"] if c["name"] and c["name"].lower() != name.lower()]
        if others:
            ctx.append("OTHER CHARACTERS (don't reuse their names): " + ", ".join(others))
    else:
        for k, label in (("world", "WORLD / SETTING"), ("premise", "STORY"), ("me", "PROTAGONIST")):
            v = str(body.get(k, "")).strip()[:1500]
            if v:
                ctx.append(f"{label}: {v}")
    user = ("\n".join(ctx) + f"\n\nGIVEN NAME: {name or '(none: invent one)'}\nTHE READER'S IDEA FOR THIS CHARACTER: "
            f"{idea or '(none: invent a compelling character who fits the story)'}\n\nWrite this character's card for "
            "the story, faithful to the reader's idea and adding vivid, specific detail.\n"
            + (FILL_FORMAT.replace("the protagonist", "others") if body.get("player") else FILL_FORMAT))
    raw = "".join(BACKEND.stream(chatml("system", FILL_SYSTEM) + chatml("user", user) + "<|im_start|>assistant\nNAME:",
                                 280, setting("temperature", 1.0), what="character card"))
    return parse_card("NAME:" + raw, name)


def parse_card(text, name=""):
    out = {"name": "", "persona": ""}
    cur = None
    for line in text.splitlines():
        m = re.match(r"^[\s#*\-•]*(NAME|PERSONALITY|PERSONA|[A-Z ]{3,20})\s*[*_]*\s*:\s*[*_]*\s*(.*)$", line)
        if m:
            cur = {"NAME": "name", "PERSONALITY": "persona", "PERSONA": "persona"}.get(m.group(1))
            if cur:
                out[cur] = m.group(2).strip()
        elif cur == "persona" and line.strip():
            out[cur] = (out[cur] + " " + line.strip()).strip()
    out["name"] = name or re.sub(r"[*_\"]", "", out["name"]).strip()[:60]
    out["persona"] = trim_unfinished(out["persona"].strip(" *_"))[:1500]
    if not out["persona"]:
        raise RuntimeError("The narrator couldn't write this character. Try again.")
    return out
