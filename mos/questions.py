"""The small questions the model is asked about a story: what happened in its oldest scenes, did this event happen.

A 12B model guesses when a task is big or vague. So each question is tiny, comes with worked examples from another
story (Nora and Ilya), and has a grammar that only allows an answer of the right shape. Raises Interrupted when
something more important needs the GPU.
"""
from .llm import BACKEND, chatml, wanted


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


# ---------------------------------------------------------------- the story so far
RETELL_SYSTEM = ("You are a careful archivist, not a storyteller. You retell scenes of an interactive story as one short, dry "
                 "paragraph. You only write what the scenes state, always with names, and you never add, guess or embellish "
                 "anything. This is fiction for adults.")


def _retell_q(me, scenes):
    return (f"PROTAGONIST: {me} (\"you\" in the scenes)\n\nSCENES:\n{scenes}\n\nRetell these scenes as one short paragraph, in "
            f"order. Keep every name, promise, secret, gift, plan and turning point; drop small talk. Write \"{me}\", never \"you\". At most 150 words.")


RETELL_EXAMPLE = (_retell_q("Nora", """[Nora] I show Ilya the letter from the bank and admit I might lose the house.

[SCENE] Ilya reads it twice. "How much?" he asks. When you say forty thousand, he only folds the letter along its old crease.

"My father's violin is worth more than that," he says quietly. "Don't tell Pell I said so."

[Nora] I make him promise he won't sell it, and give him my spare key, the one with the blue ribbon.

[SCENE] "I promise," Ilya says, slipping the key into his pocket, though his eyes slide to the case by the door."""),
                  "Nora showed Ilya the bank's letter and admitted she might lose her house over a 40,000 debt. Ilya said his "
                  "father's violin is worth more than that and asked her not to tell Pell. He promised Nora not to sell it, "
                  "and she gave him her spare key with the blue ribbon.")


def retell(me, scenes, stop=wanted):
    """Scenes as one paragraph."""
    out = ask(RETELL_SYSTEM, [RETELL_EXAMPLE], _retell_q(me, scenes), 320, stop, stop_at=["\n\n"])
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
