"""How a story is remembered: the chat itself, word for word, for as long as it fits in what the narrator can read.

Only when it no longer fits, its oldest scenes are retold as one paragraph (story["blocks"]), written once. Nothing else is
noted down by the model: no facts, no new characters, no deaths. story["facts"] are the notes she wrote herself.

A block carries the turns it covers, so undoing or changing one of those scenes brings the scenes themselves back.
"""
import time

from .llm import BACKEND, log, wanted
from .questions import retell
from .store import STORY_LOCK, load_story, my_name, new_id, save_story
from .turns import as_played, is_scene, scenes_text

CHUNK_TOKENS = 2500  # about this much of the story becomes one paragraph
KEEP_TURNS = 6  # the newest turns are never retold


def told_upto(story):
    """The first turn the narrator still reads word for word: everything before it is in the blocks."""
    return max((x["to"] for x in story["blocks"]), default=0)


def next_chunk(story):
    """The oldest scenes not yet retold, as (from, to), or None when only the newest are left. Ends after a scene."""
    a, turns, size, end = told_upto(story), story["turns"], 0, None
    for i in range(a, len(turns) - KEEP_TURNS):
        size += BACKEND.count(turns[i].get("narration") or turns[i].get("text") or "")
        if is_scene(turns[i]):
            end = i + 1
            if size >= CHUNK_TOKENS:
                break
    return (a, end) if end else None


def shorten(sid, story, stop=wanted):
    """Retell the oldest scenes as one paragraph and return the saved story. Call while holding the GPU. Raises
    Interrupted when a scene needs it; nothing is saved then."""
    chunk = next_chunk(story)
    if not chunk:
        return story
    a, b = chunk
    t0 = time.time()
    text = scenes_text(story["turns"][a:b], my_name(as_played(story, story["turns"][a])))
    short = retell(my_name(as_played(story, story["turns"][a])), text, stop)
    if not short:
        raise RuntimeError("The narrator couldn't sum up the oldest scenes. Try again.")
    with STORY_LOCK:
        fresh = load_story(sid)
        if told_upto(fresh) != a or fresh["turns"][a:b] != story["turns"][a:b]:
            return fresh  # undone or changed meanwhile
        fresh["blocks"].append({"id": new_id(), "from": a, "to": b, "text": short})
        save_story(fresh)
    log(f"DONE  retold turns {a}-{b} of {sid[:8]} in {len(short.split())} words, {time.time() - t0:.1f}s")
    return fresh


# ---------------------------------------------------------------- undo and her own edits
def rewind(story, n=None):
    """Forget what was retold from after the first n turns (default: from scenes that no longer exist)."""
    n = len(story["turns"]) if n is None else n
    story["blocks"] = [x for x in story["blocks"] if x["to"] <= n]


def changed(story, i):
    """She changed the text of turn i: the paragraphs from there on are retold, unless she corrected one herself."""
    old = [x for x in story["blocks"] if x["to"] > i]
    if not any(x.get("mine") for x in old):
        story["blocks"] = [x for x in story["blocks"] if x not in old]


def edit(story, op, kind, iid, text):
    """Her corrections: op = add (facts only), edit or delete; kind = block or fact."""
    items = {"block": story["blocks"], "fact": story["facts"]}.get(kind)
    text = " ".join(str(text or "").split())[:1500]
    if items is None or op not in ("add", "edit", "delete") or (op == "add" and kind != "fact"):
        raise ValueError("That can't be changed.")
    if op in ("add", "edit") and not text:
        raise ValueError("Write something to remember.")
    if op == "add":
        items.append({"id": new_id(), "text": text, "mine": True})
        return
    item = next((x for x in items if x["id"] == iid), None)
    if item is None:
        raise KeyError(iid)
    if op == "edit":
        item.update(text=text, mine=True)
    elif kind == "block":
        item.update(text="", mine=True)  # kept, empty: otherwise its scenes would be retold again
    else:
        items.remove(item)
