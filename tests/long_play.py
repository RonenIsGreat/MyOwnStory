"""A long story against the real model with a small context: are details from far back still right?

    python tests/long_play.py
Plants details, buries them under many other scenes, then asks about them. Also tries planned events, undo,
suggested actions and the other lengths.
"""
import re
import sys

from play import load_story, new_story, play, save_story, server, show_memory
from mos import events, memory, prompts
from mos.llm import BACKEND, gpu_first

PLANT = ["I tell Damien my cat is called Biscuit and only has three legs.",
         "I give Damien my grandfather's compass, the one with a cracked glass, for luck.",
         "Damien tells me he has a younger sister called Irina who lives in Lisbon.",
         "I make Damien promise to never lie to me about where he goes at night."]
FILLER = ["I go back to gluing the spine of an old atlas.", "I ask Mia what she's cooking tonight.", "I complain about the rain.",
          "I beat Damien at cards.", "I fall asleep on the sofa.", "I go for a walk along the river with Mia.", "I burn the toast.",
          "I ask Damien to teach me to dance.", "I go to the market and buy oranges.", "I tease Damien about his coat.",
          "I fix the wobbly table.", "I read out loud from a terrible novel.", "I ask Mia for advice about my hair.",
          "I skip ahead two weeks.", "I paint the workshop door green.", "I order pizza for everyone."]
ASK = [("I ask Damien what my cat is called, as a test.", r"Biscuit"),
       ("I ask Damien if he still has what I gave him for luck.", r"compass"),
       ("I ask Damien where his sister lives.", r"Lisbon|Irina"),
       ("I ask Damien what he promised me about his nights.", r"\blie|\blying|truth|honest|where I (go|am|was)")]

if __name__ == "__main__":
    server.CFG.update(portraits=False, context_size=int(sys.argv[1]) if len(sys.argv) > 1 else 5000)
    BACKEND.ready()
    sid = new_story()["id"]
    play(sid)
    for a in PLANT + FILLER:
        play(sid, a)
    score = 0
    for a, want in ASK:
        ok = bool(re.search(want, play(sid, a), re.I))
        score += ok
        print("   ==> remembered" if ok else f"   ==> FORGOT ({want})")
    print(f"\nRECALL: {score}/{len(ASK)}")
    show_memory(sid)

    print("\n================ PLANNED EVENTS")
    s = load_story(sid)
    events.apply(s, {"op": "add", "text": "Damien's sister Irina turns up at the door with a suitcase", "timing": "next"})
    events.apply(s, {"op": "add", "text": "the power goes out", "timing": "when", "when": "Lena and Damien are having dinner"})
    save_story(s)
    for a in ["I put the kettle on.", "I ask Irina how her flight was.", "I go upstairs to change.",
              "I sit down to dinner with Damien and pour the wine."]:
        play(sid, a)
        print("   events:", [(e["text"][:30], e["status"], bool(e.get("tried"))) for e in load_story(sid)["events"]])

    print("\n================ OPTIONS", gpu_first(lambda: prompts.make_options(load_story(sid))))
    s = load_story(sid)
    n = len(s["blocks"])
    for _ in range(3):
        s["turns"] = s["turns"][:-2]
    memory.rewind(s), events.rewind(s)
    print("undo 3: paragraphs", n, "->", len(s["blocks"]), "events", [e["status"] for e in s["events"]])
    for length in ("medium", "long"):
        s = new_story({"length": length})
        play(s["id"])
        play(s["id"], "I ask him why he really came.")
