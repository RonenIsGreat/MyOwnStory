"""What the narrator is told, and cleaning up what it writes.

Kept simple on purpose: the rules, her character cards and notes, then the whole chat word for word, and a short note right
before it writes. Only when the chat no longer fits do its older scenes become one summary (see memory). The beginning
rarely changes, so the model reuses what it already read.
"""
import re

from .llm import BACKEND, chatml
from .memory import summary, told_upto
from .people import cast_of
from .store import my_name, player
from .text import clip, same, trim_unfinished
from .turns import as_played, played_by

# How dark a romance gets: her choice per story. The other genres get no instructions about tone.
# "Soft dark" is as the reader described it: people around her get hurt and killed, but she herself is never in real danger.
# In "Dark & intense" she may be in danger too.
# danger: the narrator may bring it in by itself (otherwise it only follows her lead).
# mood: the reminder right before each scene. The brief is far from there, and a small model drifts to sweet.
TONES = {
    "sweet": {
        "name": "Sweet & funny",
        "brief": "warm, sweet and funny: banter, flirting and playful teasing. No violence, cruelty, abuse or real danger.",
    },
    "soft": {
        "name": "Soft dark",
        "danger": True,
        "brief": "soft dark romance. The world is dangerous: there are enemies, violence and secrets, and people get hurt or "
                 "killed. Unless their description says otherwise, the love interest is dangerous too: possessive, secretive, "
                 "feared by others and deadly to them, but never cruel or abusive to the protagonist. The protagonist is never "
                 "in real danger: nobody seriously hurts, captures or traps them, and whenever they want to escape or slip "
                 "away, it works. Chemistry, tender moments and humor matter as much as the danger. No drawn-out gore.",
        "mood": "Keep the dark undertone: a secret, a warning, something left unsaid. Open danger only when it fits, and "
                "never real danger for {name}.",
    },
    "dark": {
        "name": "Dark & intense",
        "danger": True,
        "brief": "dark romance. The world has enemies, crime and secrets, and people get hurt or killed. Unless their "
                 "description says otherwise, the love interest is dangerous: possessive, secretive, feared by others and "
                 "capable of violence. They are drawn to the protagonist and don't hide it, and they don't turn harmless or "
                 "sugary. The protagonist can be threatened, followed or caught up in the danger. Tenderness is rare and "
                 "means more because of it. No drawn-out gore.",
        "mood": "Keep the dark undertone: a secret, a warning, something left unsaid. Open danger only when it fits.",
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
    """Her choice in a romance, None in the other genres."""
    s = story["setup"]
    return (TONES.get(s.get("tone")) or TONES["soft"]) if s.get("theme", "romance") == "romance" else None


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


SYSTEM = """You are the narrator of a private interactive story for one adult reader. The reader plays {name}: they write what {name} does and says, and you write what happens next and play everyone else.

{setup}
HOW YOU NARRATE
- Second person, present tense. "You" is {name}. Never write {name}'s words, thoughts, feelings or decisions.
- Whatever the reader writes really happens, exactly as they wrote it. Follow their lead: {lead}.
- Everyone stays who their description says they are, with their own voice, humor and opinions. They react in proportion: a question is not an attack.
- Stay true to the descriptions and to everything that happened so far. Don't make up a past or facts about {name}: if something was never said, people don't know it, and may ask.
- Plain and concrete: mostly dialogue (in "double quotes") and small actions, {length}. Stop when it is {name}'s turn; never list options.
- All characters are adults. Romantic and mature themes are fine when the reader takes the story there.

EXAMPLE of a turn, only for the style (other people, another story):
Reader: I slide the bank's letter across the table and tell him I might lose the house.
Narrator: Ilya reads it twice, then folds it along the old crease.

"Forty thousand," he says. "And you waited until dessert."
"""


def setup_text(story):
    s, me = story["setup"], player(story)
    lines = [f"PROTAGONIST: {me['name'] or 'the reader'}{' - ' + me['persona'] if me.get('persona') else ''}",
             f"GENRE: {s.get('genre') or 'interactive fiction'}", *([f"TONE: {tone_of(story)['brief']}"] if tone_of(story) else []),
             f"WORLD: {world_of(story)}", f"HOW IT BEGAN: {s.get('premise') or 'Surprise me.'}"]
    people = []
    for c in cast_of(story):
        line = f"- {c['name']}"
        if c.get("died"):
            line += " (DEAD: appears only in memories, dreams or photographs)"
        if c.get("persona"):
            line += f": {c['persona']}"
        people.append(line)
    if people:
        lines.append("CHARACTERS:\n" + "\n".join(people))
    if story["facts"]:
        lines.append("ALWAYS TRUE (the reader's own notes):\n" + "\n".join("- " + f["text"] for f in story["facts"]))
    if story.get("notes", "").strip():
        lines.append("THE READER'S WISHES (always respect them):\n" + story["notes"].strip())
    return "\n".join(lines) + "\n"


def story_so_far(story):
    """The summary of the scenes that no longer fit."""
    parts = [x["text"] for x in summary(story) if x["text"]]
    return "\nTHE STORY SO FAR (the summary of the earlier scenes; all of it is true):\n" + "\n\n".join(parts) + "\n" if parts else ""


def lead_of(story):
    """What the narrator may bring in by itself."""
    if (tone_of(story) or {}).get("danger"):
        return "you may bring in danger that fits the tone and the story, but not in every scene, and the reader decides where the story goes"
    return "no threats, strangers or twists of your own"


def build_system(story):
    name = player(story)["name"] or "the reader"
    return chatml("system", SYSTEM.format(name=name, setup=setup_text(story), length=length_of(story)["ask"], lead=lead_of(story)) + story_so_far(story))


def scene_note(story, turn, before, event=None, rewrite=None):
    """The short note right before the narrator writes.
    turn: hers, which this scene answers (None for the opening). rewrite: (what she wants different, the old version)."""
    name = my_name(story)
    action, kind = (turn["text"], turn.get("kind", "do")) if turn else ("", "opening")
    turns = story["turns"]
    parts = []

    before_switch = {my_name(as_played(story, t)): 1 for t in turns[before:] if played_by(story, t) != story["me"]}
    if before_switch:
        parts.append(f"The reader plays {name} now: \"you\" is {name}. In the earlier scenes \"you\" was "
                     f"{' and '.join(before_switch)}, who is an ordinary character now: refer to them by name, and let them "
                     "speak and act by themselves.")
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

    mood = (tone_of(story) or {}).get("mood")
    if mood and not rewrite:  # what she asks to change comes first, such as "Funnier"
        parts.append(mood.format(name=name))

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


def chat_room(story):
    """How many tokens of the story fit word for word, next to the rules, the characters and the scene to be written."""
    return BACKEND.context_size - BACKEND.count(build_system(story)) - reply_tokens(story, MOST_ROOM) - NOTE_ROOM


NOTE_ROOM = 1200  # for the note before the scene (with an event or the version to replace) and small questions


def chat_keep(story):
    """How many tokens stay word for word when the rest is summed up."""
    return int(0.4 * chat_room(story))


def first_shown(story):
    """Index of the first turn shown word for word: always a scene, not her answer to one."""
    start = told_upto(story)
    return start - 1 if 0 < start < len(story["turns"]) and story["turns"][start]["role"] == "user" else start


def chat_size(story):
    texts = [turn_chatml(t) for t in story["turns"][first_shown(story):]]
    BACKEND.prime(texts)
    return sum(BACKEND.count(x) for x in texts)


def build_prompt(story, event=None, extra_user=None, reserve=None, rewrite=None):
    """The whole prompt for the next scene (or, with extra_user, for a question about the current moment)."""
    turns = story["turns"]
    start = first_shown(story)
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
    system, last = build_system(story), chatml("user", last)
    budget = BACKEND.context_size - (reserve or reply_tokens(story, MOST_ROOM)) - 64
    BACKEND.prime([system, last] + first + body)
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
    raw = BACKEND.note(p, 260, stop, grammar=OPTION_GRAMMAR, temperature=temperature, what="suggested options") or ""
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
    text = re.sub(r"`([^`\n]+)`", r'"\1"', text)  # some models put speech in backticks, and then copy themselves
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
