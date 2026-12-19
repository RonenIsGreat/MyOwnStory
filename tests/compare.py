"""Plays the same short romance-comedy with each model, to compare them. Not a unit test: it loads the models.

    .venv\\Scripts\\python tests\\compare.py impish magmell     (model keys from config.json; uses a temporary data folder)
"""
import os
import sys
import tempfile
import time

os.environ.setdefault("STORY_DATA", tempfile.mkdtemp(prefix="mystory-"))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout.reconfigure(encoding="utf-8")
from play import new_story, play, show_memory  # noqa: E402

import server  # noqa: E402
from mos import prompts  # noqa: E402
from mos.llm import BACKEND, GEN_LOCK, models  # noqa: E402
from mos.store import load_story  # noqa: E402

ACTIONS = ["I hand him the diary and tell him that if he spills coffee on it, I'll have him banned from my workshop.",
           "I ask why a man who owns a nightclub cares so much about a dead woman's diary.",
           "Mia bursts in with takeout and stops dead when she sees him. I pretend this is perfectly normal.",
           "Later, when we're alone, I find a pressed rose between the pages and hold it up to him.",
           "I tell him he can stay for dinner, but only if he admits he's terrible at small talk."]


def run(key):
    print(f"\n\n######################## {models()[key].get('name')} ({key})")
    with GEN_LOCK:
        t0 = time.time()
        BACKEND.use(key)
        print(f"loaded in {time.time() - t0:.1f} s")
    sid = new_story(setup={"model": key})["id"]
    words = []
    for action in [None] + ACTIONS:
        words.append(len(play(sid, action).split()))
    print("\n================ OPTIONS", prompts.make_options(load_story(sid)))
    print(f"words per scene: {words}")
    show_memory(sid)


if __name__ == "__main__":
    server.CFG["portraits"] = False
    for k in sys.argv[1:]:
        run(k)
