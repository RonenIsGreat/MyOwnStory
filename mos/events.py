"""Planned events: things she wants to happen later.

The narrator never hears about an event before its time: a small model can't keep a secret, it would hint at it or let
it happen at once. When the time comes the event goes into that scene's instructions, and afterwards a quick
question checks that it really happened; if not, it is asked for again in the next scene.

timing: "next"  in the next scene
        "in"    after about n more scenes
        "when"  as soon as the condition she wrote is true ("we are alone at the cabin")
"""
import time

from .questions import happened, is_the_case
from .store import my_name, new_id, scene_count
from .text import same
from .turns import scenes_text

TIMINGS = ("next", "in", "when")

def clean(body, old=None):
    """Her input -> an event. Raises ValueError with a message for her."""
    text = " ".join(str(body.get("text", "")).split())[:800]
    if not text:
        raise ValueError("Describe what should happen.")
    timing = body.get("timing") if body.get("timing") in TIMINGS else "next"
    when = " ".join(str(body.get("when", "")).split())[:300]
    if timing == "when" and not when:
        raise ValueError("Say when it should happen.")
    try:
        n = min(60, max(1, int(body.get("n") or 3)))
    except (TypeError, ValueError):
        n = 3
    ev = dict(old or {"id": new_id(), "created": time.time(), "status": "planned"})
    ev.update(text=text, timing=timing, n=n, when=when)
    return ev


def apply(story, body):
    """op = add, edit, delete or now. The scene countdown starts when the event is added or its timing changes."""
    op, iid = body.get("op"), str(body.get("id", ""))
    events = story["events"]
    if op == "add":
        if sum(1 for e in events if e["status"] == "planned") >= 30:
            raise ValueError("That's a lot of plans. Remove one first.")
        events.append(dict(clean(body), base=scene_count(story)))
        return
    ev = next((e for e in events if e["id"] == iid), None)
    if ev is None:
        raise KeyError(iid)
    if op == "delete":
        events.remove(ev)
    elif op == "now":
        ev.update(timing="next", base=scene_count(story))
    elif op == "edit":
        new = clean(body, ev)
        if (new["timing"], new["n"], new["when"]) != (ev["timing"], ev["n"], ev["when"]):
            new["base"] = scene_count(story)
        ev.update(new, ready=False)
    else:
        raise ValueError("That can't be changed.")


def planned(story):
    return [e for e in story["events"] if e["status"] == "planned"]


def due(story, stop=lambda: False):
    """The event for the scene about to be written, or None. One at a time, in the order she planned them."""
    if not story["turns"]:
        return None  # the opening scene is the premise's
    n = scene_count(story)
    for e in planned(story):
        if e["timing"] == "next" or e.get("ready") or (e["timing"] == "in" and n - e["base"] >= e["n"]):
            return e
    for e in planned(story):
        if e["timing"] == "when" and is_the_case(e["when"], scenes_text(story["turns"][-2:], my_name(story)), stop):
            e["ready"] = True
            return e
    return None


def check(event, narration, stop=lambda: False):
    """After the scene: did it happen? The second time it counts as done, so it can't repeat forever."""
    return bool(event.get("tried")) or same(event["text"], narration, 0.6) or happened(event["text"], narration, stop)


def settle(story, event, happened):
    """Record the outcome on the freshly loaded story, whose last turn is the new scene."""
    e = next((x for x in story["events"] if x["id"] == event["id"]), None)
    if not e or e["status"] != "planned" or e["text"] != event["text"]:
        return  # she changed or removed it while the scene was being written
    if happened:
        e.update(status="done", at=len(story["turns"]))
    else:
        e["ready"] = e["tried"] = True


def rewind(story, n=None):
    """What happened after the first n turns (default: in scenes that no longer exist) is planned again."""
    n = len(story["turns"]) if n is None else n
    for e in story["events"]:
        if e["status"] == "done" and e.get("at", 0) > n:
            e.update(status="planned", tried=False, ready=True)


def happened_in(story, event_id):
    """She went back to a version of the newest scene in which this event happened."""
    for e in story["events"]:
        if e["id"] == event_id:
            e.update(status="done", at=len(story["turns"]))


def branch(story):
    """For a copy that stops at an earlier scene: plans made later aren't part of it, and what happened later waits for
    its own time again."""
    later = {e["id"] for e in story["events"] if e["status"] == "done" and e.get("at", 0) > len(story["turns"])}
    rewind(story)
    story["events"] = [e for e in story["events"] if e["status"] == "done" or e["base"] <= scene_count(story)]
    for e in story["events"]:
        if e["id"] in later:
            e["ready"] = False
