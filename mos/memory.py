"""How a story is remembered.

1. The recent scenes, word for word (prompts.window_start).
2. memories: one short note per couple of scenes, written once and never rewritten by the model.
3. blocks: when that list gets long, its oldest part is retold as one paragraph of "the story so far", also once.
4. facts: lasting things ("Nina: is allergic to nuts"), in the order they were learned. The model never removes one:
   if two disagree, the narrator is told that the later one is right.
5. recall: the words she just wrote are looked up in everything that happened, and the best matches are shown.

Everything carries the turn it was learned at, so undoing a scene forgets it too, and changing one has it noted down
again ("stale"). She can correct all of it; what she corrected ("mine") is never noted down again.
"""
import math
import re
import time

from .config import CFG
from .llm import log, wanted
from .people import cast_of, find_character, named_in, on_stage
from .questions import describe_person, died, is_lasting, retell, take_notes
from .store import STORY_LOCK, load_story, my_name, new_id, save_story
from .text import clip, same, tokens
from .turns import as_played, as_text, played_by, scenes_text


# ---------------------------------------------------------------- facts
def facts_about(story, name):
    """The facts noted down under this name."""
    return [f for f in story["facts"] if f["text"].startswith(name + ":")]


NOT_RE = re.compile(r"\b(no|not|never|stopped|former|ex|lost)\b|n't\b", re.I)


def already_known(fact, facts):
    """"Nora: no longer works there" is news, even though nearly every word is in "Nora: works there"."""
    return any(same(f, fact, 0.75) and bool(NOT_RE.search(f)) == bool(NOT_RE.search(fact)) for f in facts)


def pick_facts(story, query, around="", n=12):
    """The facts that matter now, oldest first: pinned ones, then those sharing words with the query, then those about
    her or someone who is around, then the newest."""
    facts, words = story["facts"], set(tokens(query))
    here = tuple(f"{name}:" for name in [my_name(story)] + [c["name"] for c in on_stage(story, query + "\n" + around)])

    def weight(i):
        text = facts[i]["text"]
        return bool(facts[i].get("pin")), len(words & set(tokens(text))), text.startswith(here), i
    best = sorted(range(len(facts)), key=weight, reverse=True)
    return [facts[i]["text"] for i in sorted(best[: n + sum(1 for f in facts if f.get("pin"))])]


# ---------------------------------------------------------------- new people
NOT_NAMES = set("""you your yours i i'm i'll i've i'd he she they we it his her him its their my me god christ jesus okay
yes no not oh well but and the this that there here then now what when where why who how if so just maybe please thanks
monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september
october november december english french italian greek spanish german american russian christmas easter""".split())
HONORIFIC = r"(?:Mrs?|Ms|Dr|Aunt|Uncle|Lady|Lord|Captain|Detective|Professor)\.?"
NEW_NAME_RE = re.compile(r"(?<![.!?…\"“”‘*\n])\s((?:" + HONORIFIC + r"\s)?[A-Z][a-zà-ÿ'’]{2,}(?:\s[A-Z][a-zà-ÿ'’]{2,})?)")
DEATH_RE = re.compile(r"\b(dies|died|dead|killed|kills|murdered|lifeless|last breath|corpse|body goes still)\b", re.I)


def new_names(story, text):
    """Capitalized words used at least twice, not only at the start of sentences, and not known yet."""
    known = {w.lower() for n in [my_name(story)] + [c["name"] for c in cast_of(story)] for w in re.findall(r"[^\W_]+", n)}
    known |= {n.lower() for n in story["not_cast"]}
    found = {}
    for m in NEW_NAME_RE.finditer(text):
        name = re.sub(r"['’]s$", "", m.group(1))
        if any(w.lower().replace("’", "'") in NOT_NAMES for w in name.split()):
            continue
        bare = re.sub(r"^" + HONORIFIC + r"\s", "", name)
        if not any(w.lower() in known for w in re.findall(r"[^\W_]+", bare)):
            found.setdefault(bare.split()[-1], name)
    return [full for last, full in found.items() if len(re.findall(r"\b" + re.escape(last) + r"\b", text)) >= 2][:3]


# ---------------------------------------------------------------- noting down new scenes
def next_chunk(story):
    """The next scenes to note down, as (from, to), or None. First those she changed. The newest scene waits until she
    has answered it: she may still rewrite it."""
    for m in story["memories"]:
        if m.get("stale"):
            return m["from"], m["to"]
    turns, a = story["turns"], story["mem_upto"]
    last = max((i for i, t in enumerate(turns) if t["role"] == "narrator"), default=-1)
    n = chars = 0
    for i in range(a, last):
        if n and played_by(story, turns[i]) != played_by(story, turns[a]):
            return a, i  # she switched to another character: "you" is someone else from here on
        chars += len(turns[i].get("text") or "")
        if turns[i]["role"] == "narrator":
            n, chars = n + 1, chars + len(turns[i]["narration"])
            if n >= int(CFG.get("memory_every", 2)) or chars > 1800:
                return a, i + 1
    return None


def stale_note(story, a, b):
    return next((m for m in story["memories"] if m.get("stale") and (m["from"], m["to"]) == (a, b)), None)


def remember(sid, story, stop=wanted):
    """Note down the next chunk of scenes and return the saved story. Call while holding the GPU. Raises Interrupted
    when a scene needs it. Says in the console when it starts and ends."""
    chunk = next_chunk(story)
    if not chunk:
        return story
    log(f"START remembering turns {chunk[0]}-{chunk[1]} of {sid[:8]}")
    try:
        return _remember(sid, story, stop)
    except BaseException:
        log(f"STOP  remembering turns {chunk[0]}-{chunk[1]} of {sid[:8]}: a scene needed the model")
        raise


def _remember(sid, story, stop=wanted):
    """Note down the next chunk of scenes and return the saved story. Call while holding the GPU. Raises Interrupted
    when a scene needs it; nothing is saved then, and it is done again later."""
    chunk = next_chunk(story)
    if not chunk:
        return story
    t0 = time.time()
    a, b = chunk
    story = as_played(story, story["turns"][a])
    me = my_name(story)
    text = scenes_text(story["turns"][a:b], me)
    here = on_stage(story, text)
    idea = clip(" ".join((story["setup"].get("premise") or "").split()), 400)
    again = bool(stale_note(story, a, b))
    then = dict(story, facts=[f for f in story["facts"] if f["at"] <= b])  # for changed scenes: what was known back then
    note, found = take_notes(me, [c["name"] for c in here], [f"The story: {idea}"] + pick_facts(then, text), text, stop)
    facts = []
    for name, what in found:
        fact = what[0].upper() + what[1:] if name == "World" else f"{name}: {what}"
        if not already_known(fact, [f["text"] for f in story["facts"]] + facts) and is_lasting(fact, stop):
            facts.append(fact)
    people = [(name, describe_person(name, text, stop)) for name in new_names(story, text)]
    dead = [c["id"] for c in here if died(c["name"], text, stop)] if DEATH_RE.search(text) else []

    with STORY_LOCK:
        fresh = load_story(sid)
        old = stale_note(fresh, a, b)
        if scenes_text(fresh["turns"][a:b], me) != text or (not old if again else fresh["mem_upto"] != a):
            return fresh  # the scenes were undone or changed meanwhile
        if old:
            old["text"] = note
            old.pop("stale")
        else:
            fresh["memories"].append({"id": new_id(), "from": a, "to": b, "text": note})
            fresh["mem_upto"] = b
        later = next((i for i, f in enumerate(fresh["facts"]) if f["at"] > b), len(fresh["facts"]))
        fresh["facts"][later:later] = [{"id": new_id(), "at": b, "text": f} for f in facts]
        for name, who in people:
            if not who:
                fresh["not_cast"] = (fresh["not_cast"] + [name.split()[-1]])[-100:]
            elif len(fresh["cast"]) < 20 and not find_character(fresh["cast"], name):
                fresh["cast"].append({"id": new_id(), "name": name, "persona": who, "auto": True, "born": b})
        for c in cast_of(fresh):
            if c["id"] in dead:
                c.update(died=note[:200], died_at=b)
            if c.get("introduce") and named_in(c["name"], text):
                c.pop("introduce")  # a character she added has now appeared
        save_story(fresh)
    log(f"DONE  remembered turns {a}-{b} of {sid[:8]} in {time.time() - t0:.1f}s: {len(facts)} facts, "
        f"{sum(1 for p in people if p[1])} new characters, {len(dead)} deaths")
    return fresh


# ---------------------------------------------------------------- the story so far
def folded_upto(story):
    return max((x["to"] for x in story["blocks"]), default=0)


def open_memories(story, before):
    """Memories to list one by one: older than the scenes shown word for word, and not yet retold in a block (or
    pinned)."""
    upto = folded_upto(story)
    return [m for m in story["memories"] if m["text"] and m["from"] < before and (m["from"] >= upto or m.get("pin"))]


def fold(sid, story, window_from, stop=wanted):
    """Keep the list of old memories short: retell the older half as one paragraph. Returns the story."""
    upto = folded_upto(story)
    old = [m for m in story["memories"] if m["text"] and m["from"] >= upto and m["to"] <= window_from]
    if len(old) <= 8 or sum(len(m["text"]) // 4 + 2 for m in old) <= int(CFG.get("memory_list_tokens", 1600)):
        return story
    part = old[: max(8, len(old) // 2)]
    text = retell([m["text"] for m in part], stop)
    if len(text) < 60:
        return story
    with STORY_LOCK:
        fresh = load_story(sid)
        if part[-1]["to"] > fresh["mem_upto"] or folded_upto(fresh) != upto:
            return fresh  # undone meanwhile
        fresh["blocks"].append({"id": new_id(), "from": part[0]["from"], "to": part[-1]["to"], "text": text})
        save_story(fresh)
    print(f"story so far of {sid[:8]}: turns {part[0]['from']}-{part[-1]['to']} in {len(text.split())} words", flush=True)
    return fresh


# ---------------------------------------------------------------- recall
def recall(story, query, before, n=3):
    """Old moments that match what she just wrote: [(memory, best passage)], oldest first. BM25 over each memory and
    the scenes behind it; words that appear everywhere (such as the main characters' names) count for little."""
    me = my_name(story)
    mems = [m for m in story["memories"] if m["text"] and m["to"] <= before]
    q = set(tokens(query)) - set(tokens(me))
    if not mems or not q:
        return []
    docs = []
    for m in mems:
        tf = {}
        for w in tokens(scenes_text(story["turns"][m["from"]:m["to"]], me)) + 2 * tokens(m["text"]):
            tf[w] = tf.get(w, 0) + 1  # what the note kept matters more than passing words
        docs.append(tf)
    avg = sum(sum(d.values()) for d in docs) / len(docs) or 1
    names = {t for c in cast_of(story) for t in tokens(c["name"])}
    idf = {}
    for w in q:
        df = sum(1 for d in docs if w in d)
        if df:
            idf[w] = math.log(1 + (len(docs) - df + 0.5) / (df + 0.5)) * (0.3 if w in names else 1)
    scored = []
    for m, d in zip(mems, docs):
        length = sum(d.values()) / avg
        score = sum(idf[w] * d[w] * 2.2 / (d[w] + 1.2 * (0.4 + 0.6 * length)) for w in idf if w in d)
        if score >= (1.2 if len(docs) > 4 else 0.5) and any(w in d for w in idf if w not in names):
            scored.append((score, m))
    scored.sort(key=lambda x: -x[0])
    out = []
    for score, m in scored[:n]:
        if score < 0.5 * scored[0][0]:
            break  # only clear matches: a weak one is noise to the narrator
        paras = [p.strip() for t in story["turns"][m["from"]:m["to"]]
                 for p in re.sub(r"^\[SCENE[^\]]*\] ", "", as_text(t, me)).split("\n") if p.strip()]
        best = max(paras, key=lambda p: sum(idf.get(w, 0) for w in set(tokens(p)) if w not in names), default="")
        then = as_played(story, story["turns"][m["from"]])
        out.append((m, clip(best, 400) + ("" if then is story else f' (there, "you" is {my_name(then)})')))
    return sorted(out, key=lambda x: x[0]["from"])


# ---------------------------------------------------------------- undo and her own edits
def rewind(story, n=None):
    """Forget everything learned after the first n turns (default: from scenes that no longer exist)."""
    n = len(story["turns"]) if n is None else n
    story["memories"] = [m for m in story["memories"] if m["to"] <= n]
    if story["mem_upto"] > n:
        story["mem_upto"] = max((m["to"] for m in story["memories"]), default=0)
    story["blocks"] = [x for x in story["blocks"] if x["to"] <= n]
    story["facts"] = [f for f in story["facts"] if f["at"] <= n]
    story["cast"] = [c for c in story["cast"] if not (c.get("auto") and c.get("born", 0) > n)]
    for c in story["cast"]:
        if c.get("died_at", 0) > n:
            c.pop("died", None)
            c.pop("died_at")


def changed(story, i):
    """She changed the text of turn i: what was noted down about it has to be noted down again."""
    m = next((m for m in story["memories"] if m["from"] <= i < m["to"]), None)
    if not m or not m["text"] or m.get("mine"):
        return
    m["stale"] = True
    story["facts"] = [f for f in story["facts"] if f["at"] != m["to"] or f.get("pin")]
    for c in story["cast"]:
        if c.get("died_at") == m["to"]:
            c.pop("died", None)
            c.pop("died_at")
    old = [x for x in story["blocks"] if x["to"] > i]  # the paragraphs from there on are retold
    if not any(x.get("mine") for x in old):
        story["blocks"] = [x for x in story["blocks"] if x not in old]


def edit(story, op, kind, iid, text):
    """Her corrections: op = add (facts only), edit, delete or pin; kind = memory, block or fact."""
    items = {"memory": story["memories"], "block": story["blocks"], "fact": story["facts"]}.get(kind)
    text = " ".join(str(text or "").split())[:1500]
    if items is None or op not in ("add", "edit", "delete", "pin") or (op == "add" and kind != "fact"):
        raise ValueError("That can't be changed.")
    if op in ("add", "edit") and not text:
        raise ValueError("Write something to remember.")
    if op == "add":
        items.append({"id": new_id(), "at": 0, "text": text, "pin": True})  # at 0: undo never removes what she wrote
        return
    item = next((x for x in items if x["id"] == iid), None)
    if item is None:
        raise KeyError(iid)
    if op == "pin":
        item["pin"] = not item.get("pin")
    elif op == "edit":
        item["text"] = text
        item["mine"] = True
        item.pop("stale", None)
        if kind == "fact":
            item["at"] = 0
    elif kind == "memory":
        item["text"] = ""  # kept, empty: its scenes stay covered and aren't noted down again
        item.pop("stale", None)
    else:
        items.remove(item)
