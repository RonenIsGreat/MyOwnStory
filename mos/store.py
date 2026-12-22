"""Stories on disk, one JSON file each.

A story is its turns (what she wrote, what the narrator wrote), its characters and her notes. Once it is too long for the
narrator to read whole, its oldest scenes are also kept as short paragraphs (see memory).
"""
import glob
import json
import os
import re
import shutil
import threading
import time
import uuid

from .config import DATA_DIR, PIC_DIR

STORY_LOCK = threading.RLock()
ID_RE = re.compile(r"^[a-f0-9]{32}$")


def new_id():
    return uuid.uuid4().hex[:12]


def story_path(sid):
    if not ID_RE.match(sid):
        raise KeyError(sid)
    return os.path.join(DATA_DIR, sid + ".json")


def load_story(sid):
    p = story_path(sid)
    if not os.path.exists(p):
        raise KeyError(sid)
    with open(p, encoding="utf-8") as f:
        story = {**empty_story(), **json.load(f)}
    # What the narrator itself noted down in older versions is no longer used: only what she wrote or pinned stays.
    for k in ("memories", "mem_upto", "not_cast"):
        story.pop(k, None)
    story["facts"] = [f for f in story["facts"] if f.get("mine") or f.get("pin") or f.get("at") == 0]
    return story if story["me"] else with_player(story)


def save_story(story):
    story["updated"] = time.time()
    p = story_path(story["id"])
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(story, f, ensure_ascii=False, indent=1)
    os.replace(tmp, p)


def with_player(story):
    """Stories from before the player was one of the characters: move them from the setup into the cast."""
    sid, setup = story["id"], story["setup"]
    story["me"] = sid[:12]
    story["cast"].insert(0, {"id": story["me"], "name": setup.pop("name", ""), "persona": setup.pop("about", ""),
                             "pic": story.pop("me_pic", None)})
    old, new = (os.path.join(PIC_DIR, sid, who + ".img") for who in ("me", story["me"]))
    if os.path.exists(old) and not os.path.exists(new):
        shutil.copyfile(old, new)
    return story


def empty_story():
    """What every story has, besides its id, title and setup. me: the id of the character she plays."""
    return {"me": "", "turns": [], "notes": "", "cast": [], "free_text": True, "blocks": [], "facts": [],
            "events": []}


def scene_count(story):
    return sum(1 for t in story["turns"] if t["role"] == "narrator")


def player(story):
    """The character she plays."""
    return next(c for c in story["cast"] if c["id"] == story["me"])


def my_name(story):
    return player(story)["name"] or "the protagonist"


def list_stories(job_status):
    out = []
    for p in glob.glob(os.path.join(DATA_DIR, "*.json")):
        try:
            with open(p, encoding="utf-8") as f:
                s = json.load(f)
            last = next((t["narration"] for t in reversed(s["turns"]) if t["role"] == "narrator"), "")
            out.append({"id": s["id"], "title": s["title"], "updated": s["updated"], "turns": len(s["turns"]),
                        "preview": last[:160], "scenes": scene_count(s), "job": job_status(s["id"]),
                        "theme": s["setup"].get("theme", "romance"), "look": s["setup"].get("look", ""),
                        "branch_of": (s.get("branch_of") or {}).get("title")})
        except Exception:  # noqa: BLE001
            pass
    return sorted(out, key=lambda s: -s["updated"])
