"""Unit tests: python -m unittest discover tests   (no KoboldCpp needed: the model is scripted)"""
import json
import os
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
import uuid

os.environ["STORY_DATA"] = tempfile.mkdtemp(prefix="mystory-test-")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import server  # noqa: E402
from http.server import ThreadingHTTPServer  # noqa: E402
from mos import events, memory, people, prompts, store  # noqa: E402
from mos.kobold import BACKEND, MODEL  # noqa: E402
from mos.questions import Interrupted  # noqa: E402


class FakeModel:
    """Stands in for KoboldCpp: answers by what is asked."""

    def __init__(self):
        self.notes = "MEMORY: Lena gave Damien the brass owl key.\nFACTS:\n- Damien Cross: has Lena's brass owl key"
        self.yes = {"lasting": "yes", "die": "no"}
        self.happened = "yes"
        self.scene = 'Damien nods. "Fine," he says.'
        self.prompts = []

    def count(self, text):
        return len(text) // 4

    def note(self, prompt, max_tokens, stop=lambda: False, stop_at=None, grammar=None, temperature=0.1):
        q = prompt.rsplit("<|im_start|>user", 1)[1]
        self.prompts.append(q)
        if "Write the notes" in q:
            return self.notes
        if "lasting fact" in q:
            return self.yes["lasting"]
        if "certainly die" in q:
            return self.yes["die"]
        if "Is that the case now" in q or "Did it happen" in q:
            return "So. Answer: " + self.happened
        if "Retell these notes" in q:
            return "Lena and Damien met, talked, and slowly came to trust each other over many evenings in the workshop."
        if "six different things" in q:
            return "- Ask him about the letter\n- Kiss him on the cheek\n- Walk out into the rain\n- Open the locked drawer\n"
        return "no"

    def stream(self, prompt, *a, **k):
        self.prompts.append(prompt)
        yield from (w + " " for w in self.scene.split(" "))


FAKE = FakeModel()
for name in ("count", "note", "stream"):
    setattr(BACKEND, name, lambda *a, _n=name, **k: getattr(FAKE, _n)(*a, **k))
server.CFG["portraits"] = False


def story(turns=0, **setup):
    s = dict(store.empty_story(), id=uuid.uuid4().hex, title="T", created=time.time(),
             setup=dict({"name": "Lena", "premise": "p"}, **setup), cast=people.clean_cast([{"name": "Damien Cross", "persona": "Dry."}]))
    for i in range(turns):
        s["turns"].append({"role": "user", "text": f"I do thing {i}."} if i % 2 else {"role": "narrator", "narration": f"Damien does thing {i}. Damien waits."})
    store.save_story(s)
    return s


def facts(s):
    return [f["text"] for f in s["facts"]]


class Base(unittest.TestCase):
    def setUp(self):
        FAKE.__init__()


class Memory(Base):
    def test_newest_scene_waits(self):
        self.assertIsNone(memory.next_chunk(story(3)))       # two scenes, the newest not answered
        self.assertEqual(memory.next_chunk(story(5)), (0, 3))

    def test_remember_and_undo(self):
        s = story(5)
        s = memory.remember(s["id"], s, lambda: False)
        self.assertEqual((s["mem_upto"], len(s["memories"])), (3, 1))
        self.assertEqual(facts(s), ["Damien Cross: has Lena's brass owl key"])
        s["turns"] = s["turns"][:1]
        memory.rewind(s)
        self.assertEqual((s["mem_upto"], s["memories"], s["facts"]), (0, [], []))

    def test_facts(self):
        s = story(5)
        memory.edit(s, "add", "fact", "", "Lena: works at the museum")
        store.save_story(s)
        FAKE.notes = ("MEMORY: Lena quit.\nFACTS:\n- Lena: works at the museum\n- Lena: no longer works at the museum\n"
                      "- World: the museum is closed\n- Damien Cross: is Lena's husband or fiancé")
        s = memory.remember(s["id"], s, lambda: False)
        # known already: skipped. The opposite: kept, after the old one. A guess: dropped.
        self.assertEqual(facts(s), ["Lena: works at the museum", "Lena: no longer works at the museum", "The museum is closed"])

    def test_picks_the_facts_that_matter(self):
        s = story(3)
        s["facts"] = [{"id": str(i), "at": 0, "text": t} for i, t in enumerate(
            ["Lena: has a cat called Biscuit"] + [f"Mia: likes thing{i}" for i in range(20)] + ["Damien Cross: owns a club"])]
        picked = memory.pick_facts(s, "I feed the cat", "Damien nods.", n=3)
        self.assertEqual(picked[0], "Lena: has a cat called Biscuit")
        self.assertIn("Damien Cross: owns a club", picked)

    def test_death_and_undo(self):
        s = story(5)
        s["turns"][2]["narration"] = "Damien is dead. Damien's eyes are empty."
        store.save_story(s)
        FAKE.yes["die"] = "yes"
        s = memory.remember(s["id"], s, lambda: False)
        self.assertTrue(s["cast"][0]["died"])
        self.assertIn("DEAD", prompts.setup_text(s))
        s["turns"] = s["turns"][:1]
        memory.rewind(s)
        self.assertNotIn("died", s["cast"][0])

    def test_interrupted_changes_nothing(self):
        s = story(5)
        FAKE.notes = None
        with self.assertRaises(Interrupted):
            memory.remember(s["id"], s)
        self.assertEqual(store.load_story(s["id"])["mem_upto"], 0)

    def test_fold_and_recall(self):
        s = story(81)
        for i in range(0, 78, 4):
            s["memories"].append({"id": str(i), "from": i, "to": i + 4, "text": f"Lena and Damien talked about topic{i} for a long while, " * 9})
        s["memories"][1]["text"] = "Lena gave Damien her grandfather's compass with the cracked glass."
        s["mem_upto"] = 80
        store.save_story(s)
        s = memory.fold(s["id"], s, 70, lambda: False)
        self.assertEqual(len(s["blocks"]), 1)
        self.assertNotIn("4", [m["id"] for m in memory.open_memories(s, 70)])       # folded...
        found = memory.recall(s, "I ask about the compass", 70)
        self.assertEqual([m["id"] for m, _ in found], ["4"])                         # ...but still found
        self.assertEqual(memory.recall(s, "I kiss him", 70), [])
        self.assertIn("compass", prompts.scene_note(s, "I ask about the compass", 70))

    def test_prompt_never_drops_unremembered_scenes(self):
        s = story(101)
        old = server.CFG.get("recent_tokens")
        server.CFG["recent_tokens"] = 100
        try:
            self.assertEqual(prompts.window_start(s), 0)
            s["mem_upto"] = 60
            self.assertLessEqual(prompts.window_start(s), 60)
            self.assertGreater(prompts.window_start(s), 40)
        finally:
            server.CFG["recent_tokens"] = old

    def test_her_edits(self):
        s = story(5)
        memory.edit(s, "add", "fact", "", "The workshop door is green")
        f = s["facts"][0]
        memory.edit(s, "edit", "fact", f["id"], "The workshop door is blue")
        self.assertEqual(s["facts"][0]["text"], "The workshop door is blue")
        s["turns"] = []
        memory.rewind(s)
        self.assertEqual(len(s["facts"]), 1)
        memory.edit(s, "delete", "fact", f["id"], "")
        self.assertEqual(s["facts"], [])
        with self.assertRaises(KeyError):
            memory.edit(s, "delete", "fact", "nope", "")

    def test_new_names(self):
        s = story()
        text = 'You nod. "Hi," says Marco. The waiter, Marco, bows. I\'m late, and You know it. "Damien," says Damien.'
        self.assertEqual(memory.new_names(s, text), ["Marco"])


class Events(Base):
    def test_countdown(self):
        s = story(5)                                                                # 3 scenes
        events.apply(s, {"op": "add", "text": "Irina arrives", "timing": "in", "n": 2})
        self.assertIsNone(events.due(s))
        s["turns"] += [{"role": "user", "text": "a"}, {"role": "narrator", "narration": "b"}] * 2
        self.assertEqual(events.due(s)["text"], "Irina arrives")

    def test_condition(self):
        s = story(5)
        events.apply(s, {"op": "add", "text": "the lights go out", "timing": "when", "when": "we have dinner"})
        FAKE.happened = "no"
        self.assertIsNone(events.due(s))
        FAKE.happened = "yes"
        self.assertEqual(events.due(s)["text"], "the lights go out")

    def test_not_in_prompt_before_its_time(self):
        s = story(5)
        events.apply(s, {"op": "add", "text": "Irina arrives", "timing": "in", "n": 9})
        self.assertNotIn("Irina", prompts.build_prompt(s))

    def test_job_runs_event_and_undo_restores_it(self):
        s = story(5)
        events.apply(s, {"op": "add", "text": "Irina arrives with a suitcase", "timing": "next"})
        s["turns"].append({"role": "user", "text": "I wait."})
        store.save_story(s)
        job = server.Job(s)
        self.assertTrue(job.write())
        self.assertIn("Irina arrives with a suitcase", FAKE.prompts[0])
        self.assertEqual(job.events[-1]["happened"], "Irina arrives with a suitcase")
        s = store.load_story(s["id"])
        self.assertEqual(s["events"][0]["status"], "done")
        s["turns"] = s["turns"][:-2]
        events.rewind(s)
        self.assertEqual(s["events"][0]["status"], "planned")

    def test_tried_again_then_done(self):
        s = story(6)
        events.apply(s, {"op": "add", "text": "Irina arrives", "timing": "next"})
        store.save_story(s)
        FAKE.happened = "no"
        for want in ("planned", "done"):
            self.assertTrue(server.Job(store.load_story(s["id"])).write())
            self.assertEqual(store.load_story(s["id"])["events"][0]["status"], want)

    def test_bad_input(self):
        s = story()
        for bad in ({"text": "  "}, {"text": "x", "timing": "when"}):
            with self.assertRaises(ValueError):
                events.apply(s, dict(bad, op="add"))


class Scenes(Base):
    def test_clean(self):
        self.assertEqual(prompts.clean_scene("He waits.\n\nWhat do you do?\n1. Run\n2. Hide"), "He waits.")
        self.assertEqual(prompts.clean_scene("He waits for you. What do you do?"), "He waits for you.")
        self.assertEqual(prompts.clean_scene("He takes a step back, raises one eyebrow and waits for you. The ball, as they say, is in your court."),
                         "He takes a step back, raises one eyebrow and waits for you.")
        self.assertEqual(prompts.clean_scene('He turns. "I won\'t stay. What will you do?" he asks.'),
                         'He turns. "I won\'t stay. What will you do?" he asks.')
        self.assertEqual(prompts.clean_scene("He waits.\n\nTHE END"), "He waits.")
        self.assertEqual(prompts.clean_scene("He waits for you by the door. Then he turns and"), "He waits for you by the door.")
        self.assertEqual(prompts.clean_scene('"Where are you going?" he asks.'), '"Where are you going?" he asks.')

    def test_short_paragraphs(self):
        text = ('Damien takes the diary with gentle fingers, as if it were a bird, and opens it. "Ottilie," he says. "She was good." '
                'He hands it back.')
        self.assertEqual(prompts.clean_scene(text).split("\n\n"),
                         ["Damien takes the diary with gentle fingers, as if it were a bird, and opens it.",
                          '"Ottilie," he says. "She was good." He hands it back.'])
        speech = '"' + "I went there. I saw it. " * 12 + 'It was gone."'
        self.assertEqual(prompts.short_paragraphs(speech), speech)                  # a speech is never cut in two

    def test_stops_when_long_enough(self):
        s = story(2)
        para = "Damien puts the cup down and looks at the rain for a while. " * 5
        self.assertIsNone(prompts.enough(s, para))
        self.assertTrue(prompts.enough(s, para + "\n\nThen").endswith("while."))
        self.assertIsNone(prompts.enough(story(2, length="long"), para + "\n\nThen"))
        self.assertIsNone(prompts.enough(s, 'He says, "' + para * 3 + "Then"))      # never inside dialogue

    def test_never_speaks_for_her(self):
        s = story(2, length="long")
        text = "Damien " * 25 + '.\n\n"I am glad," you reply, smiling.'
        self.assertNotIn("glad", prompts.enough(s, text))

    def test_options(self):
        s = story(5)
        self.assertEqual(len(prompts.make_options(s)), 4)
        self.assertEqual(len(prompts.make_options(s, ["Ask him about the letter"])), 3)

    def test_no_plans_or_goals(self):
        p = prompts.build_prompt(story(6)).lower()
        for word in ("chapter", "wants:", "secret plan", "central conflict"):
            self.assertNotIn(word, p)


class Stories(Base):
    def test_cast_edit(self):
        s = story(5)
        c = s["cast"][0]
        out = people.clean_cast([{"id": c["id"], "name": "Damien Cross", "persona": "Drier."}, {"name": "Mia"}], s["cast"], True)
        self.assertEqual((out[0]["id"], out[0]["persona"]), (c["id"], "Drier."))
        self.assertNotIn("introduce", out[0])
        self.assertTrue(out[1]["introduce"])

    def test_story_from_an_older_version_opens(self):
        s = story(3)
        for k in store.empty_story():
            if k not in ("turns", "cast"):
                s.pop(k)
        s.update(plan="x", chapters=[{"n": 1}], memory="HOME: x")
        s["cast"][0].update(goal="rule", notes=["has a scar"])
        store.save_story(s)
        prompts.build_prompt(store.load_story(s["id"]))

    def test_names(self):
        cast = [{"name": "Dr. Adrian Hale"}, {"name": 'Jax "Reaper" Calloway'}]
        self.assertIs(people.find_character(cast, "Adrian"), cast[0])
        self.assertIs(people.find_character(cast, "Jax"), cast[1])
        self.assertTrue(people.named_in("Dr. Adrian Hale", "Adrian nods"))
        self.assertFalse(people.named_in("Dr. Adrian Hale", "The Dr. nods"))


class Web(Base):
    """Through the real web server, as the page uses it."""

    @classmethod
    def setUpClass(cls):
        server.CFG["password"] = ""
        MODEL["state"] = "ready"
        server.Handler.log_message = lambda *a: None
        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.srv.daemon_threads = True
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()

    def call(self, path, body=None, method=None):
        """(status, JSON), or for a scene being written the list of its events."""
        req = urllib.request.Request(f"http://127.0.0.1:{self.srv.server_port}/api/{path}", method=method,
                                     data=None if body is None else json.dumps(body).encode())
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                raw = r.read().decode()
                if r.headers["Content-Type"].startswith("text/event-stream"):
                    return r.status, [json.loads(x[6:]) for x in raw.split("\n\n") if x.startswith("data: ")]
                return r.status, json.loads(raw)
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def test_a_whole_story(self):
        self.assertEqual(self.call("stories", {"premise": " "})[0], 400)
        s = self.call("stories", {"premise": "A bakery.", "name": "Lena", "length": "long", "cast": [{"name": "Damien"}]})[1]
        sid = f"stories/{s['id']}"
        self.assertEqual((s["setup"]["length"], s["setup"]["tone"]), ("long", "soft"))
        self.assertEqual(self.call(f"{sid}/turn", {})[1][-1]["type"], "done")             # the opening
        self.assertEqual(self.call(f"{sid}/turn", {})[0], 400)                            # her turn now
        ev = self.call(f"{sid}/turn", {"action": "I bake."})[1][-1]
        self.assertEqual((ev["type"], ev["turns"]), ("done", 3))
        self.assertEqual(self.call(f"{sid}/retry", {})[1][-1]["turns"], 3)
        self.assertEqual(len(self.call(f"{sid}/choices", {})[1]["choices"]), 4)
        self.assertEqual(self.call(f"{sid}/events", {"op": "add", "text": "Rain", "timing": "in", "n": 5})[1]["events"][0]["n"], 5)
        self.assertEqual(self.call(f"{sid}/events", {"op": "add", "text": ""})[0], 400)
        self.assertEqual(facts(self.call(f"{sid}/memory", {"op": "add", "kind": "fact", "text": "It rains"})[1]), ["It rains"])
        self.assertEqual(self.call(f"{sid}/memory", {"op": "delete", "kind": "fact", "id": "nope"})[0], 404)
        self.assertEqual(self.call(f"{sid}/update", {"tone": "dark", "title": "Crumbs"})[1]["title"], "Crumbs")
        self.assertEqual(len(self.call(f"{sid}/undo", {})[1]["turns"]), 1)
        self.assertEqual(self.call("stories")[1][0]["id"], s["id"])
        self.assertEqual(self.call(f"{sid}/nonsense", {})[0], 404)
        self.assertEqual(self.call(f"{sid}/stream")[0], 404)
        self.assertEqual(self.call(f"{sid}/pic/me")[0], 404)
        self.assertEqual(self.call(sid, method="DELETE")[0], 200)
        self.assertEqual(self.call(sid)[0], 404)

    def test_characters_added_meanwhile_stay(self):
        s = story(5)
        s["cast"].append({"id": "a" * 12, "name": "Irina", "persona": "", "auto": True, "born": 3})
        s["facts"] = [{"id": "1", "at": 1, "text": "Damien Cross: is tall"}, {"id": "2", "at": 1, "text": "Irina: paints"}]
        store.save_story(s)
        out = self.call(f"stories/{s['id']}/update", {"cast": [{"name": "Mia"}], "shown": [s["cast"][0]["id"]]})[1]
        self.assertEqual([c["name"] for c in out["cast"]], ["Mia", "Irina"])              # Damien removed, Irina unseen: kept
        self.assertEqual(facts(out), ["Irina: paints"])

    def test_login(self):
        server.CFG["password"] = "test-only"
        try:
            self.assertEqual(self.call("stories")[0], 401)
            self.assertEqual(self.call("login", {"password": "test-only"})[0], 200)
        finally:
            server.CFG["password"] = ""

    def test_page(self):
        for path in ("", "app.js", "../config.json"):
            with urllib.request.urlopen(f"http://127.0.0.1:{self.srv.server_port}/{path}") as r:
                self.assertNotIn(b"koboldcpp_url", r.read())


if __name__ == "__main__":
    unittest.main()
