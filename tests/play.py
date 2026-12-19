"""Plays a story against the real model and prints what it wrote and remembers. Not a unit test: it loads the real model (run it with .venv\Scripts\python).

    python tests/play.py            (uses a temporary data folder)
"""
import os
import sys
import tempfile
import time
import uuid

os.environ.setdefault("STORY_DATA", tempfile.mkdtemp(prefix="mystory-"))
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout.reconfigure(encoding="utf-8")
import server  # noqa: E402
from mos import prompts  # noqa: E402
from mos.llm import BACKEND  # noqa: E402
from mos.people import clean_cast  # noqa: E402
from mos.store import empty_story, load_story, save_story  # noqa: E402

SETUP = {"genre": "Romance", "theme": "romance", "tone": "soft",
         "length": "short", "world": "", "premise": "I restore an old diary for Damien Cross, a nightclub owner everyone in "
         "the city is afraid of, and he keeps finding excuses to visit my workshop."}
CAST = [{"name": "Lena", "persona": "28, a bookbinder, sharp-tongued", "me": True},
        {"name": "Damien Cross", "persona": "Owner of the Blackwater nightclub, mid-thirties, dark hair, grey eyes, always in "
         "a long black coat. Dry, controlled, secretly funny. Protective; goes quiet when he is angry."},
        {"name": "Mia Torres", "persona": "Lena's best friend: big curls, loud laugh, no filter. Distrusts Damien."}]


def new_story(setup=None, cast=None, **extra):
    story = dict(empty_story(), id=uuid.uuid4().hex, title="Test", auto_title="Test", created=time.time(),
                 setup=dict(SETUP, **(setup or {})), **extra)
    story["cast"], story["me"] = clean_cast(CAST if cast is None else cast)
    save_story(story)
    return story


def play(sid, action=None, show=True):
    """One turn plus all background upkeep, like a reader who takes her time. Returns the scene."""
    story = load_story(sid)
    if action:
        story["turns"].append({"role": "user", "text": action})
        save_story(story)
    job = server.Job(story)
    t0 = time.time()
    job.run()
    t1 = time.time()
    for ev in job.events:
        if ev["type"] == "error":
            raise RuntimeError(ev["text"])
    turn = job.events[-1]["turn"]
    time.sleep(0.2)
    server.maintain(sid)
    if show:
        print(f"\n> {action or '(opening)'}\n{turn['narration']}\n   [{len(turn['narration'].split())} words, {t1 - t0:.1f}s + {time.time() - t1:.1f}s upkeep]")
    return turn["narration"]


def show_memory(sid):
    s = load_story(sid)
    print("\n================ MEMORY of", s["title"])
    for b in s["blocks"]:
        print(f"BLOCK {b['from']}-{b['to']}: {b['text']}")
    for m in s["memories"]:
        print(f"MEM {m['from']}-{m['to']}: {m['text']}")
    for f in s["facts"]:
        print("FACT", f["text"])
    for c in s["cast"]:
        print("CAST", c["name"], "| auto" if c.get("auto") else "", "|", c["persona"][:120], "| died: " + c["died"] if c.get("died") else "")
    for e in s["events"]:
        print("EVENT", e)


if __name__ == "__main__":
    BACKEND.ready()
    server.CFG["portraits"] = False
    sid = new_story()["id"]
    play(sid)
    for a in ["I hand him the diary and tell him the spine was stitched by my grandmother, Ottilie.",
              "I ask him whose diary it is.",
              "I make coffee and tell him I'm allergic to almonds, so no pastries from the Greek place.",
              "I give him my spare key with the little brass owl on it, in case he wants to check on the diary at night.",
              "Mia walks in and sees us standing close. I introduce them.",
              "After Mia leaves I ask him if he'd like to have dinner on Saturday at the Blue Door.",
              "At dinner on Saturday, I kiss him.",
              "I tell him I got evicted: the landlord sold my flat on Mill Lane.",
              "I say yes, I'll move in with him, top floor at Harbour Street. I bring my boxes the next morning.",
              "I ask him what was on the key I gave him.",
              "I ask him if he remembers my grandmother's name.",
              "I ask him where I live these days.",
              "I unpack my books and ask where we should put them."]:
        play(sid, a)
    show_memory(sid)
    print("\n================ LAST PROMPT\n" + prompts.build_prompt(load_story(sid)))
