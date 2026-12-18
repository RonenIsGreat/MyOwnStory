"""The cat café: python -m unittest discover tests"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_story  # noqa: E402  (sets up a temporary data folder)
from test_energy import DAY  # noqa: E402
from test_story import server  # noqa: E402

from mos import cafe, energy  # noqa: E402


class Cafe(test_story.WebBase):
    def setUp(self):
        server.CFG.update(energy=True, energy_free_daily=15, energy_costs={})
        self.clock = DAY
        energy._now = cafe._now = lambda: self.clock
        energy.test_op({"op": "reset"})
        cafe.reset()

    def tearDown(self):
        server.CFG["energy"] = False

    def energy(self):
        return self.call("energy")[1]["total"]

    def test_first_visit(self):
        c = self.call("cafe")[1]
        self.assertEqual((len(c["starters"]), c["cats"], c["gift"], c["name"]), (3, [], False, ""))
        self.assertEqual(self.call("cafe")[1]["starters"], c["starters"])             # the same three on every device
        self.assertEqual(self.call("cafe/name", {"name": "  "})[0], 400)
        self.assertEqual(self.call("cafe/name", {"name": "Whisker Café"})[1]["name"], "Whisker Café")
        self.assertEqual(self.call("cafe/adopt", {"id": c["starters"][0]["id"], "name": "Mochi"})[0], 402)  # 15 ⚡ isn't enough
        self.assertEqual(self.call("cafe/gift", {})[1]["gift"], 50)
        self.assertEqual(self.call("cafe/gift", {})[0], 400)                          # only once
        self.assertEqual(self.energy(), 65)
        c = self.call("cafe/adopt", {"id": c["starters"][1]["id"], "name": "Mochi"})[1]
        self.assertEqual(([x["name"] for x in c["cats"]], c["starters"], c["cats"][0]["full"]), (["Mochi"], [], 1))
        self.assertEqual(self.energy(), 15)
        self.assertEqual(len(self.call("cafe")[1]["starters"]), 0)                     # the others wandered off

    def test_shop_and_arranging(self):
        energy.test_op({"op": "set", "n": 300})
        c = self.call("cafe/buy", {"item": "cushion"})[1]
        self.assertEqual((c["slot"], c["placed"], c["cozy"]), ("F1", {"F1": "cushion"}, 2))
        self.assertEqual(self.call("cafe/buy", {"item": "wp_stars"})[1]["wallpaper"], "wp_stars")
        self.assertEqual(self.call("cafe/buy", {"item": "wp_stars"})[0], 400)            # already hers
        self.assertEqual(self.call("cafe/buy", {"item": "wp_cream"})[0], 400)            # not for sale
        self.assertEqual(self.call("cafe/place", {"item": "wp_cream"})[1]["wallpaper"], "wp_cream")  # switching is free
        self.assertEqual(self.call("cafe/place", {"slot": "F3", "item": "cushion"})[0], 400)  # it's already out
        self.call("cafe/place", {"slot": "F1", "item": None})
        self.assertEqual(self.call("cafe/place", {"slot": "F3", "item": "cushion"})[1]["placed"], {"F3": "cushion"})
        self.assertEqual(self.call("cafe/place", {"slot": "W1", "item": "cushion"})[0], 400)  # not on the wall
        self.assertEqual(self.energy(), 300 - 20 - 60)

    def test_feeding(self):
        energy.test_op({"op": "set", "n": 100})
        cid = self.call("cafe")[1]["starters"][0]["id"]
        self.call("cafe/adopt", {"id": cid, "name": "Mochi"})
        self.assertEqual(self.call("cafe/feed", {})[0], 400)                          # still full
        self.clock += 36 * 3600
        self.assertAlmostEqual(self.call("cafe")[1]["cats"][0]["full"], 0.4)
        before = self.energy()                                                         # (a new day's free energy too)
        self.assertEqual(self.call("cafe/feed", {})[1]["cats"][0]["full"], 1)
        self.assertEqual(self.energy(), before - 2)
        self.clock += 30 * 86400
        self.assertEqual(self.call("cafe")[1]["cats"][0]["full"], 0)                    # hungry, never worse

    def test_cats(self):
        cats = [cafe.new_cat() for _ in range(300)]
        self.assertTrue(all(c["coat"] in cafe.CATALOG["coats"] and c["pattern"] in cafe.CATALOG["patterns"] for c in cats))
        self.assertFalse([c for c in cats if c["pattern"] == "tuxedo" and c["coat"] in ("white", "cream")])
        self.assertTrue(all(c["eyes"] == "blue" for c in cats if c["pattern"] == "point"))

    def test_everything_in_the_shop_is_drawn(self):
        art = open(os.path.join(server.STATIC_DIR, "cafe-art.js"), encoding="utf-8").read()
        for item in cafe.CATALOG["items"]:
            drawn = f'"{item["id"]}"' if item["kind"] in ("wallpaper", "floorstyle") else f'\n    {item["id"]}: {{'
            self.assertTrue(drawn in art, f"{item['id']} isn't drawn in cafe-art.js")
        page = open(os.path.join(server.STATIC_DIR, "index.html"), encoding="utf-8").read()
        for name in ("cats.js", "cafe-art.js", "cafe.js", "cafe.css"):
            self.assertIn(f'"/{name}"', page, name)
            self.assertTrue(os.path.isfile(os.path.join(server.STATIC_DIR, name)), name)


if __name__ == "__main__":
    unittest.main()
