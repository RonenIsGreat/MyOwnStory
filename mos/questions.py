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
SUM_SYSTEM = ("You are a careful archivist, not a storyteller. You sum up scenes of an interactive story in a short, dry paragraph. "
              "You only write what the scenes state, always with names, and you never add, guess, interpret or embellish anything. "
              "This is fiction for adults.")


# No worked example, unlike the other questions: with a lot to read, the model copied lines from it into the summary.
def sum_up(me, scenes, stop=wanted):
    """These scenes as one paragraph."""
    question = (f"PROTAGONIST: {me} (\"you\" in the scenes)\n\nSCENES:\n{scenes}\n\nSum up these scenes in one paragraph, in order, "
                "in the past tense. Keep every name (also of pets and places), number, debt, promise, secret, gift, plan and turning point; leave out chores, small "
                f"talk, moods and descriptions. Write \"{me}\", never \"you\". At most 130 words.")
    return _paragraph(question, 300, stop)


def condense(text, stop=wanted):
    """A few paragraphs of a summary as one of about half the length (it writes less than it is allowed)."""
    words = max(60, len(text.split()) * 2 // 3)
    question = (f"SUMMARY OF AN OLD PART OF THE STORY:\n{text}\n\nMake this shorter by leaving things out: one paragraph, in the same order, keeping its own words for "
                "who did, gave or said what to whom. Keep the names "
                "(also of family, pets and places), dates, numbers, debts, promises, secrets, gifts, plans and turning points; leave out what "
                f"no longer matters. At most {words} words.")
    return _paragraph(question, words * 2 + 40, stop)


def _paragraph(question, most, stop):
    out = " ".join(ask(SUM_SYSTEM, [], question, most, stop, r"root ::= [A-Z] [^\n]+").split())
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
