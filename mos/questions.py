"""Every small question the model is asked about a story: what to note down, who is new, did this happen.

A 12B model guesses when a task is big or vague. So each question is tiny, comes with worked examples from another
story (Nora and Ilya), and has a grammar that only allows an answer of the right shape. Raises Interrupted when
something more important needs the GPU.
"""
import json
import re

from .kobold import BACKEND, chatml, wanted
from .text import whole


class Interrupted(Exception):
    """A scene is waiting for the GPU: drop this work, it is done again later."""


def ask(system, examples, question, max_tokens, stop, grammar=None, stop_at=None, temperature=0.1):
    prompt = (chatml("system", system) + "".join(chatml("user", q) + chatml("assistant", a) for q, a in examples)
              + chatml("user", question) + "<|im_start|>assistant\n")
    out = BACKEND.note(prompt, max_tokens, stop, stop_at, grammar, temperature)
    if out is None:
        raise Interrupted
    return out


def ask_yes(system, examples, question, stop):
    return ask(system, examples, question, 2, stop, 'root ::= "yes" | "no"', temperature=0.01) == "yes"


def ask_why(system, examples, question, stop):
    """The model first says what it sees: slower (about a second) but clearly more reliable.
    The grammar keeps it from answering first: no "Yes..." at the start, no colon before "Answer:"."""
    return ask(system, examples, question, 60, stop,
               r'root ::= [A-XZ] [^\n:\[]{10,160} " Answer: " ("yes" | "no")').endswith("yes")


# ---------------------------------------------------------------- notes on new scenes
ARCHIVIST = ("You are a careful archivist, not a storyteller. You turn scenes of an interactive story into short, dry "
             "notes. You only write what the scenes state, always with names, and you never add, guess or embellish "
             "anything. This is fiction for adults.")


def _note_q(me, names, known, scenes):
    return (f"PROTAGONIST: {me} (\"you\" in the scenes)\nOTHER CHARACTERS: {', '.join(names) or 'none yet'}\n"
            "ALREADY KNOWN:\n" + ("\n".join("- " + k for k in known) or "- nothing yet")
            + f"\n\nSCENES:\n{scenes}\n\nWrite the notes: MEMORY in at most 40 words, then the new lasting FACTS, one short "
              "thing per line: homes, work, family, possessions, gifts, health, relationships, secrets, promises and plans. Keep "
              "the telling detail (a name, a number, what it looks like). No opinions, moods, impressions or what people "
              "just did. Usually there are none or one.")


NOTE_EXAMPLES = [
    (_note_q("Nora", ["Ilya Brandt", "Aunt Pell"], ["The story: A nurse falls for the musician next door.", "Nora: is a nurse at St. Brigid's hospital", "Ilya Brandt: is a violinist"],
             """[Nora] I show Ilya the letter from the bank and admit I might lose the house.

[SCENE] Ilya reads it twice. "How much?" he asks. When you say forty thousand, he doesn't flinch; he only folds the letter along its old crease.

"My father's violin is worth more than that," he says quietly. "Don't tell Pell I said so."

[Nora] I make him promise he won't sell it, and give him my spare key, the one with the blue ribbon, in case he needs somewhere to hide.

[SCENE] "I promise," Ilya says, slipping the key into his pocket, though his eyes slide to the case by the door. Rain ticks against the glass."""),
     """MEMORY: Nora told Ilya she may lose her house over a 40,000 debt to the bank. Ilya said his father's violin is worth more and asked her not to tell Aunt Pell; he promised Nora he won't sell it, and she gave him her spare key with the blue ribbon.
FACTS:
- Nora: owes the bank 40,000 and may lose her house
- Ilya Brandt: owns his father's violin, worth more than 40,000
- Ilya Brandt: has Nora's spare house key, with a blue ribbon on it"""),
    (_note_q("Nora", ["Ilya Brandt", "Aunt Pell"], ["The story: A nurse falls for the musician next door.", "Nora: owes the bank 40,000 and may lose her house"],
             """[Nora] I lean my head on his shoulder and watch the rain.

[SCENE] He goes very still, then lets out a breath. "You're warm," he says, sounding almost annoyed about it.

Thunder rolls somewhere past the harbour, and neither of you moves."""),
     """MEMORY: Nora rested her head on Ilya's shoulder while they watched the rain together, and he let her.
FACTS:
- none"""),
    (_note_q("Nora", ["Ilya Brandt", "Aunt Pell"], ["The story: A nurse falls for the musician next door.", "Nora: lives in her aunt's attic"],
             """[Nora] I carry the last box up to his flat on Canal Street and kiss him in the doorway.

[SCENE] "So you live here now," Ilya says, a little stunned, and kisses you back. Two floors down, Aunt Pell's voice echoes: "I saw that!\""""),
     """MEMORY: Nora moved out of her aunt's attic and into Ilya's flat on Canal Street, and they kissed in the doorway; Aunt Pell saw it.
FACTS:
- Nora: no longer lives in her aunt's attic, lives with Ilya on Canal Street
- Ilya Brandt: is now Nora's lover
- Aunt Pell: knows about Nora and Ilya"""),
]


def note_grammar(names):
    """Facts are about someone we know, or about the world: free names made the model cut sentences in half."""
    who = " | ".join(json.dumps(n + ": ", ensure_ascii=False) for n in names + ["World"])
    return r'''root ::= "MEMORY: " mem "\nFACTS:\n" ("- none" | fact ("\n" fact)? ("\n" fact)?)
mem ::= [^\n ] [^\n]{20,330}
fact ::= "- " who [a-zA-Z] [^\n:;]{5,89}
who ::= ''' + who


def take_notes(me, names, known, scenes, stop=wanted):
    """What to remember of these scenes: (memory, [(name, fact)])."""
    out = ask(ARCHIVIST, NOTE_EXAMPLES, _note_q(me, names, known, scenes), 260, stop, note_grammar([me] + names))
    head, _, tail = out.partition("\nFACTS:")
    memory = head.replace("MEMORY:", "", 1).strip()
    if memory[-1:] not in ".!?\"”":
        memory = memory[: memory.rfind(". ") + 1] or memory + "."
    facts = []
    for line in tail.split("\n"):
        name, sep, what = line.strip(" -").partition(": ")
        what = whole(what, 90).rstrip(".")
        if sep and what and not GUESS_RE.search(what):
            facts.append((name, what))
    return memory, facts


# A wrong "fact" does more harm than a missing one: anything the model is only guessing at is dropped.
GUESS_RE = re.compile(r"\b(likely|probably|possibly|perhaps|maybe|presumably|seems?|seemingly|appears? to|might be|may be|suggesting|indicating|showing|"
                      r"\w+ or (fianc|husband|wife|boyfriend|girlfriend|partner|lover|friend)\w*)\b", re.I)

LASTING_SYSTEM = "You decide what is worth keeping in the notes of a long story. Answer yes or no."


def _lasting_q(note):
    return f"NOTE: {note}\nIs this a lasting fact, still true and worth knowing weeks later?"


LASTING_EXAMPLES = [(_lasting_q(n), a) for n, a in [
    ("Nora: owes the bank 40,000", "yes"), ("Nora: is drinking tea by the window", "no"),
    ("Ilya Brandt: is allergic to shellfish", "yes"), ("Ilya Brandt: looked tired and sighed", "no"),
    ("Ilya Brandt: promised to take Nora to Vienna", "yes"), ("Nora: is walking home in the rain with Ilya", "no"),
    ("Aunt Pell: knows about the debt", "yes"), ("Nora: feels nervous about what Ilya said", "no"),
    ("Nora: wears her mother's ring on a chain", "yes"), ("Weather: it is snowing", "no"),
    ("Ilya Brandt: finds Nora's work charming", "no"), ("Nora: won a game of chess against Ilya", "no"),
    ("Ilya Brandt: gave Nora his father's watch", "yes"), ("Aunt Pell: teased Nora about Ilya", "no"),
    ("Nora: asked Ilya to teach her the violin", "no"), ("Ilya Brandt: has a brother in Oslo", "yes"),
    ("Ilya Brandt: is wearing a grey suit", "no"), ("Nora: pretends to be engaged to Ilya", "yes"),
    ("Ilya Brandt: is now Nora's lover", "yes"), ("Nora: often scowls at Ilya", "no"),
    ("Nora: is not afraid to speak her mind", "no"), ("Ilya Brandt: feels a connection to Nora's late mother", "no"),
    ("Ilya Brandt: remembers the name of Nora's street", "no"), ("Nora: her spare key has a blue ribbon on it", "yes"),
    ("Ilya Brandt: has visited Nora's shop before", "no"), ("Nora: lives in a flat on Canal Street", "yes"),
    ("Nora: accepted Ilya's invitation to dinner", "no"), ("Ilya Brandt: finds Nora's fear of spiders endearing", "no")]]


def is_lasting(fact, stop=wanted):
    return ask_yes(LASTING_SYSTEM, LASTING_EXAMPLES, _lasting_q(fact), stop)


# ---------------------------------------------------------------- people
PERSON_SYSTEM = "You keep the list of characters of a story. You only use what the scenes say."


def _person_q(name, scenes):
    return (f"SCENES:\n{scenes}\n\nIs {name} a person in this story who has a name? If yes, describe in one sentence who "
            "they are (role, looks, manner), using only what the scenes say. If it is a place, thing, animal, brand or "
            "someone only mentioned in passing, answer no.")


PERSON_EXAMPLES = [
    (_person_q("Marguerite", """[SCENE] "You're late," says Marguerite, the gallery's owner, peering over half-moon glasses. She smells of turpentine and peppermint.

"Marguerite, be kind," Ilya sighs."""),
     "yes: Owner of the gallery, with half-moon glasses and a smell of turpentine and peppermint; sharp-tongued."),
    (_person_q("Vienna", """[SCENE] "Come to Vienna with me," Ilya says. Vienna, with its coffee houses and its opera."""), "no"),
    (_person_q("Biscuit", """[SCENE] Biscuit, Nora's old spaniel, thumps his tail on the rug."""), "no"),
    (_person_q("Copper Lantern", """[Nora] I ask him to the Copper Lantern on Friday.

[SCENE] The Copper Lantern is packed. "Best soup in town," Ilya says."""), "no"),
    (_person_q("Tomas", """[SCENE] "Table for two?" The waiter, Tomas, is all elbows and enthusiasm. Tomas drops the menus twice."""),
     "yes: Waiter; clumsy, young and enthusiastic."),
]

PET_RE = re.compile(r"\b(cat|kitten|dog|puppy|horse|parrot|rabbit|pet)\b", re.I)
PERSON_GRAMMAR = r'root ::= "no" | "yes: " [^\n]{15,260}'


def describe_person(name, scenes, stop=wanted):
    """One line on who this is, or None if it isn't a person."""
    out = ask(PERSON_SYSTEM, PERSON_EXAMPLES, _person_q(name, scenes), 80, stop, PERSON_GRAMMAR)
    return out[4:].strip() if out.startswith("yes:") and not PET_RE.search(out) else None


DEATH_SYSTEM = "You keep the list of who is alive in a story. Answer yes or no."


def _death_q(name, scenes):
    return f"SCENES:\n{scenes}\n\nDid {name} certainly die in these scenes (not hurt, unconscious, missing or threatened)?"


DEATH_EXAMPLES = [
    (_death_q("Ilya", "[SCENE] Ilya slumps against the wall, blood on his shirt. \"I'm fine,\" he lies. \"Dead men don't complain.\""), "no"),
    (_death_q("Osei", "[SCENE] The shot echoes. Osei falls, and when you reach him his eyes are open and empty. He is gone."), "yes"),
    (_death_q("Aunt Pell", "[SCENE] \"He killed my brother,\" Aunt Pell whispers, gripping the rail."), "no"),
]


def died(name, scenes, stop=wanted):
    return ask_yes(DEATH_SYSTEM, DEATH_EXAMPLES, _death_q(name, scenes), stop)


# ---------------------------------------------------------------- the story so far
FOLD_EXAMPLE = ("""NOTES, in order:
- Nora told Ilya she may lose her house over a 40,000 debt. He promised not to sell his father's violin, and she gave him her spare key.
- Nora rested her head on Ilya's shoulder while they watched the rain.
- Aunt Pell found the bank's letter and slapped Ilya for hiding it.
- Nora had soup with Ilya at the Blue Door.
- Ilya sold the violin in secret, paid the debt, and told Nora it was an inheritance.

Retell these notes as one short paragraph, in order.""",
                "Nora admitted to Ilya that she might lose her house over a 40,000 debt; he promised not to sell his "
                "father's violin, and she gave him her spare key. They grew closer. Aunt Pell found the bank's letter and "
                "slapped Ilya for hiding it. Ilya then broke his promise: he secretly sold the violin, paid the debt, and "
                "told Nora the money was an inheritance.")


def retell(notes, stop=wanted):
    """Several notes as one paragraph."""
    out = ask(ARCHIVIST, [FOLD_EXAMPLE], "NOTES, in order:\n" + "\n".join("- " + n for n in notes)
              + "\n\nRetell these notes as one short paragraph, in order. Keep every name, promise, secret, gift and "
                "turning point; drop small talk. At most 120 words.", 260, stop, stop_at=["\n\n"])
    out = " ".join(out.split())
    return out if out[-1:] in ".!?\"”" else out[: out.rfind(".") + 1]


# ---------------------------------------------------------------- planned events
FIT_SYSTEM = ("You help with the timing of a story. Say in one short sentence where things stand at the end, then answer "
              "yes or no.")


def _fit_q(condition, scenes):
    return f"STORY:\n{scenes}\n\nCONDITION: {condition}\nIs that the case now?"


FIT_EXAMPLES = [
    (_fit_q("we are alone at the lake house", """[SCENE] The last guests drive off and the lake house door clicks shut. Ilya leans on it. "Just us, then."

[Nora] I take off my shoes."""), "Nora and Ilya are alone in the lake house. Answer: yes"),
    (_fit_q("we are alone at the lake house", """[SCENE] "The lake house is an hour from here," Ilya says, starting the car.

[Nora] I turn on the radio."""), "They are still driving there. Answer: no"),
    (_fit_q("Nora is at work", """[SCENE] "Late again," says the head nurse.

[Nora] I pull on my scrubs and start my rounds."""), "Nora is starting her shift. Answer: yes"),
    (_fit_q("the concert has started", """[SCENE] Ilya tunes his violin. "Tomorrow," he says. "I can't feel my hands."

[Nora] I kiss his fingers."""), "The concert is tomorrow. Answer: no"),
    (_fit_q("we arrive at the hospital", """[SCENE] Ilya knocks and comes in with your coat. "The hospital rang. They want you early."

[Nora] I tell him he forgot my scarf."""), "They are still at home and have not left yet. Answer: no"),
    (_fit_q("we arrive at the hospital", """[SCENE] Ilya takes the last corner too fast.

[Nora] We park at the hospital and I run inside."""), "Nora has just arrived at the hospital. Answer: yes"),
]


def is_the_case(condition, scenes, stop):
    return ask_why(FIT_SYSTEM, FIT_EXAMPLES, _fit_q(condition, scenes), stop)


HAPPENED_SYSTEM = ("You check whether an event happened in a scene. Say in one short sentence what the scene shows, then "
                   "answer yes or no.")


def _happened_q(event, scene):
    return f"EVENT: {event}\nSCENE: {scene}\nDid it happen?"


HAPPENED_EXAMPLES = [
    (_happened_q("Ilya's ex-wife turns up", """The bell over the door rings. A woman in a red coat looks past you. "Hello, Ilya," she says. "You still have my ring.\""""),
     "A woman who once wore Ilya's ring arrives. Answer: yes"),
    (_happened_q("Ilya's ex-wife turns up", """Ilya stirs his coffee. "I was married once," he says."""),
     "Ilya only mentions he was married; nobody arrives. Answer: no"),
    (_happened_q("a storm cuts the power", """The lights flicker, buzz, and die. Outside, the whole street has gone black."""),
     "The lights go out in the whole street. Answer: yes"),
    (_happened_q("Ilya proposes to Nora", """"Pass the salt," says Ilya. "You look nice today." """),
     "Ilya pays Nora a compliment at the table. Answer: no"),
]


def happened(event, scene, stop):
    return ask_why(HAPPENED_SYSTEM, HAPPENED_EXAMPLES, _happened_q(event, scene), stop)
