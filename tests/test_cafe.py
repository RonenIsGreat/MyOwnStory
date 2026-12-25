"""The cat café: python -m unittest discover tests"""
import json
import math
import os
import random
import sys
import time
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
        energy._save(energy._empty())
        if os.path.exists(cafe.PATH):
            os.remove(cafe.PATH)
        cafe.MISCHIEF["from_level"] = 99  # no surprises, except in the mischief tests

    def tearDown(self):
        server.CFG["energy"] = False
        cafe.MISCHIEF["from_level"] = 2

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
        self.assertEqual(self.call("cafe/buy", {"item": "wp_stripes"})[1]["wallpaper"], "wp_stripes")
        self.assertEqual(self.call("cafe/buy", {"item": "wp_stripes"})[0], 400)          # already hers
        self.assertEqual(self.call("cafe/buy", {"item": "wp_cream"})[0], 400)            # not for sale
        self.assertEqual(self.call("cafe/place", {"item": "wp_cream"})[1]["wallpaper"], "wp_cream")  # switching is free
        self.assertEqual(self.call("cafe/place", {"slot": "F3", "item": "cushion"})[0], 400)  # it's already out
        self.call("cafe/place", {"slot": "F1", "item": None})
        self.assertEqual(self.call("cafe/place", {"slot": "F3", "item": "cushion"})[1]["placed"], {"F3": "cushion"})
        self.assertEqual(self.call("cafe/place", {"slot": "W1", "item": "cushion"})[0], 400)  # not on the wall
        self.assertEqual(self.call("cafe/place", {"slot": "F6", "item": "cushion"})[0], 400)  # the nook isn't built yet
        self.assertEqual(self.energy(), 300 - 20 - 40)

    def traits(self, **by_name):
        """Give her cats these traits (personality, build), by name."""
        c = cafe._load()
        for cat in c["cats"]:
            cat.update(by_name.get(cat["name"], {}))
        cafe._save(c)

    def test_feeding(self):
        energy.test_op({"op": "set", "n": 100})
        cid = self.call("cafe")[1]["starters"][0]["id"]
        self.call("cafe/adopt", {"id": cid, "name": "Mochi"})
        self.traits(Mochi={"personality": "cuddly", "build": "regular", "hours": 24, "curve": 1})
        self.assertEqual(self.call("cafe/feed", {})[0], 400)                          # still full
        self.clock += 9 * 3600
        self.assertAlmostEqual(self.call("cafe")[1]["cats"][0]["full"], 0.625)         # a day from full to hungry
        self.assertEqual(self.call("cafe/feed", {})[0], 400)                          # not peckish yet
        self.clock += 3 * 3600                                                          # half full: peckish
        before = self.energy()
        out = self.call("cafe/feed", {})[1]
        self.assertEqual((out["cats"][0]["full"], out["ate"], out["bowl"]["left"], out["bowl"]["food"]), (1, [cid], 0, "kibble"))
        self.assertEqual(self.energy(), before - 1)
        self.clock += 30 * 86400
        self.assertEqual(self.call("cafe")[1]["cats"][0]["full"], 0)                    # hungry, never worse

    def test_appetite_and_leftovers(self):
        energy.test_op({"op": "set", "n": 500})
        self.call("cafe/adopt", {"id": self.call("cafe")[1]["starters"][0]["id"], "name": "Bao"})
        c = cafe._load()                                                                # a second cat, the same age
        c["cats"].append(dict(c["cats"][0], id="pip0000000", name="Pip"))
        cafe._save(c)
        self.traits(Bao={"personality": "greedy", "build": "chubby", "hours": 16, "curve": 1},
                    Pip={"personality": "lazy", "build": "regular", "hours": 30, "curve": 1})
        bao, pip = (cafe._load()["cats"][i] for i in (0, 1))
        self.assertEqual((cafe.appetite(bao), cafe.appetite(pip)), ((16, 2, 1), (30, 1, 1)))
        self.clock += 9 * 3600                                                          # Bao comes to dinner, Pip isn't hungry yet
        self.traits(Pip={"fed": self.clock - 3600})                                     # (Pip had a treat an hour ago)
        out = self.call("cafe/feed", {"food": "kibble"})[1]
        self.assertEqual((out["ate"], out["bowl"]["left"], out["bowl"]["of"]), ([bao["id"]], 1, 3))  # Pip's share waits
        self.assertEqual(self.call("cafe/feed", {"food": "kibble"})[0], 400)           # still food in the bowl
        self.clock += 9 * 3600                                                          # Bao got peckish first (8 h later)
        c = self.call("cafe")[1]
        self.assertEqual((c["bowl"]["left"], c["cats"][0]["full"]), (0, round(1 - 1 / 16, 3)))              # ate Pip's share
        self.assertIsNotNone(c["bowl"]["empty_at"])
        self.assertAlmostEqual(c["cats"][1]["full"], 1 - 10 / 30, 2)                    # Pip didn't get its share
        self.clock += 60 * 3600
        self.assertEqual(self.call("cafe")[1]["cats"][1]["full"], 0)                    # empty bowl: hungry, nothing worse

    def test_hunger_curves(self):
        fast = {"id": "a", "fed": 0, "hours": 30, "curve": 0.5}                         # peckish soon, then levels off
        slow = {"id": "b", "fed": 0, "hours": 30, "curve": 2}                           # full for ages, then drops
        at = lambda h: h * 3600                                                         # noqa: E731
        self.assertLess(cafe.hunger(fast, at(6)), 0.6)
        self.assertGreater(cafe.hunger(slow, at(6)), 0.95)
        self.assertEqual((cafe.hunger(fast, at(30)), cafe.hunger(slow, at(30))), (0, 0))  # both hungry at the end
        self.assertAlmostEqual(cafe.hunger(slow, cafe._since(slow, 0.5)), 0.5)
        old = [cafe.appetite({"id": f"cat{i}"}) for i in range(200)]                    # cats from before: from their id
        self.assertEqual(old, [cafe.appetite({"id": f"cat{i}"}) for i in range(200)])
        self.assertTrue(all(24 <= h <= 36 and 0.5 <= k <= 2 for h, _, k in old))
        self.assertTrue(any(k < 0.8 for *_, k in old) and any(k > 1.25 for *_, k in old))

    def test_treat_one_cat(self):
        energy.test_op({"op": "set", "n": 100})
        cid = self.call("cafe")[1]["starters"][0]["id"]
        self.call("cafe/adopt", {"id": cid, "name": "Mochi"})
        self.traits(Mochi={"food": "tuna"})
        self.clock += 20 * 3600
        before = self.energy()
        out = self.call("cafe/treat", {"id": cid})[1]                                  # its favourite
        self.assertEqual((out["food"], out["cats"][0]["full"], out["cats"][0]["love"]), ("tuna", 1, 3 + 3))
        self.assertEqual(self.energy(), before - 6)                                     # one cat's price
        self.assertEqual(self.call("cafe/treat", {"id": cid})[0], 400)                 # one a day
        self.clock += 86400
        self.assertEqual(self.call("cafe/treat", {"id": cid})[0], 200)                 # another tomorrow
        self.assertEqual(self.call("cafe/treat", {"id": cid, "food": "kibble"})[0], 400)  # kibble isn't a treat
        self.assertEqual(self.call("cafe/treat", {"id": "nobody"})[0], 400)

    def set_level(self, n):
        with cafe.LOCK:
            c = cafe._load()
            c["level"] = n
            cafe._save(c)

    def first_cat(self, energy_left=1000):
        energy.test_op({"op": "set", "n": energy_left + 50})
        cid = self.call("cafe")[1]["starters"][0]["id"]
        return self.call("cafe/adopt", {"id": cid, "name": "Mochi"})[1]["cats"][0]["id"]

    def test_visitors(self):
        self.assertEqual(self.call("cafe")[1]["visitors"], [])                        # not before her first cat
        self.first_cat()
        c = self.call("cafe")[1]
        plain = [x for x in c["visitors"] if not x.get("hat")]
        self.assertEqual(len(plain), 1)                                               # a plain café: one a day
        self.assertLessEqual(len(c["visitors"]), 2)                                    # (and in December maybe a guest in a hat)
        self.assertEqual(self.call("cafe")[1]["visitors"], c["visitors"])             # the same on every device
        v = plain[0]
        self.assertEqual(v["price"], {"common": 30, "uncommon": 60, "rare": 120, "very_rare": 250}[v["rarity"]])
        self.call("cafe/buy", {"item": "cushion"})                                    # buying doesn't swap today's cats
        self.assertEqual(self.call("cafe")[1]["visitors"], c["visitors"])
        before = self.energy()
        c = self.call("cafe/adopt", {"id": v["id"], "name": "Pepper"})[1]
        self.assertEqual([x["name"] for x in c["cats"]], ["Mochi", "Pepper"])
        self.assertNotIn(v["id"], [x["id"] for x in c["visitors"]])
        self.assertEqual(self.energy(), before - v["price"])
        self.assertEqual(self.call("cafe/adopt", {"id": v["id"], "name": "Again"})[0], 400)  # already adopted
        energy.test_op({"op": "walk", "steps": 10500, "day": "today"})                 # a long walk: one more comes
        walkers = [x for x in self.call("cafe")[1]["visitors"] if x.get("walk")]
        self.assertEqual(len(walkers), 1)
        energy.test_op({"op": "set", "n": 2000})
        self.set_level(3)
        for item in ("cushion", "basket", "rug", "lamp", "lights", "armchair", "wp_stripes", "fl_carpet"):
            self.call("cafe/buy", {"item": item})
        self.clock += 86400                                                            # tomorrow: new faces
        c = self.call("cafe")[1]
        self.assertGreaterEqual(c["cozy"], 15)
        self.assertGreaterEqual(len(c["visitors"]), 2)                                 # a cosier café: more visitors
        self.assertNotIn(v["id"], [x["id"] for x in c["visitors"]])
        for x in c["visitors"]:
            if len(self.call("cafe")[1]["cats"]) < 6:
                self.assertEqual(self.call("cafe/adopt", {"id": x["id"], "name": "Cat"})[0], 200)
        self.set_level(1)
        more = [x for x in self.call("cafe")[1]["visitors"]]
        if more:
            self.assertEqual(self.call("cafe/adopt", {"id": more[0]["id"], "name": "Cat"})[0], 400)  # the café is full

    def test_december_hats(self):
        self.first_cat()
        hats = []
        for _ in range(12):                                                            # (DAY is in December)
            hats += [x.get("hat") for x in self.call("cafe")[1]["visitors"]]
            self.clock += 86400
        self.assertIn("santa", hats)
        self.assertEqual(cafe.rarity(dict(cafe.new_cat(), eyes="odd", ears="folded", hat="santa")), "very_rare")

    def test_care_and_affection(self):
        cid = self.first_cat(energy_left=100)
        warm = [self.call("cafe/pet", {"id": cid})[1]["warmed"] for _ in range(3)]
        self.assertEqual(warm, [True, False, False])                                   # three taps in a row: one warms
        self.clock += 29 * 60
        self.assertFalse(self.call("cafe/pet", {"id": cid})[1]["warmed"])              # not yet half an hour
        ups = []
        for _ in range(4):
            self.clock += 30 * 60
            out = self.call("cafe/pet", {"id": cid})[1]
            ups.append(out["levels"])
        self.assertEqual(self.call("cafe")[1]["cats"][0]["love"], 3)                  # up to 3 a day
        self.assertEqual(ups, [[]] * 4)
        self.clock += 40 * 3600
        cat = self.call("cafe")[1]["cats"][0]
        self.assertLess(cat["fun"], 0.4)
        before = self.energy()
        out = self.call("cafe/play", {"id": cid})[1]
        self.assertEqual(self.energy(), before - 2)
        self.assertEqual((out["cats"][0]["fun"], out["cats"][0]["love"]), (1, 6))
        self.assertEqual(self.call("cafe/feed", {"food": "kibble"})[1]["food"], "kibble")
        self.assertEqual(self.call("cafe/feed", {"food": "kibble"})[0], 400)          # full: no more kibble
        fav = out["cats"][0]["food"]
        self.assertEqual(self.call("cafe/feed", {"food": fav})[0], 400)               # nor a second bowl of something nicer
        before = self.energy()
        out = self.call("cafe/treat", {"id": cid})[1]                                  # but a treat from her hand
        food = cafe.MENU[fav]
        self.assertEqual(self.energy(), before - food["per_cat"])
        self.assertEqual(out["cats"][0]["love"], 6 + food["love"] + 3)                 # its favourite: extra
        self.assertEqual([u["level"] for u in out["levels"]], [2])                     # ♥2 at 10
        self.assertEqual(self.call("cafe/feed", {"food": "caviar"})[0], 400)

    def test_album(self):
        c = self.call("cafe")[1]
        pages = {p["key"] for p in cafe.album_pages()}
        starters = {k for s in c["starters"] for k in cafe.album_keys(s)}
        self.assertTrue(starters <= set(c["seen"]) and starters <= pages)
        self.first_cat()
        c = self.call("cafe")[1]
        self.assertTrue(set(cafe.album_keys(c["cats"][0])) <= set(c["had"]))
        self.assertTrue(all(k in pages for v in c["visitors"] for k in cafe.album_keys(v)))
        self.assertEqual(len(pages), 61 + len(cafe.CATALOG["breeds"]))
        for _ in range(300):
            self.assertTrue(set(cafe.album_keys(cafe.new_cat())) <= pages)

    def test_cats(self):
        cats = [cafe.new_cat() for _ in range(300)]
        self.assertTrue(all(c["coat"] in cafe.CATALOG["coats"] and c["pattern"] in cafe.CATALOG["patterns"] for c in cats))
        self.assertFalse([c for c in cats if c["pattern"] == "tuxedo" and c["coat"] in ("white", "cream")])
        self.assertTrue(all(c["eyes"] == "blue" for c in cats if c["pattern"] == "point"))

    def test_everything_in_the_shop_is_drawn(self):
        art = open(os.path.join(server.STATIC_DIR, "cafe-art.js"), encoding="utf-8").read()
        for item in cafe.CATALOG["items"]:
            if item["kind"] == "bowl":
                continue  # the golden bowl is CafeArt.bowl(full, gold)
            drawn = f'"{item["id"]}"' if item["kind"] in ("wallpaper", "floorstyle") else f'\n    {item["id"]}: {{'
            self.assertTrue(drawn in art, f"{item['id']} isn't drawn in cafe-art.js")
        page = open(os.path.join(server.STATIC_DIR, "index.html"), encoding="utf-8").read()
        for name in ("cats.js", "cafe-art.js", "cafe.js", "cafe.css"):
            self.assertIn(f'"/{name}"', page, name)
            self.assertTrue(os.path.isfile(os.path.join(server.STATIC_DIR, name)), name)

    # ---------------------------------------------------------------- growing the café
    def test_stars(self):
        v = energy.add_steps(energy.day_key(), 9000)
        self.assertEqual((v["star"], energy.view()["stars"]), (False, 0))
        v = energy.add_steps(energy.day_key(), 10200)
        self.assertEqual((v["star"], energy.view()["stars"], energy.view()["star_today"]), (True, 1, True))
        self.assertFalse(energy.add_steps(energy.day_key(), 16000)["star"])           # one a day
        self.assertTrue(energy.add_steps(energy.yesterday(), 11000)["star"])           # yesterday's counts too
        self.assertEqual(energy.view()["stars"], 2)
        with self.assertRaises(energy.NoEnergy):
            energy.spend(0, "Something", "cafe", stars=3)
        r = energy.spend(5, "Something", "cafe", stars=2)
        self.assertEqual(energy.view()["stars"], 0)
        energy.refund(r)
        self.assertEqual(energy.view()["stars"], 2)
        self.assertIn("🌟", energy.sync({"today": "16500", "yesterday": "12000"}) + "🌟")
        h = energy.history()
        self.assertEqual((h["stars_ever"], [d["star"] for d in h["days"]]), (2, [True, True]))

    def test_levels(self):
        cid = self.first_cat(energy_left=3000)
        c = self.call("cafe")[1]
        self.assertEqual((c["level"], c["capacity"], c["wings"], c["next"]["n"]), (1, 4, [], 2))
        self.assertIn("tree", c["locks"])                                              # a level-2 thing
        self.assertEqual(self.call("cafe/buy", {"item": "tree"})[0], 400)
        self.assertEqual(self.call("cafe/level", {})[0], 400)                          # 2 cats, 5 things first
        for item in ("box", "cushion", "post", "plant", "rug"):
            self.call("cafe/buy", {"item": item})
        v = self.call("cafe")[1]["visitors"][0]
        self.call("cafe/adopt", {"id": v["id"], "name": "Pepper"})
        c = self.call("cafe")[1]
        self.assertTrue(all(x["done"] for x in c["next"]["checklist"]))
        before = self.energy()
        c = self.call("cafe/level", {})[1]
        self.assertEqual((c["level"], c["capacity"], self.energy()), (2, 5, before - 30))
        self.assertNotIn("tree", c["locks"])
        self.assertIn("shelves", c["locks"])                                           # needs level 3 and the tree
        self.call("cafe/buy", {"item": "tree"})
        for item in ("basket", "lamp", "perch", "fl_carpet", "feather", "painting", "clock"):
            self.call("cafe/buy", {"item": item})
        self.call("cafe/place", {"slot": "F1", "item": "basket"})                      # the basket instead of the box
        self.clock += 86400
        v = self.call("cafe")[1]["visitors"][0]
        self.call("cafe/adopt", {"id": v["id"], "name": "Fig"})
        c = self.call("cafe")[1]
        self.assertGreaterEqual(c["cozy"], 20, c["placed"])
        self.assertEqual(self.call("cafe/level", {})[1]["level"], 3)
        # level 4 needs the reading nook, built in the shop, with two things in it
        self.set_level(3)
        for item in ("armchair", "fishtank", "cushion", "lights", "shelves", "wp_stars", "lamp"):
            self.assertEqual(self.call("cafe/buy", {"item": item})[0], 200)
        with cafe.LOCK:
            data = cafe._load()
            data["cats"][0]["love"] = 40
            cafe._save(data)
        energy.test_op({"op": "set", "n": 3000})
        c = self.call("cafe")[1]
        self.assertEqual([x["done"] for x in c["next"]["checklist"] if x.get("wing")], [False])
        self.assertEqual(self.call("cafe/level", {})[0], 400)
        self.assertEqual(self.call("cafe/place", {"slot": "F7", "item": "cushion"})[0], 400)  # the nook isn't built
        self.assertEqual(self.call("cafe/build", {"wing": "garden"})[0], 400)          # opens at level 4
        self.assertEqual(self.call("cafe/build", {"wing": "counter"})[0], 400)         # and this at level 5
        before = self.energy()
        c = self.call("cafe/build", {"wing": "nook"})[1]
        self.assertEqual((c["wings"], self.energy()), (["nook"], before - 120))
        self.assertEqual(self.call("cafe/build", {"wing": "nook"})[0], 400)            # built already
        for item, slot in (("box", "F7"), ("plant", "F8")):                           # two things go in
            got = self.call("cafe/buy", {"item": item})[1]["slot"]
            if got != slot:
                self.call("cafe/place", {"slot": got, "item": None})
                self.assertEqual(self.call("cafe/place", {"slot": slot, "item": item})[0], 200)
        c = self.call("cafe")[1]
        self.assertTrue(all(x["done"] for x in c["next"]["checklist"]), c["next"]["checklist"])
        energy.test_op({"op": "stars", "n": 5})
        c = self.call("cafe/level", {})[1]
        self.assertEqual((c["level"], c["wings"]), (4, ["nook"]))
        self.assertEqual(self.call("cafe/place", {"slot": "F9", "item": "cushion"})[0], 400)  # not the garden yet
        self.assertNotIn("garden", c["wing_locks"])                                    # but it can be built now
        self.assertEqual(cid, c["cats"][0]["id"])

    def test_room_looks(self):
        self.grown(2)
        energy.test_op({"op": "stars", "n": 4})
        self.assertEqual(self.call("cafe/theme", {"area": "main", "theme": "blossom"})[0], 400)   # opens at level 3
        self.assertEqual(self.call("cafe/theme", {"area": "loft", "theme": "fairy"})[0], 400)     # no loft yet
        before = energy.view()["total"]
        c = self.call("cafe/theme", {"area": "main", "theme": "winter"})[1]
        self.assertEqual((c["themes"], energy.view()["stars"], energy.view()["total"]),
                         ({"owned": ["winter"], "on": {"main": "winter"}, "over": []}, 1, before))             # 3 🌟, no ⚡
        self.assertEqual(self.call("cafe/theme", {"area": "main", "theme": "seaside"})[0], 402)   # 1 🌟 isn't enough
        self.assertEqual(self.call("cafe/theme", {"area": "main", "theme": "classic"})[1]["themes"]["on"], {})
        c = self.call("cafe/theme", {"area": "main", "theme": "winter"})[1]                       # hers: free to switch back
        self.assertEqual((c["themes"]["on"], energy.view()["stars"]), ({"main": "winter"}, 1))
        c = self.call("cafe/buy", {"item": "wp_dots"})[1]                                         # a new wallpaper goes on top of the makeover
        self.assertEqual((c["themes"], c["wallpaper"]), ({"owned": ["winter"], "on": {"main": "winter"}, "over": ["wallpaper"]}, "wp_dots"))
        self.assertEqual(self.call("cafe/place", {"item": "fl_wood"})[1]["themes"]["over"], ["wallpaper", "floor"])
        c = self.call("cafe/theme", {"area": "main", "theme": "winter"})[1]                       # its own walls and floor again
        self.assertEqual((c["themes"]["over"], c["wallpaper"]), ([], "wp_dots"))
        self.call("cafe/place", {"item": "wp_dots"})
        self.assertEqual(self.call("cafe/theme", {"area": "main", "theme": "classic"})[1]["themes"]["over"], [])
        self.assertEqual(self.call("cafe/place", {"item": "wp_dots"})[1]["themes"]["over"], [])   # no makeover: nothing to go over

    def test_room_effects(self):
        v = self.grown(10)
        self.assertEqual((v["catnip"], v["wish"]), (False, False))                     # nothing built yet
        self.assertEqual(self.call("cafe/catnip", {})[0], 400)
        with cafe.LOCK:
            c = cafe._load()
            hours = cafe.fun_hours(c)                                                  # the spa is open at level 10
            self.assertEqual(hours, cafe.CATALOG["fun_hours"] + 12)
            n = len(c["visitors"]["cats"])
        for w in ("greenhouse", "pigeons", "koi", "moon", "counter"):
            self.assertEqual(self.call("cafe/build", {"wing": w})[0], 200, w)
        with cafe.LOCK:
            self.assertEqual(cafe.fun_hours(cafe._load()), hours + 24)               # pigeons and koi to watch
        # catnip: +2 ♥ for every cat, once a day
        before = [cat["love"] for cat in self.call("cafe")[1]["cats"]]
        out = self.call("cafe/catnip", {})[1]
        self.assertEqual([cat["love"] for cat in out["cats"]], [x + 2 for x in before])
        self.assertFalse(out["catnip"])
        self.assertEqual(self.call("cafe/catnip", {})[0], 400)
        # the cake counter: one more visitor from the next day
        self.clock += 86400
        v = self.call("cafe")[1]
        self.assertTrue(v["catnip"])                                                   # it grew again
        with cafe.LOCK:
            c = cafe._load()
            self.assertGreaterEqual(len([x for x in c["visitors"]["cats"] if not x.get("walk")]), 1)
        # a wish on the shooting star: only at night, once a night, and a rare cat comes
        noon = self.clock + ((12 - time.localtime(self.clock).tm_hour) % 24) * 3600
        self.clock = noon
        self.assertFalse(self.call("cafe")[1]["wish"])
        self.assertEqual(self.call("cafe/wish", {})[0], 400)
        self.clock = noon + 10 * 3600                                                  # 10 in the evening
        self.assertTrue(self.call("cafe")[1]["wish"])
        out = self.call("cafe/wish", {})[1]
        self.assertTrue(any(x.get("wish") for x in out["visitors"]))
        self.clock += 4 * 3600                                                         # 2 in the morning: the same night
        self.assertEqual(self.call("cafe/wish", {})[0], 400)
        self.clock += 20 * 3600                                                        # the next night (same calendar day)
        self.assertTrue(self.call("cafe")[1]["wish"])
        out = self.call("cafe/wish", {})[1]
        wishes = [x["id"] for x in out["visitors"] if x.get("wish")]
        self.assertEqual(len(wishes), len(set(wishes)))                                # a new cat, not the same one twice

    def test_counter_brings_a_visitor(self):
        self.grown(5)
        plain = lambda c: sum(1 for x in c["visitors"]["cats"] if not any(x.get(k) for k in ("hat", "breed", "walk", "legend", "lure", "regular")))
        with cafe.LOCK:
            c = cafe._load()
            c["visitors"]["day"] = ""; cafe._today(c); before = plain(c)
            c["wings"] = ["counter"]; c["visitors"]["day"] = ""; cafe._today(c)
            self.assertEqual(plain(c), before + 1)

    def test_bouquet(self):
        self.first_cat()
        self.assertEqual(self.call("cafe/bouquet", {})[0], 400)                        # level 2
        self.set_level(2)
        self.assertEqual(self.call("cafe/bouquet", {})[0], 402)                        # a 🌟
        energy.test_op({"op": "stars", "n": 2})
        c = self.call("cafe/bouquet", {})[1]
        lure = [v for v in c["visitors"] if v.get("lure")]
        self.assertEqual(len(lure), 1)
        self.assertIn(lure[0]["rarity"], ("rare", "very_rare"))
        self.assertFalse(c["bouquet"])
        self.assertEqual(self.call("cafe/bouquet", {})[0], 400)                        # once a day
        self.assertEqual(energy.view()["stars"], 1)
        c = self.call("cafe/adopt", {"id": lure[0]["id"], "name": "Rare"})[1]
        self.assertNotIn("lure", c["cats"][1])

    def test_outfits(self):
        cid = self.first_cat(energy_left=200)
        self.assertEqual(self.call("cafe/dress", {"id": cid, "outfit": "bow"})[0], 400)  # level 2
        self.set_level(2)
        before = self.energy()
        cat = self.call("cafe/dress", {"id": cid, "outfit": "bow"})[1]["cats"][0]
        self.assertEqual((cat["outfits"], cat["wear"], self.energy()), (["bow"], {"head": "bow"}, before - 20))
        cat = self.call("cafe/dress", {"id": cid, "outfit": "bow"})[1]["cats"][0]       # off again, free
        self.assertEqual((cat["wear"], self.energy()), ({}, before - 20))
        self.call("cafe/dress", {"id": cid, "outfit": "bow"})
        cat = self.call("cafe/dress", {"id": cid, "outfit": "collar"})[1]["cats"][0]
        self.assertEqual(cat["wear"], {"head": "bow", "neck": "collar"})
        self.assertEqual(self.call("cafe/dress", {"id": cid, "outfit": "crown"})[0], 400)  # level 6

    # ---------------------------------------------------------------- rooms and mischief
    def grown(self, level, cats=4):
        """A café at a level, with some cats, energy and stars to spend."""
        energy.test_op({"op": "set", "n": 5000}); energy.test_op({"op": "stars", "n": 40})
        self.call("cafe/name", {"name": "Test café"}); self.call("cafe/gift", {})
        with cafe.LOCK:
            c = cafe._load()
            c["level"] = level
            for _ in range(cats):
                cat = cafe.new_cat(); cat.update(name="Kit", adopted=time.time(), fed=cafe._now(), played=time.time(), pets=0, love=0)
                c["cats"].append(cat)
            cafe._save(c)
        return self.call("cafe")[1]

    def test_roundness(self):
        v = self.grown(1, cats=1)
        cid = v["cats"][0]["id"]
        self.assertEqual(self.call("cafe/treat", {"id": cid})[0], 200)
        self.assertEqual(self.call("cafe")[1]["cats"][0]["round"], 0)                   # before level 4: treats don't show yet
        with cafe.LOCK:
            c = cafe._load(); c["level"] = 4; cafe._save(c)
        rounds = []
        for _ in range(3):                                                             # a treat a day for three days
            self.clock += 86400
            self.assertEqual(self.call("cafe/treat", {"id": cid})[0], 200)
            rounds.append(self.call("cafe")[1]["cats"][0])
        self.assertEqual([c["plump"] for c in rounds], [0, 1, 2])                       # a little rounder, then more
        self.assertGreater(rounds[2]["round"], rounds[1]["round"])
        out = self.call("cafe/play", {"id": cid})[1]                                   # a game: +1 ♥ for a well-fed cat
        self.assertTrue(out["fit"])
        self.assertLess(out["cats"][0]["round"], rounds[2]["round"])
        r = out["cats"][0]["round"]
        self.clock += 3 * 86400                                                        # it wears off by itself
        self.assertAlmostEqual(self.call("cafe")[1]["cats"][0]["round"], r / 2, places=2)
        with cafe.LOCK:                                                                # twice as fast with the wheel
            c = cafe._load(); c["placed"]["F1"] = "wheel"; cafe._save(c)
        self.assertAlmostEqual(self.call("cafe")[1]["cats"][0]["round"], r / 4, places=2)
        self.assertFalse(self.call("cafe/play", {"id": cid})[1]["fit"])                # slim again: no extra love

    def test_one_special_dinner_a_day(self):
        self.grown(3, cats=2)
        self.clock += 30 * 3600                                                        # everyone peckish
        self.assertEqual(self.call("cafe/feed", {"food": "salmon"})[0], 200)
        self.clock += 20 * 3600
        with cafe.LOCK:
            c = cafe._load(); c["fancy_day"] = energy.day_key(); c["bowl"]["left"] = 0; cafe._save(c)
        v = self.call("cafe")[1]
        self.assertTrue(v["fancy_shut"])
        before = self.energy()
        self.assertEqual(self.call("cafe/feed", {"food": "salmon"})[0], 400)          # not twice in a day
        self.assertEqual(self.energy(), before)
        self.assertEqual(self.call("cafe/feed", {"food": "kibble"})[0], 200)          # kibble is always fine
        self.assertEqual(self.call("cafe/feed", {"food": ["x"]})[0], 400)              # nobody's food
        self.assertEqual(self.call("cafe/treat", {"id": v["cats"][0]["id"], "food": 5})[0] in (200, 400), True)

    def test_moving_the_wheel_keeps_what_wore_off(self):
        v = self.grown(2, cats=1)
        with cafe.LOCK:
            c = cafe._load(); c["owned"]["wheel"] = 1; c["placed"]["F1"] = "wheel"
            c["cats"][0].update(round=0.8, round_at=round(self.clock)); cafe._save(c)
        self.clock += 3 * 86400                                                        # two half-lives with the wheel
        self.assertAlmostEqual(self.call("cafe")[1]["cats"][0]["round"], 0.2, places=2)
        self.assertEqual(self.call("cafe/place", {"slot": "F1", "item": None})[0], 200)   # put away
        self.assertAlmostEqual(self.call("cafe")[1]["cats"][0]["round"], 0.2, places=2)  # the past stays as it was

    def test_an_unreadable_cafe_is_never_replaced(self):
        self.grown(2, cats=2)
        with open(cafe.PATH, "w", encoding="utf-8") as f:
            f.write("{not json")
        self.assertEqual(self.call("cafe")[0], 503)
        self.assertEqual(self.call("cafe/pet_all", {})[0], 400)
        with open(cafe.PATH, encoding="utf-8") as f:
            self.assertEqual(f.read(), "{not json")                                   # still hers, for fixing

    def test_gift_only_once_even_if_saving_fails(self):
        self.call("cafe")
        before, real = self.energy(), cafe._save
        cafe._save = lambda c: (_ for _ in ()).throw(OSError("disk full"))
        try:
            self.assertNotEqual(self.call("cafe/gift", {})[0], 200)
        finally:
            cafe._save = real
        self.assertEqual(self.energy(), before)                                        # nothing given yet
        self.assertEqual(self.call("cafe/gift", {})[0], 200)
        self.assertEqual(self.energy(), before + cafe.CATALOG["gift"])
        self.assertEqual(self.call("cafe/gift", {})[0], 400)

    def test_odd_input(self):
        self.grown(2, cats=1)
        for action, body in (("buy", {"item": ["box"]}), ("place", {"slot": {"a": 1}}), ("build", {"wing": ["nook"]}),
                             ("name", {"name": {"a": 1}})):
            self.assertEqual(self.call(f"cafe/{action}", body)[0], 400, action)
        self.assertEqual(self.call("cafe/theme", {"area": "loft", "theme": "winter"})[0], 400)  # winter is the café's

    def test_games_warm_a_cat_once_a_day(self):
        v = self.grown(3, cats=3)
        cid = v["cats"][0]["id"]
        love = lambda: {x["id"]: x["love"] for x in self.call("cafe")[1]["cats"]}
        start = love()
        out = self.call("cafe/play", {"id": cid})[1]
        self.assertTrue(out["warmed"])
        after = love()
        self.assertGreater(after[cid], start[cid])
        out = self.call("cafe/play", {"id": cid})[1]                                   # again: fun, but no more love today
        self.assertFalse(out["warmed"])
        self.assertEqual(love()[cid], after[cid])
        before = love()
        self.call("cafe/playtime", {})                                                 # playtime: the others' first game
        got = love()
        self.assertEqual(got[cid], before[cid])
        self.assertTrue(all(got[k] > before[k] for k in got if k != cid))
        self.clock += 86400                                                            # tomorrow: warms again
        self.assertTrue(self.call("cafe/play", {"id": cid})[1]["warmed"])

    def test_snacks(self):
        v = self.grown(1, cats=5)
        a, b = v["cats"][0]["id"], v["cats"][1]["id"]
        self.assertEqual(self.call("cafe/snack", {"id": a})[0], 400)                   # level 1: not yet
        with cafe.LOCK:
            c = cafe._load(); c["level"] = 2; cafe._save(c)
        before, love = self.energy(), self.call("cafe")[1]["cats"][0]["love"]
        out = self.call("cafe/snack", {"id": a})[1]
        self.assertEqual((self.energy(), out["cats"][0]["love"]), (before - 1, love + 1))
        self.assertEqual(out["cats"][0]["round"], 0)                                   # level 2: treats don't show yet
        before = self.energy()
        self.assertEqual(self.call("cafe/snack", {"id": a})[0], 400)                   # not again so soon
        self.assertEqual(self.energy(), before)                                        # and nothing charged
        out = self.call("cafe/snack", {"all": True})[1]                                # everyone else who's ready
        self.assertEqual(len(out["snacked"]), 4)
        self.assertNotIn(a, out["snacked"])
        self.assertEqual(self.energy(), before - 4)                                    # paying for at most 4
        self.assertEqual(self.call("cafe/snack", {"all": True})[0], 400)               # nobody ready
        self.clock += 2 * 3600
        self.assertEqual(len(self.call("cafe/snack", {"all": True})[1]["snacked"]), 5)
        self.clock += 2 * 3600
        self.assertEqual(self.call("cafe/snack", {"id": b})[0], 400)                   # b: two today already
        self.assertEqual(self.call("cafe/snack", {"id": a})[0], 400)                   # a too
        self.clock += 86400
        self.assertEqual(self.call("cafe/snack", {"id": a})[0], 200)                   # tomorrow

    def test_kittens_grow_up(self):
        v = self.grown(2, cats=1)
        with cafe.LOCK:
            c = cafe._load(); c["cats"][0]["build"] = "kitten"; cafe._save(c)
        cat = self.call("cafe")[1]["cats"][0]
        self.assertEqual((cat["build"], cat["kitten_since"]), ("kitten", round(self.clock)))  # the two weeks start now
        self.clock += 13 * 86400
        self.assertEqual(self.call("cafe")[1]["cats"][0]["build"], "kitten")
        self.clock += 86400
        cat = self.call("cafe")[1]["cats"][0]
        self.assertEqual((cat["build"], cat["grew"]), ("regular", round(self.clock)))

    def test_best_friends(self):
        self.grown(3, cats=0)
        with cafe.LOCK:
            c = cafe._load()
            for name, p in (("Lazy", "lazy"), ("Cuddly", "cuddly"), ("Shy", "shy")):
                cat = cafe.new_cat(); cat.update(name=name, personality=p, adopted=self.clock, fed=self.clock, played=self.clock, pets=0, love=0)
                c["cats"].append(cat)
            cafe._save(c)
        self.assertFalse(any(x.get("friend") for x in self.call("cafe")[1]["cats"]))  # not after a day
        self.clock += 5 * 86400
        cats = {x["name"]: x for x in self.call("cafe")[1]["cats"]}
        self.assertEqual(cats["Lazy"]["friend"], cats["Cuddly"]["id"])                 # they get on: friends
        self.assertEqual(cats["Cuddly"]["friend"], cats["Lazy"]["id"])
        self.assertFalse(cats["Shy"].get("friend"))                                     # one friend each
        before = {x["name"]: x["love"] for x in self.call("cafe")[1]["cats"]}
        out = self.call("cafe/playtime", {})[1]
        got = {x["name"]: x["love"] - before[x["name"]] for x in out["cats"]}
        self.assertEqual(got["Lazy"], got["Shy"] + 1)                                   # +1 ♥ playing together

    def test_regular_visitors(self):
        self.grown(3, cats=1)
        with cafe.LOCK:
            c = cafe._load(); cafe._today(c); seen = {x["id"] for x in c["visitors"]["cats"]}; cafe._save(c)
        came_back = None
        for _ in range(20):                                                            # sooner or later one comes back
            self.clock += 86400
            with cafe.LOCK:
                c = cafe._load(); cafe._today(c); cafe._save(c)
            came_back = next((x for x in c["visitors"]["cats"] if x.get("regular")), None)
            if came_back:
                break
        self.assertIsNotNone(came_back)
        self.assertGreaterEqual(came_back["visits"], 2)
        self.assertLessEqual(len(c["regulars"]), cafe.CATALOG["regulars"]["keep"])
        out = self.call("cafe/adopt", {"id": came_back["id"], "name": "Back"})        # adopted: not a regular any more
        self.assertEqual(out[0], 200)
        with cafe.LOCK:
            self.assertFalse(any(r["key"] == came_back["regular"] for r in cafe._load()["regulars"]))
            self.assertNotIn("visits", cafe._load()["cats"][-1])

    def test_quiet_wings_and_fountain(self):
        self.grown(10, cats=0)
        with cafe.LOCK:
            c = cafe._load()
            shy = cafe.new_cat(); shy.update(name="Shy", personality="shy", adopted=self.clock, fed=self.clock - 40 * 3600, played=self.clock, pets=0, love=0)
            c["cats"].append(shy); cafe._save(c)
            base = cafe.fun_hours(c, shy)
            c["wings"] = ["boxes"]
            self.assertEqual(cafe.fun_hours(c, shy), base + 24)                         # shy cats love the box corner
            self.assertEqual(cafe.fun_hours(c), base)                                   # nothing for the café as a whole
            c["wings"] = []; c["placed"]["F1"] = "fountain"; cafe._save(c)
        self.call("cafe/feed", {"food": "kibble"})
        with cafe.LOCK:
            b = cafe._load()["bowl"]
            self.assertEqual(b["of"], cafe.appetite(shy)[1] + math.ceil(cafe.appetite(shy)[1] * 0.25))  # a quarter more

    def test_new_rooms(self):
        v = self.grown(6)
        self.assertEqual(v["areas"], ["main"])
        with cafe.LOCK:
            self.assertFalse(any(s.startswith("loft-") for s in cafe.slots(cafe._load())))
            c = cafe._load(); c["level"] = 7; cafe._save(c)
        v = self.call("cafe")[1]
        self.assertEqual(v["areas"], ["main", "loft"])
        with cafe.LOCK:
            self.assertIn("loft-F1", cafe.slots(cafe._load()))
        status, out = self.call("cafe/buy", {"item": "beanbag", "area": "loft"})
        self.assertEqual(status, 200, out)
        self.assertTrue(out["slot"].startswith("loft-"), out["slot"])

    def test_wings(self):
        v = self.grown(7)
        self.assertEqual(v["wings"], [])                                               # a café of this version
        with cafe.LOCK:
            c = cafe._load()
            self.assertFalse(any(cafe.CATALOG["slots"][s].get("wing") for s in cafe.slots(c)))
        cushion = self.call("cafe/buy", {"item": "cushion"})[1]["slot"]
        self.call("cafe/place", {"slot": cushion, "item": None})                        # in storage
        out = self.call("cafe/build", {"wing": "boxes"})[1]
        where = [s for s, i in out["placed"].items() if i == "cushion"]
        self.assertTrue(len(where) == 1 and where[0].startswith("boxes-"), where)          # it moved into the new wing
        self.assertEqual(self.call("cafe/build", {"wing": "pigeons"})[0], 400)         # the terrace isn't open yet
        need = next(x for x in self.call("cafe")[1]["next"]["checklist"] if x.get("wing"))
        self.assertEqual((need["wing"], need["done"]), ("loft", False))                # one thing in it, three needed
        spots = [s for s in ("boxes-F1", "boxes-F2", "boxes-F3") if s not in where]
        for item, spot in zip(("box", "plant"), spots):
            got = self.call("cafe/buy", {"item": item})[1]["slot"]
            if got != spot:
                self.call("cafe/place", {"slot": got, "item": None})
                self.assertEqual(self.call("cafe/place", {"slot": spot, "item": item})[0], 200)
        need = next(x for x in self.call("cafe")[1]["next"]["checklist"] if x.get("wing"))
        self.assertTrue(need["done"])
        # a café saved before wings: the nook and the garden room came with levels 4 and 5
        with cafe.LOCK:
            c = cafe._load(); del c["wings"]; c["level"] = 5; cafe._save(c)
            raw = json.load(open(cafe.PATH, encoding="utf-8")); raw.pop("wings", None)
            json.dump(raw, open(cafe.PATH, "w", encoding="utf-8"))
        self.assertEqual(self.call("cafe")[1]["wings"], ["nook", "garden"])

    def test_climbing_wall(self):
        self.grown(3)
        self.call("cafe/buy", {"item": "post"}); self.call("cafe/buy", {"item": "tree"})
        status, out = self.call("cafe/buy", {"item": "shelves"})
        self.assertEqual(status, 200, out)
        self.assertEqual(cafe.CATALOG["slots"][out["slot"]]["kind"], "climb")
        with cafe.LOCK:  # an old café had its shelves on an ordinary wall place: they move to the climbing wall
            c = cafe._load(); del c["placed"][out["slot"]]; c["placed"]["W1"] = "shelves"; c["climb_moved"] = False; cafe._save(c)
        placed = self.call("cafe")[1]["placed"]
        self.assertNotEqual(placed.get("W1"), "shelves")
        self.assertIn("shelves", placed.values())

    def test_mischief_and_putting_it_right(self):
        v = self.grown(3)
        cafe.MISCHIEF["from_level"] = 2
        for it in ("armchair", "plant", "box"):
            self.call("cafe/buy", {"item": it})
        placed = {i: s for s, i in self.call("cafe")[1]["placed"].items()}
        with cafe.LOCK:
            c = cafe._load()
            rng = random.Random(7)
            for _ in range(60):
                cafe._mischief_one(c, cafe._now(), rng)
            cafe._save(c)
        v = self.call("cafe")[1]
        self.assertTrue(v["events"], "nothing happened in 60 tries")
        kinds = {d["kind"] for d in v["damage"].values()}
        self.assertTrue(kinds & {"scratch", "knock", "crooked", "shreds"}, kinds)
        for slot, d in list(v["damage"].items()):
            path = "cafe/replace" if d["kind"] == "shreds" else "cafe/repair"
            status, out = self.call(path, {"slot": slot})
            self.assertEqual(status, 200, (d, out))
        v = self.call("cafe")[1]
        self.assertEqual(v["damage"], {})
        self.assertEqual(v["mess"], [])

    def test_hairballs_wait_until_she_is_watching(self):
        self.grown(3)
        cafe.MISCHIEF["from_level"] = 2
        with cafe.LOCK:
            c = cafe._load(); c["mischief_at"] = cafe._now() + 90 * 86400; cafe._save(c)   # nothing else happens meanwhile
        v = self.call("cafe")[1]
        cid = v["cats"][0]["id"]
        self.assertFalse(v["hairball"])
        self.assertEqual(self.call("cafe/hairball", {"id": cid})[0], 400)                 # not yet
        gap = cafe._load()["hairball_at"] - cafe._now()
        self.assertTrue(2 * 86400 <= gap <= 5 * 86400, gap)
        self.clock += 20 * 86400                                                         # away for weeks: still just the one
        v = self.call("cafe")[1]
        self.assertEqual((v["hairball"], v["mess"]), (True, []))
        status, v = self.call("cafe/hairball", {"id": cid, "area": "main", "x": 99999, "y": "?"})
        self.assertEqual((status, v["hairball"], len(v["mess"])), (200, False, 1), v)
        self.assertEqual((v["mess"][0]["x"], v["mess"][0]["y"]), (730, 805))               # kept on the floor
        self.assertEqual(self.call("cafe/hairball", {"id": cid})[0], 400)                 # another device: it's happened already
        free = energy.view()["total"]
        self.assertEqual(self.call("cafe/clean", {"id": v["mess"][0]["id"]})[1]["mess"], [])
        self.assertEqual(self.energy(), free - 1)
        self.assertGreaterEqual(cafe._load()["hairball_at"] - cafe._now(), 2 * 86400)

    def test_a_box_keeps_them_entertained(self):
        self.grown(3)
        with cafe.LOCK:
            c = cafe._load(); base = cafe.fun_hours(c)
            for cat in c["cats"]:
                cat["played"] = 0
            cafe._save(c)
        v = self.call("cafe/buy", {"item": "box"})[1]
        self.assertTrue(all(cat["fun"] == 1 for cat in v["cats"]))                        # a new box: everyone's cheered up
        self.assertEqual(cafe.fun_hours(cafe._load()), base + 24)                         # and bored a day later
        self.call("cafe/buy", {"item": "box"})
        self.assertEqual(cafe.fun_hours(cafe._load()), base + 24)                         # a second one adds nothing
        with cafe.LOCK:
            c = cafe._load()
            del c["placed"][v["slot"]]
            c["damage"][v["slot"]] = {"kind": "shreds", "cat": "x", "name": "Kit", "t": 0}
            for cat in c["cats"]:
                cat["played"] = 0
            cafe._save(c)
        self.assertTrue(all(cat["fun"] == 1 for cat in self.call("cafe/replace", {"slot": v["slot"]})[1]["cats"]))

    def test_level_ups_cost_at_most_50(self):
        prices = [lv["price"] for n, lv in sorted(cafe.LEVELS.items()) if n > 1]
        self.assertEqual(prices, sorted(prices))
        self.assertLessEqual(max(prices), 50)

    def test_repairs_cost_energy_and_lower_cozy(self):
        self.grown(3)
        out = self.call("cafe/buy", {"item": "armchair"})[1]
        slot, cozy = out["slot"], out["cozy"]
        with cafe.LOCK:
            c = cafe._load(); c["damage"][slot] = {"kind": "scratch", "cat": c["cats"][0]["id"], "name": "Kit", "t": time.time()}; cafe._save(c)
        v = self.call("cafe")[1]
        self.assertLess(v["cozy"], cozy)
        cost = v["damage"][slot]["cost"]
        self.assertTrue(1 <= cost <= 3, cost)
        status, _ = self.call("cafe/place", {"slot": slot, "item": None})
        self.assertNotEqual(status, 200)                                                # mend it before moving it
        energy.test_op({"op": "set", "n": 100})
        self.assertEqual(self.call("cafe/repair", {"slot": slot})[0], 200)
        self.assertEqual(self.call("cafe")[1]["cozy"], cozy)

    def test_no_free_mending_and_wear_goes_with_the_box(self):
        self.grown(3)
        slot = self.call("cafe/buy", {"item": "armchair"})[1]["slot"]
        box = self.call("cafe/buy", {"item": "box"})[1]["slot"]
        with cafe.LOCK:
            c = cafe._load()
            c["damage"][slot] = {"kind": "scratch", "cat": c["cats"][0]["id"], "name": "Kit", "t": time.time()}
            c["wear"][box] = 3
            cafe._save(c)
        self.call("cafe/place", {"slot": slot, "item": "armchair"})                    # putting it back isn't mending it
        self.assertIn(slot, self.call("cafe")[1]["damage"])
        self.call("cafe/place", {"slot": box, "item": None})
        self.assertNotIn(box, self.call("cafe")[1]["wear"])                             # a new box there starts fresh

    def test_storage_stays_in_storage(self):
        self.grown(3)
        self.call("cafe/buy", {"item": "post"}); self.call("cafe/buy", {"item": "tree"})
        slot = self.call("cafe/buy", {"item": "shelves"})[1]["slot"]
        self.assertEqual(self.call("cafe/place", {"slot": slot, "item": None})[0], 200)
        self.assertNotIn("shelves", self.call("cafe")[1]["placed"].values())

    def test_a_new_room_gets_what_is_in_storage(self):
        self.grown(6)
        cushion = self.call("cafe/buy", {"item": "cushion"})[1]["slot"]
        self.call("cafe/place", {"slot": cushion, "item": None})                        # she keeps it in storage
        cafe.LEVELS[7]["needs"], saved = {}, cafe.LEVELS[7]["needs"]                    # skip the checklist
        try:
            status, out = self.call("cafe/level", {})
        finally:
            cafe.LEVELS[7]["needs"] = saved
        self.assertEqual(status, 200, out)
        where = [s for s, i in self.call("cafe")[1]["placed"].items() if i == "cushion"]
        self.assertTrue(where and all(s.startswith("loft-") for s in where), where)

    def test_money_back_when_it_fails(self):
        self.grown(3)
        before = energy.view()["total"]
        real = cafe._save
        def broken(_c):
            raise OSError("disk full")
        cafe._save = broken
        try:
            self.assertNotEqual(self.call("cafe/buy", {"item": "cushion"})[0], 200)
        finally:
            cafe._save = real
        self.assertEqual(energy.view()["total"], before)

    def test_mischief_stays_small(self):
        """Tough things take a few scratches, and once 3 things need putting right the cats calm down."""
        self.grown(3)
        cafe.MISCHIEF["from_level"] = 2
        for it in ("armchair", "cushion", "basket", "plant", "rug", "painting"):
            self.call("cafe/buy", {"item": it})
        with cafe.LOCK:
            c = cafe._load()
            rng = random.Random(3)
            for _ in range(300):
                cafe._mischief_one(c, cafe._now(), rng)
            cafe._save(c)
        v = self.call("cafe")[1]
        to_fix = [d for d in v["damage"].values() if d["kind"] != "crooked"] + v["mess"]
        self.assertLessEqual(len(to_fix), cafe.MISCHIEF["most_to_fix"], v["damage"])
        self.assertTrue(all(d["cost"] <= 3 for d in v["damage"].values() if d["kind"] != "shreds"), v["damage"])

    def test_care_doesnt_grow_with_every_cat(self):
        v = self.grown(3, cats=7)                                                        # 8 cats
        kibble = next(f for f in cafe.CATALOG["menu"] if f["id"] == "kibble")
        self.clock += 40 * 3600                                                         # dinner time
        before = energy.view()["total"]
        self.assertEqual(self.call("cafe/feed", {"food": "chicken"})[0], 200)
        chicken = next(f for f in cafe.CATALOG["menu"] if f["id"] == "chicken")
        self.assertEqual(before - energy.view()["total"], chicken["per_cat"] * cafe.CATALOG["bowl_feeds"])
        with cafe.LOCK:
            c = cafe._load()
            for cat in c["cats"]:
                cat["played"] = 0                                                       # everyone's bored
            cafe._save(c)
        before = energy.view()["total"]
        status, out = self.call("cafe/playtime", {})
        self.assertEqual(status, 200, out)
        self.assertEqual(before - energy.view()["total"], cafe.CATALOG["playtime"]["cost"])
        self.assertTrue(all(c["fun"] > 0.9 for c in out["cats"]))
        self.assertTrue(kibble["per_cat"] > 0)

    def test_special_breeds(self):
        self.grown(5, cats=2)
        with cafe.LOCK:
            c = cafe._load()
            opened = {b["id"] for b in cafe.CATALOG["breeds"] if cafe.breed_open(c, b)}
            self.assertIn("russianblue", opened)                          # by level
            self.assertNotIn("starry", opened)                            # needs the telescope
            fresh = cafe._breed_visitor(c, random.Random(3), "v-test", cafe.BREEDS["forest"])
            c["visitors"]["cats"].append(fresh)
            cafe._save(c)
        v = self.call("cafe")[1]
        forest = next(x for x in v["visitors"] if x["id"] == "v-test")
        self.assertEqual((forest["breed"], forest["rarity"], forest["price"]), ("forest", "rare", 120))
        energy.test_op({"op": "set", "n": 500})
        status, out = self.call("cafe/adopt", {"id": "v-test", "name": "Bjorn"})
        self.assertEqual(status, 200, out)
        self.assertIn("breed:forest", out["had"])
        bjorn = next(x for x in out["cats"] if x["name"] == "Bjorn")
        self.assertEqual((bjorn["ears"], bjorn["build"], bjorn["breed"]), ("tufts", "big", "forest"))
        self.assertEqual(energy.view()["total"], 500 - 120)
        page = next(p for p in cafe.album_pages() if p["key"] == "breed:starry")
        self.assertIn("telescope", page["hint"])
        # a breed she already has comes back only now and then
        with cafe.LOCK:
            c = cafe._load()
        c["had"] = sorted(set(c["had"]) | {f"breed:{b['id']}" for b in cafe.CATALOG["breeds"]})
        rng = random.Random(5)
        self.assertLess(sum(1 for _ in range(400) if cafe._breed_today(c, rng)), 70)

    def test_pet_everyone_stuck_cats_and_zoomies(self):
        self.grown(3, cats=2)
        status, out = self.call("cafe/pet_all", {})
        self.assertEqual(status, 200, out)
        self.assertGreaterEqual(out["petted"], 1)
        self.assertTrue(all(c["pet_day"] == energy.day_key() for c in out["cats"]))
        before = energy.view()["total"]
        with cafe.LOCK:
            c = cafe._load()
            c["owned"]["shelves"] = 1
            c["placed"]["K1"] = "shelves"
            c["owned"]["yarn"] = 1
            toy = next(s for s in cafe._free_slots(c, cafe.ITEMS["yarn"]))
            c["placed"][toy] = "yarn"
            cat = c["cats"][0]
            # stuck on the top of the climbing wall
            c["stuck"] = None
            cafe._mischief_one(c, cafe._now(), _Pick("stuck"))
            self.assertEqual(c["stuck"]["slot"], "K1")
            cafe._mischief_one(c, cafe._now(), _Pick("lost"))
            self.assertEqual(c["damage"][toy]["kind"], "lost")
            cafe._save(c)
        stuck_cat = self.call("cafe")[1]["stuck"]["cat"]
        love = next(x["love"] for x in self.call("cafe")[1]["cats"] if x["id"] == stuck_cat)
        status, out = self.call("cafe/rescue", {})
        self.assertEqual(status, 200, out)
        self.assertIsNone(out["stuck"])
        self.assertEqual(next(x["love"] for x in out["cats"] if x["id"] == stuck_cat), love + 3)
        status, out = self.call("cafe/repair", {"slot": toy})               # fishing a toy out is free
        self.assertEqual(status, 200, out)
        self.assertNotIn(toy, out["damage"])
        self.assertEqual(energy.view()["total"], before)
        self.assertEqual(self.call("cafe/rescue", {})[0], 400)              # nobody stuck any more
        # a stuck cat gets down on its own after a day
        with cafe.LOCK:
            c = cafe._load()
            c["stuck"] = {"cat": c["cats"][0]["id"], "name": "x", "slot": "K1", "t": round(cafe._now()) - 90000}
            self.assertTrue(cafe._mischief(c))
            self.assertIsNone(c["stuck"])

    def test_star_outfits(self):
        v = self.grown(5, cats=1)
        cat = v["cats"][0]["id"]
        energy.test_op({"op": "stars", "n": 3})
        before = energy.view()["total"]
        status, out = self.call("cafe/dress", {"id": cat, "outfit": "halo"})
        self.assertEqual(status, 200, out)
        self.assertEqual((energy.view()["total"], energy.view()["stars"]), (before, 0))
        self.assertEqual(self.call("cafe/dress", {"id": cat, "outfit": "wizard"})[0], 402)   # out of stars

    def test_trimmed_nails(self):
        v = self.grown(3)
        cid = v["cats"][0]["id"]
        status, out = self.call("cafe/trim", {"id": cid})
        self.assertEqual(status, 200, out)
        self.assertEqual(out["days"], cafe.MISCHIEF["trim_days"])
        self.assertEqual(self.call("cafe/trim", {"id": cid})[0], 400)                   # already short
        with cafe.LOCK:
            c = cafe._load()
            self.assertTrue(cafe.trimmed(next(x for x in c["cats"] if x["id"] == cid)))

    def test_pacing(self):
        """A player who spends what a usual week leaves (450 ⚡, 2 🌟) reaches each level about when the plan says."""
        days = simulate(cafe.CATALOG, per_week=450, stars_per_week=2)
        print("\nPacing (day each level is reached, on 450 energy and 2 stars a week):", days)
        self.assertLessEqual(days[2], 7, days)
        self.assertLessEqual(days[3], 21, days)
        self.assertTrue(18 <= days[4] <= 45, days)
        self.assertTrue(25 <= days[5] <= 70, days)
        self.assertTrue(55 <= days[6] <= 110, days)
        self.assertTrue(60 <= days[7] <= 130, days)                                  # then a room every week or so
        self.assertTrue(days[8] - days[7] >= 5 and days[9] - days[8] >= 5 and days[10] - days[9] >= 5, days)
        self.assertLessEqual(days[10], 240, days)
        print("Her pace (600 energy and 4 stars a week):", simulate(cafe.CATALOG, per_week=600, stars_per_week=4))
        for lv in cafe.CATALOG["levels"][1:]:                                          # every cosiness goal can be met
            self.assertGreaterEqual(max_cozy(cafe.CATALOG, lv["n"] - 1), lv["needs"].get("cozy", 0) + 4, lv["name"])


def open_slots(cat, level, built):
    """The places a café has at a level, with these wings built."""
    areas = {lv.get("area") for lv in cat["levels"] if lv["n"] <= level} | {None}
    return [s for s, d in cat["slots"].items() if d.get("area") in areas and (not d.get("wing") or d["wing"] in built)]


def max_cozy(cat, level):
    """The cosiest the café can be at a level: the best things in every place it has, every wing it can have built."""
    wings = {w["id"] for w in cat["wings"] if w["level"] <= level}
    places = set(open_slots(cat, level, wings))
    items = [i for i in cat["items"] if i.get("level", 1) <= level and i["price"] >= 0]
    total = 0
    for kind in ("floor", "toy", "rug", "wall", "sill", "ceiling", "climb"):
        n = sum(1 for k, s in cat["slots"].items() if s["kind"] == kind and k in places)
        best = sorted((i["cozy"] for i in items if i["kind"] == kind), reverse=True)
        total += sum((best * n)[:n]) if kind in ("rug", "toy", "wall", "ceiling", "sill", "climb") else sum(best[:n])
    for kind in ("wallpaper", "floorstyle"):
        total += max(i["cozy"] for i in items if i["kind"] == kind)
    return total + cat["wing_cozy"] * len(wings)


def simulate(cat, per_week, stars_per_week):
    """Day by day: earn, level up when the checklist is done, otherwise buy what's missing or the cosiest thing for the
    money, adopt a common cat when one's needed. Returns the day each level was reached."""
    items = {i["id"]: i for i in cat["items"]}
    levels = {lv["n"]: lv for lv in cat["levels"]}
    wings = {w["id"]: w for w in cat["wings"]}
    built = set()
    wallet, stars, level, owned, placed, cats, reached = 0.0, 0, 1, {}, {}, [], {1: 0}
    style = {"wallpaper": 0, "floorstyle": 0}
    wallet -= 0  # the gift pays for the first cat
    cats.append(0)
    for day in range(1, 320):
        wallet += per_week / 7 - len(cats) * 0.8                                       # kibble now and then
        if day % 7 in ((3, 6)[:stars_per_week]):
            stars += 1
        free = [s for s in open_slots(cat, level, built) if s not in placed]

        def cozy():
            return sum(items[i]["cozy"] for i in placed.values()) + sum(style.values()) + cat["wing_cozy"] * len(built)

        def unlocked(i):
            return i.get("level", 1) <= level and all(owned.get(n) for n in i.get("needs", []))

        def buy(i):
            nonlocal wallet, stars
            wallet -= i["price"]
            stars -= i.get("stars", 0)
            owned[i["id"]] = owned.get(i["id"], 0) + 1
            if i["kind"] in style:
                style[i["kind"]] = max(style[i["kind"]], i["cozy"])
                return
            spot = next((s for s in free if cat["slots"][s]["kind"] == i["kind"]), None)
            if spot:
                free.remove(spot)
            else:  # swap out the least cosy thing of its kind
                mine = [s for s in placed if cat["slots"][s]["kind"] == i["kind"]]
                spot = min(mine, key=lambda s: items[placed[s]]["cozy"], default=None)
                if spot is None or items[placed[spot]]["cozy"] >= i["cozy"]:
                    return
            placed[spot] = i["id"]

        for _ in range(20):                                                            # a few things a day at most
            nxt = levels.get(level + 1)
            if not nxt:
                break
            need = nxt["needs"]
            love = max((day - d) * 1.5 for d in cats)                                  # petting and treats
            lovers = need.get("lovers")                                                # n cats at ♥lv: the oldest ones
            wing = need.get("wing")
            mine = ([wing[0]] if wing and wing[0] in wings else [w for w in wings if wing and wings[w]["area"] == wing[0]])

            def in_wing(w):
                return sum(1 for sl in placed if cat["slots"][sl].get("wing") == w)
            done = (all(owned.get(i) for i in need.get("items", [])) and len(cats) >= need.get("cats", 0)
                    and len(placed) >= need.get("placed", 0) and cozy() >= need.get("cozy", 0)
                    and (not need.get("love") or love >= cat["love_levels"][need["love"] - 1])
                    and (not lovers or sum(1 for d in cats if (day - d) * 1.5 >= cat["love_levels"][lovers[1] - 1]) >= lovers[0])
                    and (not wing or any(w in built and in_wing(w) >= wing[1] for w in mine)))
            if done:
                if wallet >= nxt["price"] and stars >= nxt["stars"]:
                    wallet -= nxt["price"]
                    stars -= nxt["stars"]
                    level += 1
                    reached[level] = day
                    free = [s for s in open_slots(cat, level, built) if s not in placed]
                    continue
                break                                                                  # saving up for it
            if wing and not any(w in built and in_wing(w) >= wing[1] for w in mine):   # the wing, then things in it
                w = next((w for w in mine if w in built), None) or mine[0]
                if w not in built:
                    if wings[w]["level"] > level or wallet < wings[w]["price"]:
                        break
                    wallet -= wings[w]["price"]
                    built.add(w)
                    free = [s for s in open_slots(cat, level, built) if s not in placed]
                    continue
                spots = [sl for sl in free if cat["slots"][sl].get("wing") == w]
                cheap = sorted((i for i in items.values() if unlocked(i) and i["price"] > 0 and not i.get("stars")
                                and any(cat["slots"][sl]["kind"] == i["kind"] and (not i.get("back") or cat["slots"][sl].get("back")) for sl in spots)),
                               key=lambda i: i["price"])
                if not cheap or wallet < cheap[0]["price"]:
                    break
                i = cheap[0]
                spot = next(sl for sl in spots if cat["slots"][sl]["kind"] == i["kind"])
                wallet -= i["price"]
                owned[i["id"]] = owned.get(i["id"], 0) + 1
                free.remove(spot)
                placed[spot] = i["id"]
                continue
            want = [items[i] for i in need.get("items", []) if not owned.get(i)]
            want = [i for i in want if unlocked(i)] or [items[n] for w in want for n in w.get("needs", []) if not owned.get(n)]
            if len(cats) < need.get("cats", 0) and len(cats) < levels[level]["capacity"]:
                if wallet >= 30:
                    wallet -= 30
                    cats.append(day)
                    continue
                break
            if want:
                i = want[0]
                if unlocked(i) and wallet >= i["price"] and stars >= i.get("stars", 0):
                    buy(i)
                    continue
                if unlocked(i):
                    break
            def worst(kind):  # the least cosy thing of a kind out in the café, if every place for it is taken
                if any(cat["slots"][s]["kind"] == kind for s in free):
                    return -1
                mine = [items[placed[s]]["cozy"] for s in placed if cat["slots"][s]["kind"] == kind]
                return min(mine, default=99)

            fits = [i for i in items.values() if unlocked(i) and i["kind"] not in ("bowl",) and i.get("stars", 0) == 0 and i["price"] >= 0
                    and ((i["kind"] in style and i["cozy"] > style[i["kind"]] and not owned.get(i["id"]))
                         or (i["kind"] not in style and i["cozy"] > worst(i["kind"])))]
            fits.sort(key=lambda i: -i["cozy"] / max(1, i["price"]))
            if not fits or wallet < fits[0]["price"]:
                break
            buy(fits[0])
    return reached


if __name__ == "__main__":
    unittest.main()


class _Pick(random.Random):
    """Makes the mischief roll pick one kind of thing."""
    def __init__(self, kind):
        super().__init__(1)
        self.kind = kind

    def random(self):
        return 0.0

    def choices(self, options, weights=None, k=1):
        return [next(o for o in options if o[1] == self.kind)]
