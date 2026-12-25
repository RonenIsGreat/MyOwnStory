"""How a story is remembered: the chat itself, word for word, for as long as it fits in what the narrator can read.

When it is nearly full, everything but the recent scenes is compacted into one summary, the way Claude does it with a long
conversation. It is written in parts, a paragraph for each batch of scenes, and what is there already isn't rewritten: a
small model loses or invents details when it has to redo a big summary. Nothing else is noted down by the model: no facts,
no new characters, no deaths. story["facts"] are the notes she wrote herself.

story["blocks"] holds the summaries, each covering the turns from 0 up to "to". Only the newest is read; the earlier ones are
kept so that undoing or changing a scene goes back to the one from before it.
"""
import time

from .llm import BACKEND, log, wanted
from .questions import condense, sum_up
from .store import STORY_LOCK, load_story, my_name, new_id, save_story
from .turns import as_played, is_scene, scenes_text

CHUNK_TOKENS = 1800  # each part of the summary covers about this much: with more, the model gets vague or makes things up
SUMMARY_TOKENS = 3000  # when a summary gets longer than this, its oldest half is made shorter
CONDENSE_PARTS = 2  # paragraphs of it at a time
KEEP_TURNS = 6  # the newest turns are never summed up


def summary(story):
    """The summaries the narrator reads: the newest one (stories from before may have a few paragraphs in a row)."""
    blocks = story["blocks"]
    first = max((i for i, x in enumerate(blocks) if x["from"] == 0), default=0)
    return blocks[first:]


def told_upto(story):
    """The first turn the narrator still reads word for word: everything before it is in the summary."""
    return max((x["to"] for x in story["blocks"]), default=0)


def next_chunk(story, keep):
    """The scenes to sum up, as (from, to), so that about keep tokens stay word for word. None if there are none."""
    a, turns = told_upto(story), story["turns"]
    texts = [t.get("narration") or t.get("text") or "" for t in turns[a:]]
    BACKEND.prime(texts)
    sizes = [BACKEND.count(x) + 10 for x in texts]  # 10: the marks around it
    left, size, end = sum(sizes), 0, None
    for i in range(a, len(turns) - KEEP_TURNS):
        size, left = size + sizes[i - a], left - sizes[i - a]
        if is_scene(turns[i]):
            end = i + 1
            if left <= keep or size >= CHUNK_TOKENS:
                break
    return (a, end) if end and sum(sizes) > keep else None


def shorter(text, stop=wanted):
    """The paragraphs of a long summary, the oldest half of them made shorter a few at a time. The rest stays as it is."""
    parts = [p for p in text.split("\n\n") if p.strip()]
    half = max(1, len(parts) // 2)
    old = ["\n\n".join(parts[i:min(half, i + CONDENSE_PARTS)]) for i in range(0, half, CONDENSE_PARTS)]
    return [condense(p, stop) or p for p in old] + parts[half:]


def compact(sid, story, keep, stop=wanted):
    """Add the next scenes to the summary and return the saved story. Call while holding the GPU. Raises Interrupted when a
    scene needs it; nothing is saved then."""
    chunk = next_chunk(story, keep)
    if not chunk:
        return story
    a, b = chunk
    log(f"START summing up turns {a}-{b} of {sid[:8]}")
    t0 = time.time()
    me, before = my_name(as_played(story, story["turns"][a])), [x["text"] for x in summary(story) if x["text"]]
    if BACKEND.count("\n\n".join(before)) > SUMMARY_TOKENS:
        before = shorter("\n\n".join(before), stop)
    new = sum_up(me, scenes_text(story["turns"][a:b], me), stop)
    text = "\n\n".join(before + [new])
    if not new:
        raise RuntimeError("The narrator couldn't sum up the oldest scenes. Try again.")
    with STORY_LOCK:
        fresh = load_story(sid)
        if fresh["turns"][a:b] != story["turns"][a:b] or fresh["blocks"] != story["blocks"]:
            return fresh  # undone or changed meanwhile
        fresh["blocks"].append({"id": new_id(), "from": 0, "to": b, "text": text})
        save_story(fresh)
    log(f"DONE  summed up turns {a}-{b} of {sid[:8]} in {len(text.split())} words, {time.time() - t0:.1f}s")
    return fresh


# ---------------------------------------------------------------- undo and her own edits
def rewind(story, n=None):
    """Forget the summaries that go beyond the first n turns (default: from scenes that no longer exist)."""
    n = len(story["turns"]) if n is None else n
    story["blocks"] = [x for x in story["blocks"] if x["to"] <= n]


def changed(story, i):
    """She changed the text of turn i: it is summed up again, unless she corrected a summary herself."""
    old = [x for x in story["blocks"] if x["to"] > i]
    if not any(x.get("mine") for x in old):
        story["blocks"] = [x for x in story["blocks"] if x not in old]


def edit(story, op, kind, iid, text):
    """Her corrections: op = add (facts only), edit or delete; kind = block or fact."""
    items = {"block": story["blocks"], "fact": story["facts"]}.get(kind)
    text = str(text or "").replace("\r", "").strip()[:8000] if kind == "block" else " ".join(str(text or "").split())[:1500]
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
        item.update(text="", mine=True)  # kept, empty: otherwise its scenes would be summed up again
    else:
        items.remove(item)
