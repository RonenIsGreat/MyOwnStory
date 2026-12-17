"""The turns of a story: what she wrote, and the narrator's scenes with all their versions.

Her turns have a kind: "do" (what she does or says), "story" (she writes a piece of the story herself) or "go" (no text:
the story just goes on). A rewritten scene keeps its earlier versions, so she can go back to one she liked better.

She can switch to another character. The turns from before that carry "as": {"id", "name"}, whom she played then: in those
scenes "you" is that character. Turns without it are played by story["me"].
"""
KINDS = ("do", "story", "go")
VERSION_KEYS = ("narration", "choices", "seen_choices", "pic", "event", "hint")  # what belongs to one version of a scene
MOST_VERSIONS = 12


def is_scene(turn):
    return turn["role"] == "narrator"


def played_by(story, turn):
    """The id of the character she played in this turn."""
    return turn["as"]["id"] if turn.get("as") else story["me"]


def as_played(story, turn):
    """The story seen from a turn in which she may have played someone else."""
    if played_by(story, turn) == story["me"]:
        return story
    view = dict(story, me=turn["as"]["id"])
    if not any(c["id"] == view["me"] for c in view["cast"]):  # removed since
        view["cast"] = view["cast"] + [dict(turn["as"], persona="")]
    return view


def switch_player(story, new_id):
    """From her next turn on she plays someone else."""
    old = next(c for c in story["cast"] if c["id"] == story["me"])
    last = max((i for i, t in enumerate(story["turns"]) if is_scene(t)), default=-1)
    for t in story["turns"][: last + 1]:
        t.setdefault("as", {"id": old["id"], "name": old["name"] or "the protagonist"})
    if last >= 0:
        story["turns"][last].pop("choices", None)  # suggestions for the other one
    story["me"] = new_id


def as_text(turn, me):
    """One turn as plain text with a label, for the memory and the checks. Empty when she only let the story go on."""
    who = turn["as"]["name"] if turn.get("as") else me
    label = "[SCENE]" if who == me else f'[SCENE, "you" is {who}]'
    if is_scene(turn):
        return f"{label} {turn['narration']}"
    if turn.get("kind") == "story":
        return f"{label} {turn['text']}"
    return f"[{who}] {turn['text']}" if turn["text"] else ""


def scenes_text(turns, me):
    return "\n\n".join(x for x in (as_text(t, me) for t in turns) if x)


# ---------------------------------------------------------------- versions of a scene
def _snapshot(turn):
    return {k: turn[k] for k in VERSION_KEYS if k in turn}


def _load(turn, i):
    for k in VERSION_KEYS:
        turn.pop(k, None)
    turn.update(turn["versions"][i], version=i)


def add_version(turn, new):
    """The scene was rewritten: show the new version and keep the others. Returns those that were too many."""
    if "versions" not in turn:
        turn.update(versions=[None], version=0)
    turn["versions"][turn["version"]] = _snapshot(turn)
    turn["versions"].append(_snapshot(new))
    dropped, turn["versions"] = turn["versions"][:-MOST_VERSIONS], turn["versions"][-MOST_VERSIONS:]
    _load(turn, len(turn["versions"]) - 1)
    return dropped


def pick_version(turn, i):
    if not 0 <= i < len(turn.get("versions", [])):
        raise KeyError(i)
    turn["versions"][turn["version"]] = _snapshot(turn)
    _load(turn, i)


def all_versions(turn):
    """Every version, the one on screen first."""
    return [turn] + [v for i, v in enumerate(turn.get("versions", [])) if i != turn["version"]]
