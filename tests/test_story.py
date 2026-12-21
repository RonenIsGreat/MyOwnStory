"""Unit tests: python -m unittest discover tests   (no model needed: it is scripted)"""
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
from mos import events, memory, people, prompts, store, turns  # noqa: E402
from mos.llm import BACKEND, MODEL  # noqa: E402
from mos.questions import Interrupted  # noqa: E402


class FakeModel:
    """Stands in for the model: answers by what is asked."""

    def __init__(self):
        self.notes = "MEMORY: Lena gave Damien the brass owl key.\nFACTS:\n- Damien Cross: has Lena's brass owl key"
        self.yes = {"lasting": "yes", "die": "no"}
        self.happened = "yes"
        self.scene = 'Damien nods. "Fine," he says.'
        self.prompts = []

    def count(self, text):
        return len(text) // 4

    def use(self, key):
        self.used = key

    def ready(self):
        pass

    def note(self, prompt, max_tokens, stop=lambda: False, stop_at=None, grammar=None, temperature=0.1, what=None):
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
for name in ("count", "note", "stream", "use", "ready"):
    setattr(BACKEND, name, lambda *a, _n=name, **k: getattr(FAKE, _n)(*a, **k))
server.CFG["portraits"] = False
server.CFG["energy"] = False  # tests/test_energy.py turns it on


def story(turns=0, **setup):
    s = dict(store.empty_story(), id=uuid.uuid4().hex, title="T", created=time.time(),
             setup=dict({"premise": "p"}, **setup))
    s["cast"], s["me"] = people.clean_cast([{"name": "Lena", "me": True}, {"name": "Damien Cross", "persona": "Dry."}])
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
        self.assertTrue(s["cast"][1]["died"])
        self.assertIn("DEAD", prompts.setup_text(s))
        s["turns"] = s["turns"][:1]
        memory.rewind(s)
        self.assertNotIn("died", s["cast"][1])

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
        self.assertIn("compass", prompts.scene_note(s, {"text": "I ask about the compass"}, 70))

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


class Turns(Base):
    """Versions of a scene, rewriting, her own edits, and what she writes as the author."""

    def rewrite(self, s, hint=""):
        s = store.load_story(s["id"])
        job = server.Job(s, hint)
        job.run()
        return store.load_story(s["id"]), job

    def test_versions(self):
        s = story(3)
        FAKE.scene = "Damien laughs out loud at that."
        s, _ = self.rewrite(s, "funnier")
        last = s["turns"][-1]
        self.assertEqual((len(s["turns"]), last["version"], last["hint"]), (3, 1, "funnier"))
        self.assertIn("Damien laughs", last["narration"])
        self.assertIn("with this change: funnier", FAKE.prompts[0])
        self.assertIn("Damien does thing 2", FAKE.prompts[0])  # it sees the version she didn't like
        server.show_version(s, 0)
        self.assertIn("Damien does thing 2", s["turns"][-1]["narration"])
        self.assertNotIn("hint", s["turns"][-1])
        server.show_version(s, 1)
        self.assertIn("Damien laughs", s["turns"][-1]["narration"])
        with self.assertRaises(KeyError):
            server.show_version(s, 2)

    def test_stopped_rewrite_keeps_the_scene(self):
        s = story(3)
        before = s["turns"][-1]["narration"]
        job = server.Job(store.load_story(s["id"]), "")
        job.stop = True
        job.run()
        self.assertEqual(store.load_story(s["id"])["turns"][-1], {"role": "narrator", "narration": before})

    def test_only_some_versions_are_kept(self):
        t = {"role": "narrator", "narration": "v0", "pic": {"key": "a"}}
        gone = [x for i in range(1, 15) for x in turns.add_version(t, {"narration": f"v{i}"})]
        self.assertEqual((len(t["versions"]), t["narration"], gone[0]["pic"]), (turns.MOST_VERSIONS, "v14", {"key": "a"}))

    def test_event_belongs_to_its_version(self):
        s = story(3)
        FAKE.happened = "no"
        s, _ = self.rewrite(s)                                           # version 1: without the event
        events.apply(s, {"op": "add", "text": "It starts to snow", "timing": "next"})
        store.save_story(s)
        FAKE.happened = "yes"
        s, _ = self.rewrite(s)                                           # version 2: it happens
        self.assertEqual(s["events"][0]["status"], "done")
        server.show_version(s, 1)
        self.assertEqual(s["events"][0]["status"], "planned")
        server.show_version(s, 2)
        self.assertEqual(s["events"][0]["status"], "done")

    def test_edited_scene_is_noted_down_again(self):
        s = story(9)
        for _ in range(2):
            s = memory.remember(s["id"], s, lambda: False)
            FAKE.notes = "MEMORY: They argue.\nFACTS:\n- Lena: has a twin brother called Tom"
        self.assertEqual(len(s["facts"]), 2)
        server.edit_turn(s, 2, "Damien gives the key back.")
        store.save_story(s)
        self.assertEqual(facts(s), ["Lena: has a twin brother called Tom"])
        FAKE.notes = "MEMORY: Damien gave the key back.\nFACTS:\n- Lena: has her brass owl key back"
        s = memory.remember(s["id"], s, lambda: False)
        self.assertEqual([m["text"] for m in s["memories"]], ["Damien gave the key back.", "They argue."])
        self.assertEqual(facts(s), ["Lena: has her brass owl key back", "Lena: has a twin brother called Tom"])
        self.assertIsNone(next((m for m in s["memories"] if m.get("stale")), None))

    def test_her_own_note_survives_an_edit(self):
        s = story(5)
        s = memory.remember(s["id"], s, lambda: False)
        memory.edit(s, "edit", "memory", s["memories"][0]["id"], "Mine.")
        server.edit_turn(s, 0, "Something else.")
        self.assertIsNone(memory.next_chunk(s))
        with self.assertRaises(server.ApiError):
            server.edit_turn(s, 0, "  ")

    def test_go_on_and_author(self):
        s = story(3)
        server.add_action(s, "", "go")
        self.assertIn("(Go on.)", prompts.build_prompt(s))
        self.assertIn("does nothing new", prompts.build_prompt(s))
        self.assertNotIn("[Lena] \n", turns.scenes_text(s["turns"], "Lena"))
        server.add_action(s, "A storm hits the city.", "story")          # replaces the unanswered turn
        self.assertEqual(len(s["turns"]), 4)
        self.assertIn("The reader just wrote that piece", prompts.build_prompt(s))
        self.assertIn("[SCENE] A storm hits", turns.scenes_text(s["turns"], "Lena"))

    def test_longer_when_she_asks(self):
        s = story(3)
        self.assertGreater(prompts.room_for(s, hint="Longer, please"), 1)
        self.assertEqual(prompts.room_for(s, hint="He belongs here"), 1)


class Branches(Base):
    def test_branch(self):
        s = story(9)
        for text, timing, n in (("It snows", "in", 2), ("Mia calls", "in", 40)):
            events.apply(s, {"op": "add", "text": text, "timing": timing, "n": n})
        for e in s["events"]:
            e["base"] = 1
        s["events"][0].update(status="done", at=7)
        s["events"].append(dict(s["events"][1], id="late", base=5))
        pic = server.pic_file(s["id"], s["me"])
        os.makedirs(os.path.dirname(pic), exist_ok=True)
        with open(pic, "wb") as f:
            f.write(b"\xff\xd8\xffx")
        s = memory.remember(s["id"], s, lambda: False) if store.save_story(s) is None else s
        new = server.branch_story(s["id"], {"i": 2, "title": "Other way"})
        self.assertEqual((len(new["turns"]), new["title"], new["branch_of"]["title"]), (3, "Other way", "T"))
        self.assertEqual([(e["text"], e["status"]) for e in new["events"]], [("It snows", "planned"), ("Mia calls", "planned")])
        self.assertIsNone(events.due(dict(new, turns=new["turns"][:2])))  # not at once: it waits for its time again
        self.assertTrue(os.path.exists(server.pic_file(new["id"], s["me"])))
        self.assertEqual(len(store.load_story(s["id"])["turns"]), 9)      # the original is untouched
        with self.assertRaises(server.ApiError):
            server.branch_story(s["id"], {"i": 1})


class Tone(Base):
    def test_only_romance_has_one(self):
        for theme, tone, told, warm in (("romance", "soft", True, True), ("romance", "dark", True, False),
                                        ("horror", "dark", False, False), ("fiction", "soft", False, False)):
            p = prompts.build_prompt(story(3, theme=theme, tone=tone))
            self.assertEqual(("\nTONE: " in p, "warmth and wit" in p), (told, warm), theme)


class Playing(Base):
    """She plays one of the characters, and can switch to another."""

    def switch(self, s, name):
        cast = [dict(c, me=c["name"] == name) for c in s["cast"]]
        server.update_story(s, {"cast": cast})
        store.save_story(s)
        return store.load_story(s["id"])

    def test_switch(self):
        s = self.switch(story(5), "Damien Cross")
        self.assertEqual((store.my_name(s), [c["name"] for c in people.cast_of(s)]), ("Damien Cross", ["Lena"]))
        self.assertEqual({t["as"]["name"] for t in s["turns"]}, {"Lena"})
        s["turns"].append({"role": "user", "text": "I look at Lena."})
        p = prompts.build_prompt(s)
        self.assertIn("PROTAGONIST: Damien Cross - Dry.", p)
        self.assertEqual(p.count("(From now on I play Damien Cross"), 1)
        self.assertIn('In the earlier scenes "you" was Lena', p)
        back = self.switch(s, "Lena")                                     # an unanswered turn is hers as Lena now
        self.assertNotIn("From now on", prompts.build_prompt(back))

    def test_notes_never_mix_two_players(self):
        s = self.switch(story(5), "Damien Cross")
        for i in range(3):
            s["turns"] += [{"role": "user", "text": f"I wait {i}."}, {"role": "narrator", "narration": "Lena waves."}]
        store.save_story(s)
        while memory.next_chunk(s):
            a, b = memory.next_chunk(s)
            self.assertEqual(len({turns.played_by(s, t) for t in s["turns"][a:b]}), 1)
            s = memory.remember(s["id"], s, lambda: False)
        asked = [q for q in FAKE.prompts if "Write the notes" in q]
        self.assertIn("PROTAGONIST: Lena", asked[-2])
        self.assertIn("PROTAGONIST: Damien Cross", asked[-1])

    def test_branch_from_before_the_switch(self):
        s = self.switch(story(5), "Damien Cross")
        new = server.branch_story(s["id"], {"i": 2})
        self.assertEqual(store.my_name(new), "Lena")

    def test_the_old_one_needs_a_name(self):
        s = story(3)
        s["cast"][0]["name"] = ""
        with self.assertRaises(server.ApiError):
            self.switch(s, "Damien Cross")

    def test_rewrite_after_a_switch_stays_hers(self):
        s = self.switch(story(5), "Damien Cross")
        job = server.Job(s, "")
        self.assertEqual(store.my_name(job.story), "Lena")


class Stories(Base):
    def test_cast_edit(self):
        s = story(5)
        c = s["cast"][1]
        out, me = people.clean_cast([{"id": c["id"], "name": "Damien Cross", "persona": "Drier."}, {"name": "Mia"}], s["cast"], True)
        self.assertEqual((out[0]["id"], out[0]["persona"]), (c["id"], "Drier."))
        self.assertNotIn("introduce", out[0])
        self.assertTrue(out[1]["introduce"])
        self.assertIsNone(me)

    def test_story_from_an_older_version_opens(self):
        s = story(3)
        for k in store.empty_story():
            if k not in ("turns", "cast"):
                s.pop(k)
        s.update(plan="x", chapters=[{"n": 1}], memory="HOME: x", me_pic={"v": 1})
        s["cast"] = [dict(s["cast"][1], goal="rule", notes=["has a scar"])]
        s["setup"].update(name="Lena", about="28")
        store.save_story(s)
        s = store.load_story(s["id"])
        self.assertEqual((store.player(s)["name"], store.player(s)["persona"], store.player(s)["pic"]), ("Lena", "28", {"v": 1}))
        self.assertEqual([c["name"] for c in people.cast_of(s)], ["Damien Cross"])
        self.assertIn("PROTAGONIST: Lena - 28", prompts.build_prompt(s))

    def test_names(self):
        cast = [{"name": "Dr. Adrian Hale"}, {"name": 'Jax "Reaper" Calloway'}]
        self.assertIs(people.find_character(cast, "Adrian"), cast[0])
        self.assertIs(people.find_character(cast, "Jax"), cast[1])
        self.assertTrue(people.named_in("Dr. Adrian Hale", "Adrian nods"))
        self.assertFalse(people.named_in("Dr. Adrian Hale", "The Dr. nods"))


class WebBase(Base):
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


class Web(WebBase):
    def test_a_whole_story(self):
        self.assertEqual(self.call("stories", {"premise": " "})[0], 400)
        s = self.call("stories", {"premise": "A bakery.", "length": "long", "cast": [{"name": "Damien"}, {"name": "Lena", "me": True}]})[1]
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
        self.assertEqual(self.call(f"{sid}/update", {"look": "ocean"})[1]["setup"]["look"], "ocean")
        self.assertEqual((self.call("stories")[1][0]["look"], self.call("stories")[1][0]["theme"]), ("ocean", "romance"))
        self.assertEqual(self.call(f"{sid}/update", {"look": None})[1]["setup"]["look"], "")
        self.assertEqual(len(self.call(f"{sid}/undo", {})[1]["turns"]), 1)
        self.assertEqual(self.call("stories")[1][0]["id"], s["id"])
        self.assertEqual(self.call(f"{sid}/nonsense", {})[0], 404)
        self.assertEqual(self.call(f"{sid}/stream")[0], 404)
        self.assertEqual(self.call(f"{sid}/pic/me")[0], 404)
        self.assertEqual(self.call(sid, method="DELETE")[0], 200)
        self.assertEqual(self.call(sid)[0], 404)

    def test_changing_a_story(self):
        sid = f"stories/{story(3)['id']}"
        done = self.call(f"{sid}/retry", {"hint": "funnier"})[1][-1]
        self.assertEqual((done["rewritten"], done["turns"], len(done["turn"]["versions"])), (True, 3, 2))
        self.assertIn("thing 2", self.call(f"{sid}/version", {"v": 0})[1]["turns"][-1]["narration"])
        self.assertEqual(self.call(f"{sid}/version", {"v": 9})[0], 404)
        self.assertEqual(self.call(f"{sid}/edit", {"i": 1, "text": "I wave."})[1]["turns"][1]["text"], "I wave.")
        self.assertEqual(self.call(f"{sid}/edit", {"i": 1, "text": ""})[0], 400)
        self.assertEqual(self.call(f"{sid}/turn", {"kind": "go"})[1][-1]["turns"], 5)
        copy = self.call(f"{sid}/branch", {"i": 2, "title": ""})[1]
        self.assertEqual((copy["title"], len(copy["turns"])), ("T (what if)", 3))
        self.assertEqual(next(s for s in self.call("stories")[1] if s["id"] == copy["id"])["branch_of"], "T")

    def test_my_characters(self):
        s, pic = story(3), "data:image/jpeg;base64,/9j/AAAA"
        self.assertEqual(self.call(f"stories/{s['id']}/pic", {"who": s["cast"][0]["id"], "data": pic})[0], 200)
        lib = self.call("library", {"name": "Damien", "persona": "Dry.", "theme": "romance", "sid": s["id"], "cid": s["cast"][0]["id"]})[1]
        self.assertTrue(lib["mine"][0]["pic"])                                            # with the story's picture
        lib = self.call("library", {"id": lib["id"], "name": "Damien Cross", "persona": "Very dry.", "theme": "mystery"})[1]
        self.assertEqual([(c["name"], c["theme"], c["pic"]) for c in lib["mine"]], [("Damien Cross", "mystery", True)])
        self.assertFalse(self.call(f"library/{lib['id']}/pic", {"data": None})[1]["mine"][0]["pic"])
        self.assertEqual(self.call("library/unknown1/pic", {"data": pic})[0], 404)
        self.assertEqual(self.call(f"library/{lib['id']}", method="DELETE")[1]["mine"], [])

    def test_characters_added_meanwhile_stay(self):
        s = story(5)
        s["cast"].append({"id": "a" * 12, "name": "Irina", "persona": "", "auto": True, "born": 3})
        s["facts"] = [{"id": "1", "at": 1, "text": "Damien Cross: is tall"}, {"id": "2", "at": 1, "text": "Irina: paints"}]
        store.save_story(s)
        out = self.call(f"stories/{s['id']}/update", {"cast": [{"name": "Mia"}], "shown": [s["cast"][1]["id"]]})[1]
        self.assertEqual([c["name"] for c in out["cast"]], ["Lena", "Mia", "Irina"])      # Damien removed, Irina unseen: kept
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
                self.assertNotIn(b"banned_phrases", r.read())


class TestLoadingWhenNeeded(unittest.TestCase):
    """The model loads when a story is opened and leaves the GPU when it has been idle."""

    class Closable:
        def close(self):
            pass

    def setUp(self):
        from mos import llm
        self.llm = llm
        self.saved = (llm.BACKEND.use, llm.models, dict(server.CFG), dict(MODEL))
        self.loaded = []

        def use(key):
            self.loaded.append(key)
            BACKEND.ctx, BACKEND.model, BACKEND.key = self.Closable(), self.Closable(), key
            MODEL.update(state="ready", key=key, name=key)
        llm.BACKEND.use = use
        llm.models = lambda: {"a": {}, "b": {}}
        BACKEND.ctx = BACKEND.model = BACKEND.key = None

    def tearDown(self):
        BACKEND.ctx = BACKEND.model = BACKEND.key = None
        self.llm.BACKEND.use, self.llm.models, cfg, model = self.saved
        server.CFG.clear(), server.CFG.update(cfg), MODEL.clear(), MODEL.update(model)

    def wait_loaded(self):
        for _ in range(100):
            if BACKEND.ctx is not None:
                return
            time.sleep(0.01)

    def test_opening_a_story_loads_its_model(self):
        s = story(2, model="b")
        with server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler) as srv:
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            base = f"http://127.0.0.1:{srv.server_address[1]}/api/stories/{s['id']}"
            urllib.request.urlopen(base).read()  # a check for new pictures: no
            time.sleep(0.1)
            self.assertEqual(self.loaded, [])
            urllib.request.urlopen(base + "?open=1").read()  # she opened it
            self.wait_loaded()
            self.assertEqual(self.loaded, ["b"])
            urllib.request.urlopen(base + "?open=1").read()  # already loaded: nothing more
            time.sleep(0.1)
            self.assertEqual(self.loaded, ["b"])
            srv.shutdown()

    def test_idle_model_leaves_the_gpu(self):
        llm = self.llm
        llm.BACKEND.use("a")
        server.CFG["idle_unload_minutes"] = 30
        llm.LAST_USED[0] = time.time() - 29 * 60
        self.assertFalse(llm.unload_if_idle())                 # not long enough
        llm.LAST_USED[0] = time.time() - 31 * 60
        with llm.GEN_LOCK:
            self.assertFalse(llm.unload_if_idle())             # busy writing: not now
        self.assertTrue(llm.unload_if_idle())
        self.assertIsNone(BACKEND.ctx)
        self.assertEqual(MODEL["state"], "asleep")
        llm.BACKEND.use("a")
        server.CFG["idle_unload_minutes"] = 0                  # 0: stays loaded
        self.assertFalse(llm.unload_if_idle())


if __name__ == "__main__":
    unittest.main()
