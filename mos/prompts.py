"""What the narrator is told, and cleaning up what it writes.

The order matters for a small model and for speed: the rules, the characters and the story so far come first and rarely
change (KoboldCpp reuses them), then the recent scenes word for word, and last, right before it writes, a short note
with what matters for this scene.
"""
import re

from .config import CFG
from .kobold import BACKEND, chatml
from .memory import open_memories, pick_facts, recall
from .people import cast_of, named_in, on_stage
from .store import my_name, player
from .text import clip, same, trim_unfinished
from .turns import as_played, played_by

# How dark a story gets: her choice per story, only in the dark genres. The others get no instructions about tone.
DARK_GENRES = ("mystery", "horror")
TONES = {
    "sweet": {
        "name": "Sweet & funny",
        "brief": "warm, sweet and funny: banter, flirting, playful teasing and laugh-out-loud moments. Trouble comes from "
                 "misunderstandings, jealousy, pride and comic mishaps, never real danger. No violence, cruelty or abuse.",
    },
    "soft": {
        "name": "Soft dark",
        "brief": "soft dark: chemistry, tender moments and real humor even in tense scenes, with a touch of danger, "
                 "mystery and morally grey people. Seductive rather than brutal: no gore, torture or cruelty toward the "
                 "protagonist; love interests may be dangerous to others but are never truly abusive to the protagonist.",
    },
    "dark": {
        "name": "Dark & intense",
        "brief": "dark and intense: high stakes, real danger, morally grey or villainous characters and heavy emotions. "
                 "Romance and humor still have their moments.",
    },
}
# How much she reads before it's her turn again.
LENGTHS = {
    # enough: after this many words the scene stops at the end of the paragraph, or a little later at the end of a
    # sentence. A small model ignores word limits.
    "short": {"name": "Short", "ask": "2 or 3 very short paragraphs, 40 to 80 words in total", "enough": 48, "tokens": 190},
    "medium": {"name": "Medium", "ask": "3 or 4 short paragraphs, 100 to 160 words in total", "enough": 110, "tokens": 330},
    "long": {"name": "Long", "ask": "4 to 6 paragraphs, 250 to 400 words in total", "enough": 280, "tokens": 750},
}
DEFAULT_WORLD = "The present-day real world. Realistic: no magic, supernatural or sci-fi elements."


def tone_of(story):
    """Her choice in a dark genre, None in the others."""
    s = story["setup"]
    return (TONES.get(s.get("tone")) or TONES["soft"]) if s.get("theme") in DARK_GENRES else None


def length_of(story):
    return LENGTHS.get(story["setup"].get("length")) or LENGTHS["short"]


def room_for(story, event=None, hint=""):
    """How much longer than usual this scene may be. The opening has a scene to set. An event needs room: first what she
    did, then the event itself. And she may ask for a longer version."""
    if event or re.search(r"\b(long|longer|more detail)", hint, re.I):
        return MOST_ROOM
    return 1 if story["turns"] else 1.5


MOST_ROOM = 1.8


def reply_tokens(story, room=1):
    return int(length_of(story)["tokens"] * room)


HER_LINE_RE = re.compile(r"[\"”]\s*,?\s*you (?:\w+ly )?(?:say|reply|ask|answer|respond|whisper|murmur|tell|admit|add|retort|tease|"
                         r"quip|manage|snap|continue|explain|insist|confess|stammer|mutter)\b")


def speaks_for_her(text):
    """If the narrator starts putting words in her mouth, the scene up to there (when there is enough of it)."""
    m = HER_LINE_RE.search(text)
    before = text[: text.rfind("\n", 0, m.start())].rstrip() if m and "\n" in text[: m.start()] else ""
    return before if len(before.split()) >= 20 else None


SENTENCE_RE = re.compile(r"[.!?…][\"”*_]*(?=\s+[^\sa-z])")


def enough(story, text, room=1):
    """Where to end the scene being written, once it is long enough: after a whole sentence, outside dialogue.
    None to go on."""
    if speaks_for_her(text):
        return speaks_for_her(text)
    least = length_of(story)["enough"] * room
    if len(text.split()) < least:
        return None
    for m in SENTENCE_RE.finditer(text):
        part = text[: m.end()]
        para, words = part.rsplit("\n", 1)[-1], len(part.split())
        whole = "\n" in text[m.end():].split(text[m.end():].strip()[:1] or " ")[0]  # a paragraph ends here
        if (words >= least and whole or words >= least * 1.5) and para.count('"') % 2 == 0 and para.count("“") == para.count("”"):
            return part
    return None


def world_of(story):
    return story["setup"].get("world") or DEFAULT_WORLD


SYSTEM = """You are the narrator of a private interactive story for one adult reader. The reader plays {name}: they write what {name} does and says, and you write what happens next around {name}.

{setup}
HOW YOU NARRATE
- Second person, present tense. "You" is {name}.
- The reader is the author. Whatever they write really happens, exactly as they wrote it, and it changes things: people remember it and treat {name} differently. They may also decide what others do, what happens in the world, or skip time; make it so.
- Follow, don't lead. You have no plot, goal or ending in mind. Don't bring in new threats, strangers, disasters or twists of your own; let the story grow out of what {name} does and how people react to it.
- Other characters are alive and stay who they are: each has their own voice, humor, moods and opinions. They talk back, tease, refuse or surprise according to their personality. They don't flatter {name} or soften without a reason; a reserved person shows feelings in small actions, not speeches.
- Never write {name}'s words, thoughts, feelings or decisions. Only show what others say and do, and what {name} sees and hears.
- Stay true to everything established. When {name} asks about it (a name, a gift, a promise), people answer with the facts.
- Stay inside the world: its era, technology and whether magic exists.
- Plain, concrete and quick: mostly dialogue and small actions, a new paragraph for each. No purple prose, no "a mix of" feelings, no explaining what a look or gesture means. Don't repeat phrases from earlier scenes.
- Short turns, like a conversation: {length}. Stop as soon as it is {name}'s turn to act or answer. Never list options, ask "what do you do?" or sum up.
- All characters are adults. Romantic and mature themes are fine when the reader takes the story there.
{example}"""
EXAMPLE = """
EXAMPLE of two turns, only for the rhythm and length (other people, another story):
Reader: I slide the bank's letter across the table and tell him I might lose the house.
Narrator: Ilya reads it twice, then folds it along the old crease.

"Forty thousand," he says. "And you waited until dessert."

Under the table, his foot finds yours and stays there.
Reader: I ask him not to tell my aunt.
Narrator: "Your aunt," says Ilya, "once got the truth out of a tax inspector with soup." He waves for the bill. "We have until Sunday. At best."
"""


def persona_limit(story):
    """With a big cast, long descriptions are shortened here; whoever is in the scene gets the full one in the note."""
    total = sum(len(c.get("persona") or "") for c in cast_of(story))
    return 1500 if total < 6000 else 240


def setup_text(story):
    s, me = story["setup"], player(story)
    lines = [f"PROTAGONIST: {me['name'] or 'the reader'}{' - ' + me['persona'] if me.get('persona') else ''}",
             f"GENRE: {s.get('genre') or 'interactive fiction'}", *([f"TONE: {tone_of(story)['brief']}"] if tone_of(story) else []),
             f"WORLD: {world_of(story)}", f"HOW IT BEGAN: {s.get('premise') or 'Surprise me.'}"]
    limit = persona_limit(story)
    people = []
    for c in cast_of(story):
        line = f"- {c['name']}"
        if c.get("died"):
            line += " (DEAD: appears only in memories, dreams or photographs)"
        if c.get("persona"):
            line += f": {clip(c['persona'], limit)}"
        people.append(line)
    if people:
        lines.append("CHARACTERS:\n" + "\n".join(people))
    if story.get("notes", "").strip():
        lines.append("THE READER'S WISHES (always respect them):\n" + story["notes"].strip())
    return "\n".join(lines) + "\n"


def story_so_far(story, before):
    """Everything older than the scenes shown word for word."""
    parts = [x["text"] for x in story["blocks"]]
    notes = [m["text"] for m in open_memories(story, before)]
    if not parts and not notes:
        return ""
    return ("\nTHE STORY SO FAR (all true, oldest first):\n" + "\n\n".join(parts) + ("\n\n" if parts and notes else "")
            + "\n".join("- " + n for n in notes) + "\n")


def build_system(story, before):
    name = player(story)["name"] or "the reader"
    return chatml("system", SYSTEM.format(name=name, setup=setup_text(story), length=length_of(story)["ask"],
                                          example="" if length_of(story) is LENGTHS["long"] else EXAMPLE)
                  + story_so_far(story, before))


def scene_note(story, turn, before, event=None, rewrite=None):
    """The short note right before the narrator writes: where a small model pays the most attention.
    turn: hers, which this scene answers (None for the opening). rewrite: (what she wants different, the old version)."""
    name = my_name(story)
    action, kind = (turn["text"], turn.get("kind", "do")) if turn else ("", "opening")
    turns = story["turns"]
    recent = "\n".join(t.get("narration") or t.get("text") or "" for t in turns[-5:])
    parts = []

    before_switch = {my_name(as_played(story, t)): 1 for t in turns[before:] if played_by(story, t) != story["me"]}
    if before_switch:
        parts.append(f"The reader plays {name} now: \"you\" is {name}. In the earlier scenes \"you\" was "
                     f"{' and '.join(before_switch)}, who is an ordinary character now: refer to them by name, and let them "
                     "speak and act by themselves.")
    facts = pick_facts(story, action, recent)
    if facts:
        parts.append("True now (if two disagree, the later one is right):\n" + "\n".join("- " + f for f in facts))
    if persona_limit(story) < 1500:  # a big cast: full descriptions only for whoever is in the scene
        here = sorted(on_stage(story, recent), key=lambda c: not named_in(c["name"], action))[:4]
        parts += [f"{c['name']}: {c['persona'][:700]}" for c in here if c.get("persona")]
    old = recall(story, action, before)
    if old:
        parts.append("What happened before, related to this:\n" + "\n".join(f"- {m['text']} In the scene: \"{best}\"" for m, best in old))

    for c in cast_of(story):
        if c.get("introduce") and not c.get("died"):
            parts.append(f"NEW CHARACTER: bring {c['name']} into the story in this scene, in a natural way.")
            break
    if event:
        parts.append(f"THIS HAPPENS NOW (the reader planned it): {event['text']}\nShow the result of what {name} just did in "
                     "a sentence or two. Then make this happen, concretely and on the page, before the scene ends.")

    if rewrite:
        hint, old_scene = rewrite
        parts.append(f"The reader wants another version of this scene, with this change: {hint}\nThe version it replaces "
                     f"(write a new one, don't reuse its sentences):\n<<<\n{clip(old_scene, 1500)}\n>>>")

    ask = f"Write only the next moment: {length_of(story)['ask']}. "
    if kind == "opening":
        ask = (f"Write the opening scene: {length_of(story)['ask']} (a little more is fine here). Set the place and the "
               f"situation, and bring someone in for {name} to react to. ")
    elif kind == "go":
        ask += (f"{name} does nothing new: let the moment move on by itself. Someone else speaks or acts, or a little time "
                "passes. ")
    elif kind == "story":
        ask += ("The reader just wrote that piece of the story themselves. All of it happened; continue right after its "
                "last sentence, without retelling it. ")
    else:
        ask += (f"What {name} just did really happened; continue from right after it, without retelling it, and show how "
                "people react. ")
    if tone_of(story) in (TONES["sweet"], TONES["soft"]):
        ask += "Leave room for warmth and wit. "
    ask += f"Second person, present tense. Don't speak, feel or decide for {name}. Stop when it's {name}'s turn."
    if rewrite:
        ask += f" Most important, the change the reader asked for: {rewrite[0]}"
    parts.append(ask)
    return "[Note to the narrator. Never mention it.\n" + "\n\n".join(parts) + "]"


def her_words(turn):
    """Her turn as the narrator reads it."""
    kind = turn.get("kind", "do")
    return "(Go on.)" if kind == "go" else f"(I write this part myself:)\n{turn['text']}" if kind == "story" else turn["text"]


def switch_words(story, before, now):
    """What the narrator reads where she switched to another character. now: her turn, or None for a question about
    this moment."""
    new = as_played(story, now) if now else story
    if played_by(story, before) == new["me"]:
        return ""
    old = my_name(as_played(story, before))
    return f"(From now on I play {my_name(new)}: \"you\" is {my_name(new)}. {old} is one of the other characters now.)\n"


def turn_chatml(t):
    return chatml("user", her_words(t)) if t["role"] == "user" else chatml("assistant", t["narration"])


OPENING = "Begin the story."
LATER = "(Earlier scenes are in THE STORY SO FAR. The story continues.)"
WINDOW_STEP = 12  # turns: the start moves in jumps, so most of the time KoboldCpp can reuse what it already read


def window_start(story):
    """Index of the first turn shown word for word. Scenes not yet in memory are always shown."""
    turns, limit = story["turns"], int(CFG.get("recent_tokens", 5500))
    sizes = [BACKEND.count(turn_chatml(t)) for t in turns]
    start = 0
    while sum(sizes[start:]) > limit and start + WINDOW_STEP < len(turns) - 3:
        start += WINDOW_STEP
    while sum(sizes[start:]) > limit and start < len(turns) - 3:
        start += 1  # very long scenes
    start = min(start, story["mem_upto"])
    if 0 < start < len(turns) and turns[start]["role"] == "user":
        start -= 1  # begin with a scene, not with her answer to it
    return start


def build_prompt(story, event=None, extra_user=None, reserve=None, rewrite=None):
    """The whole prompt for the next scene (or, with extra_user, for a question about the current moment)."""
    turns = story["turns"]
    start = window_start(story)
    shown = turns[start:]
    turn = None
    if shown and shown[-1]["role"] == "user":
        turn, shown = shown[-1], shown[:-1]
    switched = switch_words(story, shown[-1], turn) if shown else ""
    if extra_user:
        last = switched + extra_user
    else:
        last = f"{switched}{her_words(turn) if turn else OPENING}\n\n{scene_note(story, turn, start, event, rewrite)}"
    first = [chatml("user", OPENING if start == 0 else LATER)] if shown else []
    body = [chatml("user", switch_words(story, shown[i - 1], t) + her_words(t)) if i and t["role"] == "user" else turn_chatml(t)
            for i, t in enumerate(shown)]
    system, last = build_system(story, start), chatml("user", last)
    budget = BACKEND.context_size - (reserve or reply_tokens(story, MOST_ROOM)) - 64
    total = BACKEND.count(system) + BACKEND.count(last) + sum(BACKEND.count(x) for x in first + body)
    while total > budget and len(body) > 3:  # only with a very small context
        total -= BACKEND.count(body.pop(0)) + BACKEND.count(body.pop(0))
    return system + "".join(first + body) + last + "<|im_start|>assistant\n"


# ---------------------------------------------------------------- suggested actions
OPTION_GRAMMAR = r'''root ::= opt opt opt opt opt opt
opt ::= "- " [A-Z] [^\n]{8,110} "\n"'''


def options_ask(name):
    return (f"(Out of character: suggest six different things {name} could do or say next, one per line, each a short "
            "sentence starting with a verb, such as \"Ask him about the letter\". Make them lead in different "
            "directions: bold, tender, funny, cautious, curious, unexpected. No dialogue.)")


def make_options(story, seen=(), temperature=1.0, stop=lambda: False):
    """Four suggestions for the latest scene, unlike those already seen. Those are NOT put in the prompt: a small
    model copies what it is shown."""
    p = build_prompt(story, extra_user=options_ask(my_name(story)), reserve=260)
    raw = BACKEND.note(p, 260, stop, grammar=OPTION_GRAMMAR, temperature=temperature) or ""
    out = []
    for line in raw.split("\n"):
        c = re.sub(r"^[\s>*\-•\d.)]+", "", line).strip(" *_")
        if len(c) > 8 and c[-1] in ".!?…\"”" or len(c) > 12:
            if not any(same(c, x, 0.6) for x in list(seen) + out):
                out.append(c)
    return out[:4]


# ---------------------------------------------------------------- cleaning up a scene
END_RE = re.compile(r"^[\s>#*_~\-]*(the end|to be continued|end of (the )?(chapter|scene)[^\n]{0,40}|fin)[\s.!…*_~\-]*$", re.I | re.M)
LIST_RE = re.compile(r"^\s*[>*_\-]*\s*\(?(?:[1-9]|[A-D])[.):\]]\s+\S")
MARKER_RE = re.compile(r"^[\s>#*_]*(choices|options|what (do|will) you do)\b[^\n]*$", re.I)
META_RE = re.compile(r"(?:(?<=[.!?…\"”*)])\s+|\A|\n\n)[*_(]*(?:it'?s (?:all )?(?:up to you|your turn|your move)|the (?:choice|decision|next "
                     r"move) (?:is|hangs|rests)|what (?:will|do|would) you (?:do|say|choose|like to)|how (?:will|do) you "
                     r"(?:respond|react|answer)|whatever you (?:choose|decide)|you have (?:a|one) (?:choice|decision) to make|"
                     r"the ball\b[^.\n]{0,30}\bin your court)", re.I)


def short_paragraphs(text):
    """Break up long paragraphs: before someone speaks, or after about 40 words. Easier to read, and the narrator copies
    the shape of its earlier scenes."""
    out = []
    for para in text.split("\n\n"):
        cur = ""
        for s in re.split(r"(?<=[.!?…])\s+(?=[\"“A-Z])|(?<=[.!?…][\"”])\s+(?=[\"“A-Z])", para):
            whole = cur.count('"') % 2 == 0 and cur.count("“") == cur.count("”")  # not inside a speech
            words = len(cur.split())
            if cur and whole and (words >= 12 and s[0] in "\"“" or words >= 40):
                out.append(cur)
                cur = s
            else:
                cur = (cur + " " + s).strip()
        out.append(cur)
    return "\n\n".join(p for p in out if p)


def clean_scene(text):
    """The scene without lists of options, "what do you do?" endings, THE END lines or leaked instructions."""
    text = re.split(r"\n\s*(?:\[Note to|\(Out of character|\[OOC)|<\|", text)[0]
    text = END_RE.sub("", text).strip()
    text = re.sub(r"^\s*\[?SCENE\]?:?\s*", "", text)
    lines = text.split("\n")
    while lines and (not lines[-1].strip() or LIST_RE.match(lines[-1]) or MARKER_RE.match(lines[-1])):
        if MARKER_RE.match(lines[-1]) and len(lines) < 2:
            break
        lines.pop()
    text = trim_unfinished("\n\n".join(p.strip() for p in "\n".join(lines).split("\n\n") if p.strip(" -*_\n")))
    for m in META_RE.finditer(text):  # "What do you do?" near the end, unless somebody says it
        if m.start() > 0.5 * len(text) and text[: m.start()].count('"') % 2 == 0:
            text = text[: m.start()]
            break
    return short_paragraphs(text.strip())
