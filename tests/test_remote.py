"""The narrator on another computer: the app's side (mos/remote.py) against narrator.py running as its own program."""
import os
import socket
import subprocess
import sys
import threading
import time
import unittest
import urllib.error
import urllib.request

import test_story  # noqa: E402
from test_story import server, story  # noqa: E402  (sets up a temporary data folder)

from mos import energy, llm, prompts, memory, questions, people, store  # noqa: E402
from mos.remote import NarratorAway, RemoteBackend  # noqa: E402

KEY = "a-key-only-for-tests"
USERS = (server, llm, prompts, memory, questions, people)  # everything that has imported BACKEND


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Remote(test_story.WebBase):
    def setUp(self):
        super().setUp()
        self.saved = dict(server.CFG), dict(llm.MODEL), {m: m.BACKEND for m in USERS if hasattr(m, "BACKEND")}
        self.port, self.pc = free_port(), None
        server.CFG.update(narrator_url=f"http://127.0.0.1:{self.port}", narrator_key=KEY, password="", model="a", min_p=0.05,
                          models={"a": {"name": "A", "file": "not here"}, "b": {"name": "B", "file": "nor here", "min_p": 0.2}, "gone": {"name": "Gone"}})
        self.far = RemoteBackend()
        for m in self.saved[2]:
            m.BACKEND = self.far

    def tearDown(self):
        self.stop_pc()
        cfg, model, backends = self.saved
        for m, b in backends.items():
            m.BACKEND = b
        llm.OFF[0] = llm.AWAY[0] = None
        server.CFG.clear(), server.CFG.update(cfg), llm.MODEL.clear(), llm.MODEL.update(model)

    def start_pc(self, *more, key=KEY):
        env = dict(os.environ, PYTHONIOENCODING="utf-8")
        self.pc = subprocess.Popen([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "scripted_narrator.py"),
                                    str(self.port), key, *more], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env, encoding="utf-8")
        self.said = []
        for line in self.pc.stdout:
            self.said.append(line)
            if "listening" in line:
                break
        threading.Thread(target=lambda out=self.pc.stdout: self.said.extend(out), daemon=True).start()

    def stop_pc(self):
        if self.pc:
            self.pc.kill()
            self.pc.wait()
            self.pc.stdout.close()
            self.pc = None

    def wait_for(self, what):
        for _ in range(150):
            if what():
                return True
            time.sleep(0.02)
        return False

    # ------------------------------------------------ writing
    def test_a_scene(self):
        self.start_pc()
        self.far.check()
        self.assertEqual(list(llm.models()), ["a", "b"])  # the files there count, not those here
        self.assertEqual(self.far.context_size, 9000)
        s = story(3, model="b")
        code, evs = self.call(f"stories/{s['id']}/turn", {"action": "I wait."})
        self.assertEqual((code, evs[-1]["type"]), (200, "done"))
        self.assertIn("Fine", store.load_story(s["id"])["turns"][-1]["narration"])
        self.assertEqual((self.far.key, llm.MODEL["state"]), ("b", "ready"))
        st = self.call("status")[1]
        self.assertEqual((st["loaded"], st["off"], st["draw"]), ("b", None, False))

    def test_text_settings_and_quiet_moments(self):
        self.start_pc()
        self.far.check()
        self.far.use("b")
        self.assertEqual("".join(self.far.stream("x", 9, 1.0)), 'Damien nods – "Fine," he says.')
        self.assertEqual(self.far.note("THINK", 9), 'Damien nods – "Fine," he says.')  # pings while it thinks
        server.CFG["banned_phrases"] = ["a hint of"]
        self.assertEqual("".join(self.far.stream("SETTINGS", 9, 0.5, stop=["\n"], grammar="g", plain=True)),
                         "0.2 ['a hint of'] 0.5 9 ['\\n'] g True")  # the app's settings, model b's own first
        with self.assertRaisesRegex(RuntimeError, "fell over"):
            list(self.far.stream("FAIL", 9, 1.0))
        self.assertIsNone(llm.narrator_off())  # an error isn't the PC being gone

    def test_counting(self):
        self.start_pc()
        self.assertEqual(self.far.count("one two three"), 13 // 3 + 1)  # no model loaded: an estimate, not kept
        self.far.check()
        self.far.use("a")
        self.far.prime(["one two three", "four"])
        asked, ask = [], self.far._ask
        self.far._ask = lambda *a, **k: asked.append(a) or ask(*a, **k)
        self.assertEqual((self.far.count("one two three"), self.far.count("four")), (3, 1))
        self.assertEqual(asked, [])  # known already

    def test_stopping_stops_the_pc(self):
        self.start_pc()
        self.far.check()
        self.far.use("a")
        seen = []
        list(seen.append(t) for t in self.far.stream("LONG", 9, 1.0, lambda: len(seen) > 3))
        self.assertTrue(self.wait_for(lambda: "STOPPED\n" in self.said))
        for t in self.far.stream("LONG", 9, 1.0):  # she had enough text: the app stops reading
            break
        self.assertTrue(self.wait_for(lambda: self.said.count("STOPPED\n") == 2))
        self.assertNotIn("FINISHED\n", self.said)
        self.assertEqual("".join(self.far.stream("x", 9, 1.0))[:6], "Damien")

    # ------------------------------------------------ the PC is off, or goes off
    def test_the_pc_is_off(self):
        self.far.check()
        s = story(3)
        code, out = self.call(f"stories/{s['id']}/turn", {"action": "I wait."})
        self.assertEqual((code, out["off"]["away"]), (503, True))
        self.assertEqual(len(store.load_story(s["id"])["turns"]), 3)  # nothing was kept
        self.assertEqual(self.call(f"stories/{s['id']}?open=1")[0], 200)  # she can read
        self.assertIn("isn't connected", out["error"])
        st = self.call("status")[1]
        self.assertEqual((st["off"]["away"], st["remote"], st["state"]), (True, True, "away"))
        self.start_pc()  # and now it's on: her next try finds it at once
        self.assertEqual(self.call(f"stories/{s['id']}/turn", {"action": "I wait."})[1][-1]["type"], "done")
        self.assertIsNone(self.call("status")[1]["off"])

    def test_the_narrator_is_closed(self):
        self.start_pc()
        self.far.check()
        self.assertIsNone(self.call("status")[1]["off"])  # connected, only asleep
        self.assertEqual(self.call("status")[1]["state"], "asleep")
        self.stop_pc()
        self.far.check()
        if self.far.missed:  # some computers don't refuse, they just don't answer
            self.far.check()
        self.assertIn("isn't running", self.call("status")[1]["off"]["text"])

    def test_the_pc_dies_while_writing(self):
        self.start_pc()
        self.far.check()
        server.CFG["energy"] = True
        s = story(3)
        before = energy.view()["total"]
        code, evs = self.call(f"stories/{s['id']}/turn", {"action": "DIE"})
        self.assertEqual((code, evs[-1]["type"]), (200, "error"))
        self.assertIn("computer stopped answering", evs[-1]["text"])
        self.assertEqual(energy.view()["total"], before)  # it cost nothing
        self.assertTrue(llm.narrator_off()["away"])
        self.assertFalse(llm.GEN_LOCK.locked())

    def test_wrong_key_and_wrong_version(self):
        self.start_pc(key="another-key-for-tests")
        self.far.check()
        self.assertIn("key", llm.narrator_off()["text"])
        with self.assertRaises(NarratorAway):
            self.far.use("a")
        for path, body in (("status", None), ("stream", b"{}")):
            with self.assertRaises(urllib.error.HTTPError) as e:
                urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{self.port}/{path}", body))
            self.assertEqual(e.exception.code, 401)
        self.stop_pc()
        self.start_pc("99")
        self.far.check()
        self.assertIn("different versions", llm.narrator_off()["text"])

    def test_no_key_no_narrator(self):
        with self.assertRaises(AssertionError):
            self.start_pc(key="")
            self.assertIn("listening", "".join(self.said))
        self.assertEqual(self.pc.wait(5), 1)

    # ------------------------------------------------ the admin's switch
    def test_switching_off_and_on(self):
        self.start_pc()
        self.far.check()
        self.far.use("a")
        llm.turn_off("Playing a game")
        self.assertEqual(llm.narrator_off()["text"], "Playing a game")
        again = RemoteBackend()  # the app restarts (an update, say): the PC still rests
        llm.OFF[0] = None
        again.check()
        self.assertEqual(llm.narrator_off()["text"], "Playing a game")
        self.assertTrue(self.wait_for(lambda: again.check() or again.key is None))  # the GPU is free
        s = story(3)
        self.assertEqual(self.call(f"stories/{s['id']}/turn", {"action": "I wait."})[0], 503)
        llm.turn_on()
        self.assertIsNone(llm.narrator_off())
        self.assertEqual(self.call(f"stories/{s['id']}/turn", {"action": "I wait."})[1][-1]["type"], "done")

    def test_the_pc_freed_its_gpu_meanwhile(self):
        self.start_pc()
        self.far.check()
        self.far.key = "a"  # what the app still believes
        self.assertEqual("".join(self.far.stream("x", 9, 1.0))[:6], "Damien")


if __name__ == "__main__":
    unittest.main()
