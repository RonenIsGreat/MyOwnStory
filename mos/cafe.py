"""The cat café 🐾: where spare energy goes. Her cats, what she bought and where it stands, in data/cafe.json.

What things are and cost is in static/cafe-catalog.json (the page draws them from the same file). Cats are made from
traits (coat, pattern, eyes, build...), so the page can draw any of them. Nothing bad ever happens to a cat: when
nobody fills the bowl they only get hungry, and show it.
"""
import json
import os
import random
import threading
import time
import uuid

from . import energy
from .config import DATA_ROOT, STATIC_DIR

PATH = os.path.join(DATA_ROOT, "cafe.json")
LOCK = threading.RLock()
with open(os.path.join(STATIC_DIR, "cafe-catalog.json"), encoding="utf-8") as f:
    CATALOG = json.load(f)
ITEMS = {i["id"]: i for i in CATALOG["items"]}


class CafeError(Exception):
    """Shown to her as the reason something didn't work."""


def _now():
    return time.time()  # tests move the clock


# ---------------------------------------------------------------- cats
def new_cat(rng=random, plain=False):
    """A cat from random traits. plain: no rare features (the first cats she meets)."""
    pattern = rng.choices(CATALOG["patterns"], [5, 6, 3, 4, 4, 2, 2, 2, 1])[0]
    coat = rng.choice(CATALOG["coats"])
    if pattern == "tuxedo" and coat in ("white", "cream"):
        coat = "black"
    if pattern == "point" and coat in ("white", "cream", "orange"):
        coat = rng.choice(["brown", "grey", "lilac"])
    odd = not plain and pattern != "point" and rng.random() < 0.06
    eyes = "odd" if odd else ("blue" if pattern == "point" else rng.choice(CATALOG["eyes"]))
    return {
        "id": uuid.uuid4().hex[:10], "coat": coat, "pattern": pattern, "eyes": eyes,
        "build": rng.choices(["regular", "kitten", "chubby"], [6, 2, 2])[0],
        "fur": "long" if rng.random() < (0.2 if plain else 0.3) else "short",
        "ears": "folded" if not plain and rng.random() < 0.08 else "up",
        "tail": "bob" if not plain and rng.random() < 0.08 else "long",
        "personality": rng.choice(list(CATALOG["personalities"])),
        "food": rng.choice(CATALOG["foods"]), "toy": rng.choice(CATALOG["toys"]),
    }


def clean_name(name, what="a name"):
    name = " ".join(str(name or "").split())[:24]
    if not name:
        raise CafeError(f"Give {what} first.")
    return name


# ---------------------------------------------------------------- on disk
def _empty():
    return {"name": "", "gift": False, "cats": [], "starters": [], "owned": {}, "placed": {},
            "wallpaper": CATALOG["free"]["wallpaper"], "floor": CATALOG["free"]["floor"], "created": round(_now())}


def _load():
    try:
        with open(PATH, encoding="utf-8") as f:
            c = {**_empty(), **json.load(f)}
    except (OSError, ValueError):
        c = _empty()
    if not c["cats"] and not c["starters"]:  # three cats wait at the door for her first visit
        c["starters"] = [new_cat(plain=True) for _ in range(3)]
        _save(c)
    return c


def _save(c):
    tmp = PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(c, f, ensure_ascii=False, indent=1)
    os.replace(tmp, PATH)


def _cat(c, cid):
    for cat in c["cats"]:
        if cat["id"] == cid:
            return cat
    raise CafeError("That cat isn't here.")


def _pay(n, what):
    return energy.spend(n, what, "cafe")  # energy.NoEnergy goes up to the server, which shows the energy panel


# ---------------------------------------------------------------- for the page
def hunger(cat):
    """How full a cat is: 1 just fed, 0 hungry (after about 2½ days)."""
    return max(0.0, 1 - (_now() - cat.get("fed", 0)) / (CATALOG["full_hours"] * 3600))


def view():
    with LOCK:
        c = _load()
    placed = c["placed"]
    cozy = sum(ITEMS[i]["cozy"] for i in placed.values() if i in ITEMS) + ITEMS[c["wallpaper"]]["cozy"] + ITEMS[c["floor"]]["cozy"]
    cats = [dict(cat, full=round(hunger(cat), 3)) for cat in c["cats"]]
    return {"name": c["name"], "gift": c["gift"], "cats": cats, "starters": c["starters"], "owned": c["owned"],
            "placed": placed, "wallpaper": c["wallpaper"], "floor": c["floor"], "cozy": cozy,
            "capacity": CATALOG["capacity"], "feed_cost": CATALOG["feed_per_cat"] * len(cats), "now": _now()}


# ---------------------------------------------------------------- what she does
def act(action, body):
    with LOCK:
        c = _load()
        out = ACTIONS[action](c, body)
        _save(c)
    return out


def set_name(c, body):
    c["name"] = clean_name(body.get("name"), "your café a name")


def open_gift(c, _body):
    if c["gift"]:
        raise CafeError("The gift box is already open.")
    c["gift"] = True
    energy.gift(CATALOG["gift"], "🎁 A welcome gift from the café")
    return {"gift": CATALOG["gift"]}


def adopt(c, body):
    """She adopts one of the cats waiting at the door (later: a visitor) and names it."""
    pick = next((s for s in c["starters"] if s["id"] == body.get("id")), None)
    if not pick:
        raise CafeError("That cat has wandered off.")
    if len(c["cats"]) >= CATALOG["capacity"]:
        raise CafeError("The café is full.")
    name = clean_name(body.get("name"), "your cat a name")
    _pay(CATALOG["first_cat_price"], f"🐾 Adopted {name}")
    c["cats"].append(dict(pick, name=name, adopted=round(_now()), fed=round(_now()), pets=0))
    c["starters"] = []  # the others wander off
    return {"cat": pick["id"]}


def rename_cat(c, body):
    _cat(c, body.get("id"))["name"] = clean_name(body.get("name"), "a name")


def pet(c, body):
    cat = _cat(c, body.get("id"))
    cat["pets"] = cat.get("pets", 0) + 1


def buy(c, body):
    item = ITEMS.get(body.get("item"))
    if not item or item["price"] <= 0:
        raise CafeError("That isn't in the shop.")
    if item["kind"] in ("wallpaper", "floorstyle"):
        if c["owned"].get(item["id"]):
            raise CafeError("You already have it.")
    _pay(item["price"], f"🛒 {item['name']}")
    c["owned"][item["id"]] = c["owned"].get(item["id"], 0) + 1
    if item["kind"] == "wallpaper":
        c["wallpaper"] = item["id"]
        return {"slot": None}
    if item["kind"] == "floorstyle":
        c["floor"] = item["id"]
        return {"slot": None}
    free = [s for s, d in CATALOG["slots"].items() if d["kind"] == item["kind"] and s not in c["placed"]]
    if free:  # straight into the café, where there's room
        c["placed"][free[0]] = item["id"]
    return {"slot": free[0] if free else None}


def place(c, body):
    """Put something she owns in a slot, or (item None) take it out. Free."""
    slot, item = body.get("slot"), body.get("item")
    if item in ITEMS and ITEMS[item]["kind"] in ("wallpaper", "floorstyle"):
        if item not in CATALOG["free"].values() and not c["owned"].get(item):
            raise CafeError("Buy it in the shop first.")
        c["wallpaper" if ITEMS[item]["kind"] == "wallpaper" else "floor"] = item
        return
    if slot not in CATALOG["slots"]:
        raise CafeError("There's no such place.")
    if item is None:
        c["placed"].pop(slot, None)
        return
    if item not in ITEMS or ITEMS[item]["kind"] != CATALOG["slots"][slot]["kind"]:
        raise CafeError("That doesn't go there.")
    in_use = sum(1 for s, i in c["placed"].items() if i == item and s != slot)
    if c["owned"].get(item, 0) <= in_use:
        raise CafeError("All of those are already out.")
    c["placed"][slot] = item


def feed(c, _body):
    if not c["cats"]:
        raise CafeError("There's nobody to feed yet.")
    if all(hunger(cat) > 0.85 for cat in c["cats"]):
        raise CafeError("They're still full. Come back later.")
    _pay(CATALOG["feed_per_cat"] * len(c["cats"]), "🍽 Filled the bowl")
    for cat in c["cats"]:
        cat["fed"] = round(_now())


ACTIONS = {"name": set_name, "gift": open_gift, "adopt": adopt, "rename": rename_cat, "pet": pet, "buy": buy,
           "place": place, "feed": feed}


def reset():
    """The test panel: the café from scratch."""
    with LOCK:
        try:
            os.remove(PATH)
        except OSError:
            pass
