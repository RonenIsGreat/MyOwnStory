"""Energy: python -m unittest discover tests   (no KoboldCpp needed)"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_story  # noqa: E402
from test_story import FAKE, server, story  # noqa: E402  (sets up a temporary data folder and a scripted model)

from mos import energy  # noqa: E402

DAY = 1766055600  # Fri 19 Dec 2025, around noon in New Zealand


class Energy(unittest.TestCase):
    def setUp(self):
        FAKE.__init__()
        server.CFG.update(energy=True, energy_free_daily=15, energy_steps_per_point=150, energy_bonus_after_steps=7500,
                          energy_daily_step_cap=30000, energy_costs={})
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
        self.assertEqual(self.total(), 13)                                      # a medium scene
        self.assertEqual(len(self.call(f"{sid}/choices", {})[1]["choices"]), 4)
        self.assertEqual(self.total(), 12)                                      # 💡
        self.call(f"{sid}/update", {"free_text": False})
        self.call(f"{sid}/retry", {})
        self.assertEqual(self.total(), 10)                                      # rewrite + the options after it
        self.assertEqual(self.call(f"{sid}/choices", {})[0], 502)              # no new ideas: given back
        self.assertEqual(self.total(), 10)

    def test_out_of_energy(self):
        s = story(3)
        self.call("energy/test", {"op": "set", "n": 0})
        status, out = self.call(f"stories/{s['id']}/turn", {"action": "I bake."})
        self.assertEqual((status, out["energy"]["total"]), (402, 0))
        self.assertEqual(len(self.call(f"stories/{s['id']}")[1]["turns"]), 3)  # what she wrote wasn't kept

    def test_a_failed_scene_gives_the_energy_back(self):
        s = story(3)
        FAKE.scene = ""
        self.assertEqual(self.call(f"stories/{s['id']}/turn", {"action": "I bake."})[1][-1]["type"], "error")
        self.assertEqual(self.total(), 15)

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


if __name__ == "__main__":
    unittest.main()
