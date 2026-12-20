"""Energy: python -m unittest discover tests   (no model needed)"""
import json
import os
import sys
import time
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_story  # noqa: E402
from test_story import FAKE, server, story  # noqa: E402  (sets up a temporary data folder and a scripted model)

from mos import energy, llm  # noqa: E402
from mos.llm import MODEL  # noqa: E402

DAY = 1766055600  # Fri 19 Dec 2025, around noon in New Zealand


class Energy(unittest.TestCase):
    def setUp(self):
        FAKE.__init__()
        server.CFG.update(energy=True, energy_free_daily=15, energy_steps_per_point=150, energy_bonus_after_steps=7500,
                          energy_daily_step_cap=30000, energy_costs={}, energy_test_panel=True)
        self.clock = DAY
        energy._now = lambda: self.clock
        energy.test_op({"op": "reset"})

    def tearDown(self):
        server.CFG["energy"] = False

    def wallet(self):
        v = energy.view()
        return v["free"], v["earned"]

    def test_steps_beyond_her_usual_count_double(self):
        self.assertEqual([energy.walk_points(s) for s in (0, 149, 150, 7500, 7575, 11240, 99999)], [0, 0, 1, 50, 51, 99, 350])

    def test_steps_are_paid_only_once(self):
        today = energy.day_key()
        self.assertEqual(energy.add_steps(today, 3000)["n"], 20)
        self.assertEqual(energy.add_steps(today, 3000)["n"], 0)                 # the same steps again: nothing
        self.assertEqual(energy.add_steps(today, 3100)["n"], 0)                 # 100 more: not a whole ⚡ yet
        self.assertEqual(energy.add_steps(today, 3150)["n"], 1)                 # ...now it is
        self.assertEqual(energy.add_steps(today, 2000)["n"], 0)                 # fewer steps never take any back
        self.assertEqual(energy.add_steps(energy.yesterday(), 1500)["n"], 10)   # yesterday counts too
        with self.assertRaises(ValueError):
            energy.add_steps(energy.day_key(DAY - 3 * 86400), 5000)             # older days don't
        self.assertEqual(self.wallet(), (15, 31))

    def test_free_energy_first_and_refilled_at_midnight(self):
        energy.add_steps(energy.day_key(), 1500)                                # 10 earned
        r = energy.spend(20, "Scene")
        self.assertEqual(self.wallet(), (0, 5))
        with self.assertRaises(energy.NoEnergy):
            energy.spend(6, "Scene")
        energy.refund(r)
        self.assertEqual(self.wallet(), (15, 10))
        energy.spend(3, "Scene")
        self.clock += 86400                                                     # the next day
        self.assertEqual(self.wallet(), (15, 10))

    def test_test_panel(self):
        energy.test_op({"op": "set", "n": 40})
        self.assertEqual(self.wallet(), (15, 25))
        energy.test_op({"op": "add", "n": -30})
        self.assertEqual(self.wallet(), (10, 0))
        self.assertEqual(energy.test_op({"op": "walk", "steps": 7500})["n"], 50)
        energy.test_op({"op": "forget_steps"})
        self.assertEqual(energy.test_op({"op": "walk", "steps": 7500})["n"], 50)  # the same day can be tested again

    def test_her_walks(self):
        energy.add_steps(energy.yesterday(), 8000)
        energy.add_steps(energy.day_key(), 3000)
        energy.spend(4, "Scene")
        h = energy.history()
        today, yday = h["days"]
        self.assertEqual((today["steps"], today["walk"], today["story"]), (3000, 20, 4))
        self.assertEqual((yday["walk"], yday["usual"], yday["double"]), (56, 50, 6))
        self.assertEqual((h["week"]["steps"], h["week"]["walk"], h["best"]["steps"], h["total_walk"]), (11000, 76, 8000, 76))
        self.assertEqual(h["streak"], 1)                                        # yesterday; today isn't over yet
        energy.add_steps(energy.day_key(), 7600)
        self.assertEqual(energy.history()["streak"], 2)

    def test_story_spends_run_together(self):
        for what in ("Scene", "Scene", "Rewrite", "Scene"):
            energy.spend(1, what)
            self.clock += 60
        failed = energy.spend(1, "Scene")
        energy.refund(failed)                                                   # a scene that didn't work leaves no trace
        energy.spend(3, "🛋 Sofa", "cafe")
        energy.spend(1, "Scene")
        energy.refund(energy.spend(5, "🧸 Toy", "cafe"))
        log = energy.view()["log"]
        self.assertEqual([(e["what"], e["n"]) for e in log],
                         [("Given back: 🧸 Toy", 5), ("🧸 Toy", -5), ("📖 Scene", -1), ("🛋 Sofa", -3),
                          ("📖 Scene ×3, Rewrite", -4)])
        self.assertEqual((log[-1]["t0"], log[-1]["t"]), (DAY, DAY + 240))
        self.assertEqual(log[0]["of"], "cafe")
        self.clock += 86400
        energy.spend(1, "Scene")                                                # a new day: a new line
        self.assertEqual(energy.full_log()["log"][0]["what"], "📖 Scene")
        self.assertEqual(len(energy.full_log()["log"]), 6)

    def test_old_logs_are_run_together(self):
        w = energy._load()
        w["log"] = [{"t": DAY + i, "n": -1, "what": "Scene", "kind": "story"} for i in range(40)]
        energy._save(w)
        self.assertEqual([(e["what"], e["n"]) for e in energy.view()["log"]], [("📖 Scene ×40", -40)])

    def test_steps_as_the_shortcut_sends_them(self):
        self.assertEqual([energy.step_count(v) for v in (6420, 6420.7, "6,420", "6420.0", "12.345", "", None)],
                         [6420, 6420, 6420, 6420, 12345, None, None])

    def test_off(self):
        server.CFG["energy"] = False
        self.assertIsNone(energy.spend(5, "Scene"))
        self.assertEqual(energy.view(), {"on": False})


class EnergyWeb(test_story.WebBase):
    def setUp(self):
        Energy.setUp(self)

    def tearDown(self):
        server.CFG["energy"] = False

    def total(self):
        return self.call("energy")[1]["total"]

    def test_what_things_cost(self):
        s = story(3)
        sid = f"stories/{s['id']}"
        self.call(f"{sid}/update", {"length": "medium"})
        self.assertEqual(self.call(f"{sid}/turn", {"action": "I bake."})[1][-1]["type"], "done")
        self.assertEqual(self.total(), 14)                                      # a scene, any length: 1
        self.assertEqual(len(self.call(f"{sid}/choices", {})[1]["choices"]), 4)
        self.assertEqual(self.total(), 14)                                      # 💡 is free
        self.call(f"{sid}/update", {"free_text": False})
        self.call(f"{sid}/retry", {})
        self.assertEqual(self.total(), 13)                                      # a rewrite; the options after it are free
        self.assertEqual(self.call(f"{sid}/choices", {})[0], 502)              # no new ideas
        self.assertEqual(self.total(), 13)

    def test_out_of_energy(self):
        s = story(3)
        self.call("energy/test", {"op": "set", "n": 0})
        status, out = self.call(f"stories/{s['id']}/turn", {"action": "I bake."})
        self.assertEqual((status, out["energy"]["total"]), (402, 0))
        self.assertEqual(len(self.call(f"stories/{s['id']}")[1]["turns"]), 3)  # what she wrote wasn't kept

    def login(self, pw):
        req = urllib.request.Request(f"http://127.0.0.1:{self.srv.server_port}/api/login",
                                     data=json.dumps({"password": pw}).encode())
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.headers["Set-Cookie"].split(";")[0]

    def call_as(self, cookie, path, body=None):
        req = urllib.request.Request(f"http://127.0.0.1:{self.srv.server_port}/api/{path}", headers={"Cookie": cookie},
                                     data=None if body is None else json.dumps(body).encode())
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                raw = r.read().decode()
                if r.headers["Content-Type"].startswith("text/event-stream"):
                    return r.status, [json.loads(x[6:]) for x in raw.split("\n\n") if x.startswith("data: ")]
                return r.status, json.loads(raw)
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def test_admin_plays_for_free(self):
        server.CFG.update(password="her-pw", admin_password="admin-pw", energy_test_panel=False)
        call = self.call_as
        try:
            admin, her = self.login("admin-pw"), self.login("her-pw")
            self.assertNotEqual(admin, her)
            self.assertTrue(call(admin, "status")[1]["admin"])
            self.assertFalse(call(her, "status")[1]["admin"])
            v = call(admin, "energy")[1]
            self.assertTrue(v["free"] and v["admin"])                              # free, and sees the test panel anywhere
            self.assertFalse(call(her, "energy")[1]["admin"])
            call(admin, "energy/test", {"op": "set", "n": 0})
            s = story(3)
            self.assertEqual(call(admin, f"stories/{s['id']}/turn", {"action": "I bake."})[1][-1]["type"], "done")
            self.assertEqual(energy.view()["total"], 0)                            # nothing was taken
            self.assertEqual(call(her, f"stories/{s['id']}/turn", {"action": "I bake."})[0], 402)  # she still pays
            self.assertEqual(call("mos_auth=nope", "stories")[0], 401)
        finally:
            server.CFG.update(password="", admin_password="")

    def test_admin_switches_the_narrator_off(self):
        server.CFG.update(password="her-pw", admin_password="admin-pw")
        loads = []
        load_model, llm.load_model = llm.load_model, lambda: (loads.append(1), MODEL.update(state="ready"))
        call = self.call_as
        try:
            admin, her = self.login("admin-pw"), self.login("her-pw")
            self.assertEqual(call(her, "narrator", {"text": "Playing a game"})[0], 403)  # only the admin
            out = call(admin, "narrator", {"text": "Playing a game"})[1]
            self.assertEqual((out["off"]["text"], out["state"]), ("Playing a game", "off"))
            self.assertEqual(call(her, "status")[1]["off"]["text"], "Playing a game")  # she sees why
            s = story(3)
            status, err = call(her, f"stories/{s['id']}/turn", {"action": "I bake."})
            self.assertEqual((status, err["off"]["text"]), (503, "Playing a game"))
            self.assertEqual(len(call(her, f"stories/{s['id']}")[1]["turns"]), 3)  # what she wrote isn't kept
            self.assertEqual(call(her, f"stories/{s['id']}")[0], 200)            # reading still works
            self.assertEqual(call(her, "cafe")[0], 200)                         # and the café
            self.assertIsNone(call(admin, "narrator", {"on": True})[1]["off"])
            time.sleep(0.2)
            self.assertEqual(loads, [1])                                        # the model is loaded again
            self.assertEqual(call(her, f"stories/{s['id']}/turn", {"action": "I bake."})[1][-1]["type"], "done")
        finally:
            llm.load_model = load_model
            llm.OFF[0] = None
            MODEL["state"] = "ready"
            server.CFG.update(password="", admin_password="")

    def test_a_failed_scene_gives_the_energy_back(self):
        s = story(3)
        FAKE.scene = ""
        self.assertEqual(self.call(f"stories/{s['id']}/turn", {"action": "I bake."})[1][-1]["type"], "error")
        self.assertEqual(self.total(), 15)

    def sync(self, code, body):
        req = urllib.request.Request(f"http://127.0.0.1:{self.srv.server_port}/api/energy/sync/{code}",
                                     data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, r.read().decode()
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode()

    def test_charging_from_the_iphone(self):
        code = self.call("energy/charge", {})[1]["code"]
        status, text = self.sync(code, {"today": 3000, "yesterday": "1,500"})
        self.assertEqual(status, 200)
        self.assertTrue(text.startswith("+30 ⚡ from 4,500 new steps. You have 45 ⚡."), text)
        self.assertIn("4,500 more steps until they count double", text)
        self.assertEqual(self.sync(code, {"today": 9000})[0], 403)                # each code works once
        code = self.call("energy/charge", {})[1]["code"]
        self.assertEqual(self.sync(code, {"yesterday": 100})[0], 400)            # today is needed
        code = self.call("energy/charge", {})[1]["code"]
        self.clock += 301                                                       # ...and only for 5 minutes
        self.assertEqual(self.sync(code, {"today": 9000})[0], 403)
        self.assertEqual(self.sync("made-up", {"today": 9000})[0], 403)
        self.assertEqual(self.total(), 45)
        code = self.call("energy/charge", {})[1]["code"]                       # the way her Shortcut does it: the number
        with urllib.request.urlopen(f"http://127.0.0.1:{self.srv.server_port}/api/energy/sync/{code}?steps=4,500.0") as r:
            self.assertTrue(r.read().decode().startswith("+10 ⚡ from 1,500 new steps."))  # at the end of the address
        code = self.call("energy/charge", {})[1]["code"]
        with self.assertRaises(urllib.error.HTTPError):
            urllib.request.urlopen(f"http://127.0.0.1:{self.srv.server_port}/api/energy/sync/{code}?steps=")

    def test_ready_made_shortcut(self):
        self.assertEqual(self.call("energy")[1]["shortcut_link"], "")
        server.CFG["shortcut_link"] = "https://www.icloud.com/shortcuts/abc123"
        try:
            self.assertEqual(self.call("energy")[1]["shortcut_link"], "https://www.icloud.com/shortcuts/abc123")
            server.CFG["shortcut_link"] = "https://example.com/x"
            self.assertEqual(self.call("energy")[1]["shortcut_link"], "")
        finally:
            server.CFG.pop("shortcut_link")

    def test_test_panel_only_on_the_pc(self):
        self.assertTrue(self.call("energy")[1]["admin"])
        self.assertEqual(self.call("energy/test", {"op": "walk", "steps": 1500})[1]["walked"]["n"], 10)
        at_pc = server.Handler.at_pc
        server.Handler.at_pc = lambda self: False
        try:
            self.assertFalse(self.call("energy")[1]["admin"])
            self.assertEqual(self.call("energy/test", {"op": "set", "n": 999})[0], 403)
        finally:
            server.Handler.at_pc = at_pc
        server.CFG["energy_test_panel"] = False                                       # the flag in the config hides it
        self.assertFalse(self.call("energy")[1]["admin"])
        self.assertEqual(self.call("energy/test", {"op": "set", "n": 999})[0], 403)


if __name__ == "__main__":
    unittest.main()
