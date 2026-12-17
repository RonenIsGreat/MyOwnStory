"""Stories on disk, one JSON file each.

A story is its turns (what she wrote, what the narrator wrote) plus what is remembered about them. Everything
remembered carries the turn it came from, so undoing a scene also forgets what that scene taught (see memory.rewind).
"""
import glob
import json
import os
import re
import threading
import time
import uuid

from .config import DATA_DIR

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
        return {**empty_story(), **json.load(f)}


def save_story(story):
    story["updated"] = time.time()
    p = story_path(story["id"])
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(story, f, ensure_ascii=False, indent=1)
    os.replace(tmp, p)


def empty_story():
    """What every story has, besides its id, title and setup."""
    return {"turns": [], "notes": "", "cast": [], "free_text": True, "memories": [], "mem_upto": 0, "blocks": [], "facts": [],
            "events": [], "not_cast": []}


def scene_count(story):
    return sum(1 for t in story["turns"] if t["role"] == "narrator")


def my_name(story):
    return story["setup"].get("name") or "the protagonist"


def list_stories(job_status):
    out = []
    for p in glob.glob(os.path.join(DATA_DIR, "*.json")):
        try:
            with open(p, encoding="utf-8") as f:
                s = json.load(f)
            last = next((t["narration"] for t in reversed(s["turns"]) if t["role"] == "narrator"), "")
            out.append({"id": s["id"], "title": s["title"], "updated": s["updated"], "turns": len(s["turns"]),
                        "preview": last[:160], "scenes": scene_count(s), "job": job_status(s["id"]),
                        "theme": s["setup"].get("theme", "romance")})
        except Exception:  # noqa: BLE001
            pass
    return sorted(out, key=lambda s: -s["updated"])
