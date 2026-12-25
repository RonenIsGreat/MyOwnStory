"""The cat café 🐾: where spare energy goes. Her cats, what she bought and where it stands, in data/cafe.json.

What things are and cost is in static/cafe-catalog.json (the page draws them from the same file). Cats are made from
traits (coat, pattern, eyes, build...), so the page can draw any of them. Nothing bad ever happens to a cat: when
nobody fills the bowl or plays with them they only get hungry or bored, and show it.

Every day a few stray cats visit, the same ones on every device. A cosier café brings rarer ones, things in it draw in
cats who like them, a 10,000-step day brings one more, and some seasons bring a cat in a hat. She can adopt them.

The café grows in levels (1–10). Each level is bought once its checklist is done (a cat tree, 3 cats, ★20 cosy...), and
opens new things in the shop, room for more cats, and from level 7 a room of its own (the loft, the terrace, the spa, the
attic). Rooms grow with wings she builds in the shop (the reading nook, the garden room, a box corner...), 400 wide, to the
left or right; from level 4 the next level needs the wing that opened last, with things in it. The biggest things also
cost 🌟 stars, one for every 10,000-step day.

From level 2 the cats get up to mischief now and then (more when they're bored): they scratch furniture, shred the
cardboard box, knock plants over and tip pictures. Putting it right costs a little energy; a scratching post, playing and
trimming their nails make it rarer. Nothing is ever lost but boxes. And every 2 to 5 days a cat coughs up a hairball, while
she's watching.
"""
import json
import math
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
MENU = {f["id"]: f for f in CATALOG["menu"]}
RARITY = {r["id"]: r for r in CATALOG["rarity"]}
LEVELS = {lv["n"]: lv for lv in CATALOG["levels"]}
OUTFITS = {o["id"]: o for o in CATALOG["outfits"]}
BREEDS = {b["id"]: b for b in CATALOG["breeds"]}
AREAS = {a["id"]: a for a in CATALOG["areas"]}
WINGS = {w["id"]: w for w in CATALOG["wings"]}
THEMES = {t["id"]: t for t in CATALOG["themes"]}
MISCHIEF = CATALOG["mischief"]
DILUTE = {"cream", "lilac", "grey"}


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


def rarity_score(cat):
    """How unusual a cat is: odd eyes, folded ears, a hat... count."""
    return ((3 if cat["eyes"] == "odd" else 0) + (2 if cat["ears"] == "folded" else 0) + (cat["tail"] == "bob")
            + (cat["fur"] == "long") + (cat["pattern"] in ("calico", "tortie", "point", "smoke"))
            + (cat["coat"] in ("lilac", "cinnamon")) + (cat["pattern"] == "calico" and cat["fur"] == "long")
            + (2 if cat.get("hat") else 0))


def rarity(cat):
    n = rarity_score(cat)
    return "common" if n == 0 else "uncommon" if n <= 2 else "rare" if n <= 4 else "very_rare"


def album_keys(cat):
    """The album pages a cat fills: its coat and pattern, and anything special about it."""
    coat = ("dilute" if cat["coat"] in DILUTE else "warm") if cat["pattern"] in ("calico", "tortie") else cat["coat"]
    keys = [f"{cat['pattern']}:{coat}"]
    for k, v in (("eyes", "odd"), ("ears", "folded"), ("tail", "bob"), ("fur", "long")):
        if cat.get(k) == v:
            keys.append(f"{k}:{v}")
    if cat.get("hat") and not cat.get("breed"):
        keys.append(f"hat:{cat['hat']}")
    if cat.get("breed"):
        keys.append(f"breed:{cat['breed']}")
    return keys


def album_pages():
    """Every page of the album, with a cat to draw on it."""
    base = {"eyes": "green", "build": "regular", "fur": "short", "ears": "up", "tail": "long"}
    pages = []
    for p in CATALOG["patterns"]:
        coats = (["warm", "dilute"] if p in ("calico", "tortie")
                 else [x for x in CATALOG["coats"] if not (p == "tuxedo" and x in ("white", "cream"))
                       and not (p == "point" and x in ("white", "cream", "orange"))])
        for coat in coats:
            draw = {"warm": "orange", "dilute": "cream"}.get(coat, coat)
            pages.append({"key": f"{p}:{coat}", "group": p,
                          "cat": dict(base, id=f"album-{p}-{coat}", coat=draw, pattern=p, eyes="blue" if p == "point" else "green")})
    special = {"eyes:odd": {"eyes": "odd"}, "ears:folded": {"ears": "folded"}, "tail:bob": {"tail": "bob"},
               "fur:long": {"fur": "long"}}
    for s in CATALOG["seasons"]:
        special[f"hat:{s['hat']}"] = {"hat": s["hat"], "build": "kitten" if s.get("kitten") else "regular",
                                      "coat": s.get("coat", "orange")}
    for key, traits in special.items():
        pages.append({"key": key, "group": "special",
                      "cat": dict(base, id=f"album-{key}", **{"coat": "grey", "pattern": "tabby", **traits})})
    for b in CATALOG["breeds"]:
        pages.append({"key": f"breed:{b['id']}", "group": "breeds", "name": b["name"], "hint": breed_hint(b),
                      "cat": dict(base, id=f"album-breed-{b['id']}", breed=b["id"], **b["look"])})
    return pages


# ---------------------------------------------------------------- special breeds
def breed_hint(b):
    """What brings a breed to the café."""
    if "item" in b:
        return f"Comes to a café with the {ITEMS[b['item']]['name'].lower()} in it"
    return f"Comes once the café reaches level {b['level']}: {LEVELS[b['level']]['name']}"


def breed_open(c, b):
    if "item" in b:
        return b["item"] in c["placed"].values()
    return c.get("level", 1) >= b["level"]


def _breed_visitor(c, rng, vid, b):
    cat = new_cat(rng, plain=True)
    cat.update(b["look"], id=vid, breed=b["id"], personality=b["personality"])
    return cat


def _breed_today(c, rng):
    """A special breed now and then, once the café has what brings it: mostly ones she hasn't adopted yet."""
    open_ = [b for b in CATALOG["breeds"] if breed_open(c, b)]
    had = set(c["had"])
    fresh = [b for b in open_ if f"breed:{b['id']}" not in had]
    odds = CATALOG["breed_visit"]
    if fresh and rng.random() < odds["chance"]:
        new = [b for b in fresh if f"breed:{b['id']}" not in c["seen"]]
        return rng.choice(new or fresh)
    if open_ and rng.random() < odds["again"]:
        return rng.choice(open_)
    return None


def clean_name(name, what="a name"):
    name = " ".join(str(name or "").split())[:24]
    if not name:
        raise CafeError(f"Give {what} first.")
    return name


# ---------------------------------------------------------------- on disk
def _empty():
    return {"name": "", "gift": False, "cats": [], "starters": [], "owned": {}, "placed": {},
            "wallpaper": CATALOG["free"]["wallpaper"], "floor": CATALOG["free"]["floor"], "created": round(_now()),
            "visitors": {"day": "", "cats": [], "gone": []}, "seen": [], "had": [], "level": 1, "bouquet_day": "",
            "damage": {}, "wear": {}, "mess": [], "events": [], "mischief_at": None, "hairball_at": None, "stuck": None,
            "bowl": {"food": None, "left": 0, "of": 0, "at": None, "empty_at": None}, "wings": [],
            "themes": {"owned": [], "on": {}, "over": []}}  # over: her own wallpaper or floor, on top of the café's makeover


def _load():
    """Her café. Only a café that doesn't exist yet starts fresh: one that can't be read right now (locked by a backup,
    or damaged) is never replaced, it stops with an error instead, so nothing of hers is ever saved over."""
    try:
        with open(PATH, encoding="utf-8") as f:
            raw = json.load(f)
        if not isinstance(raw, dict):
            raise ValueError("not a café")
        c = {**_empty(), **raw}
        c["themes"].setdefault("over", [])
        if "wings" not in raw:  # from before wings were built: the nook and the garden room came with levels 4 and 5
            c["wings"] = [w for w, n in (("nook", 4), ("garden", 5)) if c["level"] >= n]
    except FileNotFoundError:
        c = _empty()
    except (OSError, ValueError) as e:
        raise CafeError("The café couldn't be opened just now. Try again in a moment.") from e
    if not c["cats"] and not c["starters"]:  # three cats wait at the door for her first visit
        c["starters"] = [new_cat(plain=True) for _ in range(3)]
        _saw(c, c["starters"])
        _save(c)
    _tidy(c)
    return c


def _tidy(c):
    """Places change as the café grows: anything in a place that's gone (or no longer fits) goes back to storage, and
    shelves that hung on an ordinary wall move to the climbing wall."""
    for slot, item in list(c["placed"].items()):
        if slot not in CATALOG["slots"] or item not in ITEMS or not fits(ITEMS[item], CATALOG["slots"][slot]):
            del c["placed"][slot]
            c["damage"].pop(slot, None)
    for slot in [s for s in c["wear"] if s not in c["placed"]]:  # wear belongs to the thing that's there
        del c["wear"][slot]
    if not c.get("climb_moved"):  # once: shelves that hung on an ordinary wall go up on the climbing wall
        c["climb_moved"] = True
        for item in ("shelves", "walkway"):
            for s in _free_slots(c, ITEMS[item])[:_spare(c, item)]:
                c["placed"][s] = item


def _spare(c, item):
    """How many of a thing she has in storage."""
    return c["owned"].get(item, 0) - sum(1 for i in c["placed"].values() if i == item)


def _free_slots(c, item, area=None, new=None):
    """Empty places a thing fits, in the room she's looking at first; new: only these places."""
    free = [s for s, d in slots(c).items() if fits(item, d) and s not in c["placed"] and s not in c["damage"]
            and (new is None or s in new)]
    return sorted(free, key=lambda s: CATALOG["slots"][s].get("area", "main") != (area or "main"))


def _saw(c, cats):
    for cat in cats:
        for k in album_keys(cat):
            if k not in c["seen"]:
                c["seen"].append(k)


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


receipts = []  # what the action being done has paid (under LOCK), in case it fails
after = []  # what to do once the action's café is saved (a gift is given only then, so it can't be given twice)


def _pay(n, what, stars=0):
    r = energy.spend(n, what, "cafe", stars)  # energy.NoEnergy goes up to the server, which shows the energy panel
    if r:
        receipts.append(r)
    return r


# ---------------------------------------------------------------- the café's level
def level_of(c):
    return LEVELS[min(max(LEVELS), max(1, c.get("level", 1)))]


def capacity(c):
    return level_of(c)["capacity"]


def areas(c):
    """The rooms she has: the café itself, and from level 7 one more room a level."""
    return ["main"] + [lv["area"] for n, lv in sorted(LEVELS.items()) if n <= level_of(c)["n"] and lv.get("area")]


def slots(c):
    """The places for things, in the rooms and wings she has so far."""
    open_ = set(areas(c))
    return {k: v for k, v in CATALOG["slots"].items()
            if v.get("area", "main") in open_ and (not v.get("wing") or v["wing"] in c["wings"])}


def wing_lock(c, w):
    """Why she can't build a wing yet, or None."""
    if w["id"] in c["wings"]:
        return "Built"
    if w["area"] not in areas(c) or w["level"] > level_of(c)["n"]:
        return f"Opens at level {w['level']}: {LEVELS[w['level']]['name']}"
    if w.get("needs") and w["needs"] not in c["wings"]:
        return f"Build {WINGS[w['needs']]['name'].lower()} first"
    return None


def in_wing(c, wing):
    """How many things stand in a wing."""
    return sum(1 for s in c["placed"] if CATALOG["slots"][s].get("wing") == wing)


def checklist(c, lv):
    """What a level needs, each with whether it's done."""
    need, out = lv.get("needs", {}), []
    for i in need.get("items", []):
        out.append({"text": f"Have the {ITEMS[i]['name'].lower()}", "done": bool(c["owned"].get(i)), "item": i})
    if "cats" in need:
        out.append({"text": f"{need['cats']} cats", "done": len(c["cats"]) >= need["cats"]})
    if "placed" in need:
        out.append({"text": f"{need['placed']} things in the café", "done": len(c["placed"]) >= need["placed"]})
    if "love" in need:
        out.append({"text": f"A cat who loves you ♥{need['love']}", "done": any(level(cat) >= need["love"] for cat in c["cats"])})
    if "lovers" in need:
        n, lv = need["lovers"]
        text = f"A cat who loves you ♥{lv}" if n == 1 else f"{n} cats who love you ♥{lv}"
        out.append({"text": text, "done": sum(1 for cat in c["cats"] if level(cat) >= lv) >= n})
    if "area_items" in need:
        area, n = need["area_items"]
        have = sum(1 for s in c["placed"] if CATALOG["slots"][s].get("area", "main") == area)
        out.append({"text": f"{n} things in {AREAS[area]['name'].lower()}", "done": have >= n})
    if "wing" in need:  # a wing (by id), or any wing of a room (by the room's id), with things in it
        which, n = need["wing"]
        if which in WINGS:
            text, mine = f"Build {WINGS[which]['name'].lower()}, with {n} things in it", [which]
        else:
            text, mine = f"Build a wing for {AREAS[which]['name'].lower()}, with {n} things in it", [w for w in WINGS if WINGS[w]["area"] == which]
        out.append({"text": text, "done": any(w in c["wings"] and in_wing(c, w) >= n for w in mine), "wing": which})
    if "cozy" in need:
        out.append({"text": f"★{need['cozy']} cosy", "done": cozy(c) >= need["cozy"]})
    return out


def fits(item, slot):
    """Whether a thing can go in a place: the right kind, and big things (a fireplace) only against a wall."""
    return item["kind"] == slot["kind"] and (not item.get("back") or slot.get("back", False))


def locked(c, item):
    """Why she can't buy something yet, or None."""
    if item.get("level", 1) > c.get("level", 1):
        return f"Opens at level {item['level']}: {LEVELS[item['level']]['name']}"
    missing = [ITEMS[i]["name"] for i in item.get("needs", []) if not c["owned"].get(i)]
    if missing:
        return "Needs the " + " and the ".join(m.lower() for m in missing)
    return None


# ---------------------------------------------------------------- visitors
def cozy(c):
    def worth(slot, item):  # scratched things count half, knocked-over ones nothing, until they're put right
        hurt = c["damage"].get(slot, {}).get("kind")
        return 0 if hurt == "knock" else ITEMS[item]["cozy"] // 2 if hurt == "scratch" else ITEMS[item]["cozy"]
    return (sum(worth(s, i) for s, i in c["placed"].items() if i in ITEMS)
            + ITEMS[c["wallpaper"]]["cozy"] + ITEMS[c["floor"]]["cozy"]
            + (ITEMS["goldbowl"]["cozy"] if c["owned"].get("goldbowl") else 0)
            + CATALOG["wing_cozy"] * len(c["wings"]))  # a new wing is a cosy room in itself


def _season(day):
    y, m, d = (int(x) for x in day.split("-"))
    for s in CATALOG["seasons"]:
        if m in s["months"] and d >= s.get("from_day", 1):
            return s
    return None


def _visitor(c, rng, vid, extra=0):
    """One stray cat: the rarest of a few, more of them the cosier the café; things in it draw in cats who like them."""
    draws = min(5, 1 + cozy(c) // 15 + extra)
    cat = max((new_cat(rng) for _ in range(draws)), key=rarity_score)
    likes = sorted({ITEMS[i]["attracts"] for i in c["placed"].values() if i in ITEMS and "attracts" in ITEMS[i]})
    if likes and rng.random() < 0.5:
        like = rng.choice(likes)
        if like == "long":
            cat["fur"] = "long"
        else:
            cat["personality"] = like
    cat["id"] = vid
    return cat


def _rare_visitor(c, rng, vid, good, tries):
    """A visitor that passes good(), or the last one tried."""
    cat = _visitor(c, rng, vid, extra=4)
    for _ in range(tries):
        if good(cat):
            break
        cat = _visitor(c, rng, vid, extra=4)
    return cat


def _today(c):
    """Today's visitors, picked once for the day (so they stay put when she buys something). True if anything changed."""
    if not c["cats"]:
        return False  # they start coming once she has her first cat
    day, v, changed = energy.day_key(), c["visitors"], False
    if v["day"] != day:
        _remember_visitors(c)
        rng = random.Random(f"{c['created']}:{day}")
        famous = level_of(c).get("visitors", 0)
        n = 1 + (cozy(c) >= 15) + (cozy(c) >= 35) + famous + sum(WINGS[w].get("visitors", 0) for w in c["wings"])
        cats = [_visitor(c, rng, f"v{day}-{i}", extra=famous) for i in range(n)]
        season = _season(day)
        if season and rng.random() < 0.6:  # a seasonal guest comes as well as the day's usual visitors
            hat = _visitor(c, rng, f"v{day}-hat", extra=famous)
            hat["hat"] = season["hat"]
            if season.get("kitten"):
                hat["build"] = "kitten"
            if season.get("coat"):
                hat["coat"], hat["pattern"] = season["coat"], "solid"
            cats.append(hat)
        breed = _breed_today(c, rng)
        if breed:
            cats.append(_breed_visitor(c, rng, f"v{day}-breed", breed))
        regs = c.get("regulars", [])
        if regs and level_of(c)["n"] >= CATALOG["regulars"]["level"] and rng.random() < CATALOG["regulars"]["chance"]:  # someone she didn't adopt comes back
            r = rng.choices(regs, [x["visits"] for x in regs])[0]  # old friends a little more often
            back = dict(r["cat"], id=f"v{day}-reg", regular=r["key"], visits=r["visits"] + 1)
            if back.get("build") == "kitten" and _days_between(r.get("since") or r["last"], day) >= CATALOG["grow_days"]:
                back["build"] = "regular"  # grew up since she first saw it
            cats.append(back)
        c["visitors"] = v = {"day": day, "cats": cats, "gone": []}
        changed = True
    if level_of(c).get("legend") and time.localtime(_now()).tm_wday == 6 and not any(x.get("legend") for x in v["cats"]):
        rng = random.Random(f"{c['created']}:{day}:legend")  # the starry attic: a legendary visitor every Sunday
        cat = _rare_visitor(c, rng, f"v{day}-legend", lambda x: rarity(x) == "very_rare", 60)
        v["cats"].append(dict(cat, legend=True))
        changed = True
    walked = energy.view().get("today", {}).get("steps", 0) >= energy.star_steps()
    if walked and not any(x.get("walk") for x in v["cats"]):  # a 10,000-step day: one more, from further away
        rng = random.Random(f"{c['created']}:{day}:walk")
        v["cats"].append(dict(_visitor(c, rng, f"v{day}-walk", extra=2), walk=True))
        changed = True
    if changed:
        _saw(c, v["cats"])
    return changed


def _days_between(a, b):
    """Whole days from one day key ("2026-12-01") to another."""
    try:
        return round((time.mktime(time.strptime(b, "%Y-%m-%d")) - time.mktime(time.strptime(a, "%Y-%m-%d"))) / 86400)
    except (TypeError, ValueError):
        return 0


def _remember_visitors(c):
    """Visitors she didn't adopt: kept (the latest few), so one might come back another day."""
    regs = {r["key"]: r for r in c.get("regulars", [])}
    for x in c["visitors"]["cats"]:
        if x["id"] in c["visitors"]["gone"]:
            continue
        key = x.get("regular") or x["id"]
        cat = {k: v for k, v in x.items() if k not in ("id", "regular", "visits", "walk", "lure", "wish", "legend", "hat")}
        since = regs[key].get("since") if key in regs else None
        regs[key] = {"key": key, "cat": cat, "visits": x.get("visits", 1), "last": c["visitors"]["day"],
                     "since": since or c["visitors"]["day"]}
    by_last = sorted(regs.values(), key=lambda r: r["last"] or "")
    keep = CATALOG["regulars"]["keep"]  # the latest few, and the ones who already came back stay longer
    c["regulars"] = [r for r in by_last if r["visits"] == 1][-keep:] + [r for r in by_last if r["visits"] > 1][-keep:]


def visitors(c):
    out = []
    for x in c["visitors"]["cats"]:
        if x["id"] in c["visitors"]["gone"]:
            continue
        b = BREEDS.get(x.get("breed"))
        r = b["tier"] if b else rarity(x)
        out.append(dict(x, rarity=r, price=b.get("price", RARITY[r]["price"]) if b else RARITY[r]["price"],
                        stars=b.get("stars", 0) if b else 0))
    return out


# ---------------------------------------------------------------- needs and affection
def _fading(since, hours, at=None):
    return min(1.0, max(0.0, 1 - ((_now() if at is None else at) - (since or 0)) / (hours * 3600)))  # a clock set back: still 1


def appetite(cat):
    """How a cat gets hungry, its own for life: hours from full to hungry (24–36), the shape of it (curve below 1: peckish
    soon, then it levels off; above 1: full for ages, then hungry quickly), and portions a meal takes (two for greedy
    and chubby cats). Cats from before this have theirs from their id, so it never changes."""
    a = CATALOG["appetite"]
    if "hours" not in cat or "curve" not in cat:
        rng = random.Random(cat["id"])
        lo, hi = a["curve"]
        cat.setdefault("hours", round(rng.uniform(*a["hours"]), 1))
        cat.setdefault("curve", round(lo * (hi / lo) ** rng.random(), 2))
    big = cat.get("personality") in a["big"] or cat.get("build") in a["big"]
    return cat["hours"], 2 if big else 1, cat["curve"]


def hunger(cat, at=None):
    """How full a cat is: 1 just fed, 0 hungry (after a day or so; see appetite)."""
    hours, _, curve = appetite(cat)
    return 1 - (1 - min(1.0, _fading(cat.get("fed"), hours, at))) ** curve


def roundness(c, cat, at=None):
    """0 to 1: how well fed a cat is from treats. It wears off by itself (half every 3 days, faster with the wheel)."""
    r = CATALOG["round"]
    if not cat.get("round"):
        return 0
    half = r["wheel_half_days"] if "wheel" in c["placed"].values() else r["half_days"]
    days = max(0, ((at or _now()) - cat.get("round_at", 0)) / 86400)
    return cat["round"] * 0.5 ** (days / half)


def _round(c, cat, by):
    """Treats add a little, play takes it off. Only from level 4: the first levels are for the basics."""
    if level_of(c)["n"] < CATALOG["round"]["level"]:
        return
    cat["round"] = round(min(1, max(0, roundness(c, cat) + by)), 3)
    cat["round_at"] = round(_now())


def plump(c, cat):
    """How round it looks: 0, 1 or 2."""
    r = roundness(c, cat)
    return sum(r >= x for x in CATALOG["round"]["plump"])


def _since(cat, full):
    """Seconds after a meal that a cat is this full."""
    hours, _, curve = appetite(cat)
    return (1 - full) ** (1 / curve) * hours * 3600


def _ate(cat, at, portions):
    """A cat had a meal (portions of what it needs) at that moment: it's that much fuller."""
    now = min(1.0, hunger(cat, at) + portions / appetite(cat)[1])
    cat["fed"] = round(at - _since(cat, now))


def _eat(c, dinner=None):
    """Cats eat from the bowl. dinner (the ids at the bowl when she fills it) eat at once; everyone else, while she's
    away, as they get peckish. Who ate. Nothing in the bowl: nobody eats, and they only get hungry."""
    b, ate, now = c["bowl"], [], _now()
    for cat in c["cats"] if dinner else []:
        if cat["id"] in dinner and b["left"] > 0:
            take = min(appetite(cat)[1], b["left"])
            _ate(cat, now, take)
            b["left"] -= take
            ate.append(cat["id"])
    while b["left"] > 0:  # in the order they got peckish
        def peckish_at(cat):
            return max((cat.get("fed") or 0) + _since(cat, CATALOG["peckish"]), b["at"] or 0)
        cat = min(c["cats"], key=peckish_at, default=None)
        if cat is None or peckish_at(cat) > now:
            break
        take = min(appetite(cat)[1], b["left"])
        _ate(cat, peckish_at(cat), take)
        b["left"] -= take
        ate.append(cat["id"])
    if ate and b["left"] <= 0:
        b["empty_at"] = round(now)
    return ate


def _grow(c):
    """Kittens grow up after two weeks (counted from when she first has them here). True if anything changed."""
    changed, now = False, round(_now())
    for cat in c["cats"]:
        if cat.get("build") != "kitten":
            continue
        if not cat.get("kitten_since"):
            cat["kitten_since"] = now; changed = True
        elif now - cat["kitten_since"] >= CATALOG["grow_days"] * 86400:
            cat["build"], cat["grew"] = "regular", now; changed = True
    return changed


def _friends(c):
    """Cats that get on (two lazy ones, a playful one and a curious one...) and have lived together for a few days become
    best friends: one each. True if anything changed."""
    f, now, changed = CATALOG["friends"], _now(), False
    if level_of(c)["n"] < f["level"]:  # from level 3
        return False
    ok = {frozenset(p) for p in f["pairs"]}
    settled = [cat for cat in c["cats"] if not cat.get("friend") and now - cat.get("adopted", now) >= f["days"] * 86400]
    settled.sort(key=lambda cat: cat.get("adopted", 0))
    for a in settled:
        if a.get("friend"):
            continue
        b = next((b for b in settled if b is not a and not b.get("friend")
                  and (a["personality"] == b["personality"] or frozenset((a["personality"], b["personality"])) in ok)), None)
        if b:
            a["friend"], b["friend"] = b["id"], a["id"]
            a["friend_since"] = b["friend_since"] = round(now)
            changed = True
    return changed


def fun_hours(c, cat=None):
    """How long a cat takes to get bored: longer with a cardboard box, the spa, the pigeon loft and the koi pond to
    watch, and for some cats with a wing they love (shy ones and the box corner, playful ones and the garden's
    butterflies...). A second box adds nothing."""
    mine = sum(WINGS[w].get("fun_for", {}).get(cat.get("personality"), 0) for w in c["wings"]) if cat else 0
    return (CATALOG["fun_hours"] + sum(WINGS[w].get("fun_hours", 0) for w in c["wings"])
            + sum(AREAS[a].get("fun_hours", 0) for a in areas(c))
            + sum(ITEMS[i].get("fun_hours", 0) for i in set(c["placed"].values()) if i in ITEMS) + mine)


def _new_thing(c, item):
    """Something new came into the café. A new cardboard box: everyone comes to play in it, and nobody's bored."""
    if item.get("cheers"):
        for cat in c["cats"]:
            cat["played"] = round(_now())


def fun(cat, at=None, hours=None):
    """1 just played with, 0 bored."""
    return _fading(cat.get("played", cat.get("adopted")), hours or CATALOG["fun_hours"], at)


def level(cat):
    """Affection ♥1–♥5."""
    return sum(1 for t in CATALOG["love_levels"] if cat.get("love", 0) >= t)


def _love(cat, n, ups):
    before = level(cat)
    cat["love"] = cat.get("love", 0) + n
    if level(cat) > before:
        ups.append({"id": cat["id"], "name": cat["name"], "level": level(cat),
                    "unlock": CATALOG["love_unlocks"][level(cat) - 1]})


# ---------------------------------------------------------------- for the page
def view():
    with LOCK:
        c = _load()
        if _today(c) | _mischief(c) | _hairball_clock(c) | bool(_eat(c)) | _grow(c) | _friends(c):
            _save(c)
    cats = [dict(cat, full=round(hunger(cat), 3), fun=round(fun(cat, hours=fun_hours(c, cat)), 3), level=level(cat), rarity=rarity(cat),
                 round=round(roundness(c, cat), 3), plump=plump(c, cat))
            for cat in c["cats"]]
    had = set(c["had"]) | {k for cat in c["cats"] for k in album_keys(cat)}
    lv = level_of(c)
    nxt = LEVELS.get(lv["n"] + 1)
    return {"name": c["name"], "gift": c["gift"], "cats": cats, "starters": c["starters"], "owned": c["owned"],
            "placed": c["placed"], "wallpaper": c["wallpaper"], "floor": c["floor"], "cozy": cozy(c),
            "visitors": visitors(c), "seen": c["seen"], "had": sorted(had),
            "level": lv["n"], "wings": c["wings"], "themes": c["themes"], "wing_locks": {w: why for w in WINGS if (why := wing_lock(c, WINGS[w]))},
            "next": nxt and dict(nxt, checklist=checklist(c, nxt)),
            "locks": {i: why for i in ITEMS if (why := locked(c, ITEMS[i]))},
            "bouquet": c["bouquet_day"] != energy.day_key() and lv["n"] >= CATALOG["bouquet"]["level"],
            "capacity": capacity(c), "now": _now(),
            "areas": areas(c), "damage": {s: dict(d, cost=fix_cost(c, s)) for s, d in c["damage"].items()},
            "wear": c["wear"], "mess": c["mess"], "hairball": hairball_due(c), "events": c["events"][-20:], "stuck": c.get("stuck"), "trim": trim_terms(c),
            "bowl": c["bowl"], "bowl_shut": bowl_shut(c) if c["cats"] else None, "fancy_shut": fancy_shut(c), "today": energy.day_key(),
            "catnip": _has_perk(c, "catnip") and c.get("catnip_day") != energy.day_key() and bool(c["cats"]),
            "wish": _has_perk(c, "wish") and _night() and c.get("wish_night") != _night_key() and bool(c["cats"])}


# ---------------------------------------------------------------- what she does
def act(action, body):
    with LOCK:
        c = _load()
        _today(c)  # a page left open overnight sees today's visitors
        _eat(c)  # and what the cats ate from the bowl meanwhile
        receipts.clear(); after.clear()
        body = {k: (None if isinstance(v, (list, dict)) else v) for k, v in body.items()} if isinstance(body, dict) else {}
        if action in ("buy", "place", "build", "level"):  # the wheel may come or go: what's worn off so far stays
            for cat in c["cats"]:
                if cat.get("round"):
                    cat["round"], cat["round_at"] = round(roundness(c, cat), 4), round(_now())
        try:
            out = ACTIONS[action](c, body)
            _save(c)
            for f in after:
                f()
        except BaseException:
            for r in receipts:  # paid for something that didn't happen: give it back
                energy.refund(r)
            raise
        finally:
            receipts.clear(); after.clear()
    return out


def set_name(c, body):
    c["name"] = clean_name(body.get("name"), "your café a name")


def open_gift(c, _body):
    if c["gift"]:
        raise CafeError("The gift box is already open.")
    c["gift"] = True
    after.append(lambda: energy.gift(CATALOG["gift"], "🎁 A welcome gift from the café"))  # once the café has saved it
    return {"gift": CATALOG["gift"]}


def adopt(c, body):
    """She adopts one of the cats waiting at the door on her first visit, or one of today's visitors, and names it."""
    starter = next((s for s in c["starters"] if s["id"] == body.get("id")), None)
    visitor = next((v for v in visitors(c) if v["id"] == body.get("id")), None)
    pick = starter or visitor
    if not pick:
        raise CafeError("That cat has wandered off.")
    if len(c["cats"]) >= capacity(c):
        raise CafeError(f"The café is full: it has room for {capacity(c)} cats. A bigger café level makes room.")
    name = clean_name(body.get("name"), "your cat a name")
    _pay(CATALOG["first_cat_price"] if starter else visitor["price"], f"🐾 Adopted {name}", visitor.get("stars", 0) if visitor else 0)
    now = round(_now())
    cat = {k: v for k, v in pick.items() if k not in ("rarity", "price", "stars", "walk", "lure", "wish", "legend", "regular", "visits")}
    if visitor and visitor.get("regular"):
        c["regulars"] = [r for r in c.get("regulars", []) if r["key"] != visitor["regular"]]
    if visitor:
        cat["id"] = uuid.uuid4().hex[:10]
        c["visitors"]["gone"].append(visitor["id"])
    c["cats"].append(dict(cat, name=name, adopted=now, fed=now, played=now, pets=0, love=0))
    c["had"] = sorted(set(c["had"]) | set(album_keys(cat)))
    if starter:
        c["starters"] = []  # the others wander off
    return {"cat": cat["id"], "visitor": pick["id"] if visitor else None}


def rename_cat(c, body):
    _cat(c, body.get("id"))["name"] = clean_name(body.get("name"), "a name")


def pet(c, body):
    """Free, any time. Up to 3 pets a day warm a cat to her, at least half an hour apart: a cuddle now and then through
    the day, not three taps in a row."""
    cat, ups, day, now, p = _cat(c, body.get("id")), [], energy.day_key(), round(_now()), CATALOG["pets"]
    cat["pets"] = cat.get("pets", 0) + 1
    if cat.get("pet_day") != day:
        cat["pet_day"], cat["pets_today"] = day, 0
    warmed = cat["pets_today"] < p["a_day"] and now - cat.get("pet_warm_at", 0) >= p["gap_minutes"] * 60
    if warmed:
        cat["pets_today"] += 1
        cat["pet_warm_at"] = now
        _love(cat, 1, ups)
    return {"levels": ups, "warmed": warmed}


def pet_all(c, _body):
    """👋 A stroke for every cat (free): a warming pet for each cat that's ready for one."""
    ups, n = [], 0
    for cat in c["cats"]:
        before = cat.get("love", 0)
        ups += pet(c, {"id": cat["id"]})["levels"]
        n += cat.get("love", 0) > before
    return {"levels": ups, "petted": n}


def _game_love(cat, n, ups):
    """The first game of the day (alone or at playtime) warms a cat to her; later ones just cheer it up. So affection
    comes day by day, like pets, and can't be bought in one sitting. True if this one warmed it."""
    day = energy.day_key()
    if cat.get("game_day") == day:
        return False
    cat["game_day"] = day
    _love(cat, n, ups)
    return True


def play(c, body):
    """A game with a cat: fun goes back up, and it likes her more (more with its favourite toy in the café)."""
    cat, ups = _cat(c, body.get("id")), []
    _pay(CATALOG["play_cost"], f"🧶 Played with {cat['name']}")
    cat["played"] = round(_now())
    fav = set(CATALOG["favourite_toys"].get(cat["toy"], [])) & set(c["placed"].values())
    fit = plump(c, cat) > 0  # a well-fed cat loves a good run around: a little more love
    warmed = _game_love(cat, (5 if fav else 3) + fit, ups)
    _round(c, cat, -CATALOG["round"]["play"])
    return {"levels": ups, "favourite": bool(fav) and warmed, "fit": fit and warmed, "warmed": warmed}


def _over(c, item):
    """A wallpaper or floor she picks shows on top of the café's makeover, which keeps its decorations."""
    part = "wallpaper" if item["kind"] == "wallpaper" else "floor"
    if c["themes"]["on"].get("main") and part not in c["themes"]["over"]:
        c["themes"]["over"].append(part)


def buy(c, body):
    item = ITEMS.get(body.get("item"))
    if not item or item["price"] <= 0:
        raise CafeError("That isn't in the shop.")
    why = locked(c, item)
    if why:
        raise CafeError(f"Not yet. {why}.")
    if item["kind"] in ("wallpaper", "floorstyle", "bowl"):
        if c["owned"].get(item["id"]):
            raise CafeError("You already have it.")
    _pay(item["price"], f"🛒 {item['name']}", item.get("stars", 0))
    c["owned"][item["id"]] = c["owned"].get(item["id"], 0) + 1
    if item["kind"] == "bowl":
        return {"slot": None}
    if item["kind"] == "wallpaper":
        c["wallpaper"] = item["id"]
        _over(c, item)
        return {"slot": None}
    if item["kind"] == "floorstyle":
        c["floor"] = item["id"]
        _over(c, item)
        return {"slot": None}
    free = _free_slots(c, item, body.get("area"))
    if free:  # straight into the café, where there's room (in the room she's looking at, if it fits there)
        c["placed"][free[0]] = item["id"]
        _new_thing(c, item)
    return {"slot": free[0] if free else None}


def place(c, body):
    """Put something she owns in a slot, or (item None) take it out. Free."""
    slot, item = body.get("slot"), body.get("item")
    if item in ITEMS and ITEMS[item]["kind"] in ("wallpaper", "floorstyle"):
        if item not in CATALOG["free"].values() and not c["owned"].get(item):
            raise CafeError("Buy it in the shop first.")
        c["wallpaper" if ITEMS[item]["kind"] == "wallpaper" else "floor"] = item
        _over(c, ITEMS[item])
        return
    if slot not in slots(c):
        raise CafeError("There's no such place.")
    hurt = c["damage"].get(slot)
    if hurt and hurt["kind"] != "shreds":
        if c["placed"].get(slot) == item:
            return  # it's already there
        raise CafeError(f"{hurt.get('name', 'A cat')} {DID[hurt['kind']]} it. Put it right first (tap it), then move it.")
    if c["placed"].get(slot) != item:
        c["wear"].pop(slot, None)  # a battered box goes with its box
    if item is None:
        c["placed"].pop(slot, None)
        c["damage"].pop(slot, None)  # the shreds of a box: cleared away
        return
    if item not in ITEMS or not fits(ITEMS[item], CATALOG["slots"][slot]):
        raise CafeError("That goes against a wall." if item in ITEMS and ITEMS[item].get("back") else "That doesn't go there.")
    in_use = sum(1 for s, i in c["placed"].items() if i == item and s != slot)
    if c["owned"].get(item, 0) <= in_use:
        raise CafeError("All of those are already out.")
    c["damage"].pop(slot, None)  # something new over the shreds of a box
    c["placed"][slot] = item


def feed_cost(c, food):
    """A bowl's worth: the first few cats pay, the rest share (more cats shouldn't make the café a chore)."""
    return food["per_cat"] * min(len(c["cats"]), CATALOG["bowl_feeds"])


def playtime(c, _body):
    """🧶 Playtime for everyone: every cat cheers up, and likes her a little more."""
    pt = CATALOG["playtime"]
    if len(c["cats"]) < pt["from_cats"]:
        raise CafeError(f"Playtime for everyone starts at {pt['from_cats']} cats. Play with one from its card.")
    _pay(pt["cost"], "🧶 Playtime for everyone")
    ups = []
    for cat in c["cats"]:
        cat["played"] = round(_now())
        fav = set(CATALOG["favourite_toys"].get(cat["toy"], [])) & set(c["placed"].values())
        pal = any(o["id"] == cat.get("friend") for o in c["cats"])  # best friends love playing together
        fit = plump(c, cat) > 0  # a well-fed cat loves a good run around
        _game_love(cat, pt["love"] + (1 if fav else 0) + (CATALOG["friends"]["love"] if pal else 0) + fit, ups)
        _round(c, cat, -CATALOG["round"]["playtime"])
    return {"levels": ups}


def _treat_love(c, cat, food, ups, bowl=True):
    if food["love"]:
        _love(cat, food["love"] + (3 if cat["food"] == food["id"] else 0) + (1 if bowl and c["owned"].get("goldbowl") else 0), ups)
        _round(c, cat, CATALOG["round"]["bowl" if bowl else "treat"])


def _text(x):
    """A string from the page, or None (a list or a number is nobody's food)."""
    return x if isinstance(x, str) else None


def fancy_shut(c):
    """Nicer food is one special dinner a day: why not now, or None."""
    if c.get("fancy_day") == energy.day_key():
        return "They've had a special dinner today. Kibble until tomorrow, or a treat from a cat's card."
    return None


def bowl_shut(c):
    """Why the bowl can't be filled now, or None. One bowl at a time, and only once someone's peckish: nicer food is a
    nicer dinner, not something to buy again and again."""
    if c["bowl"]["left"] > 0:
        return "There's still food in the bowl. They'll eat it when they're peckish."
    if all(hunger(cat) > CATALOG["peckish"] for cat in c["cats"]):
        return "Nobody's peckish yet. Come back later, or give one of them a treat from its card."
    return None


def feed(c, body):
    """Fill the bowl: a portion for every cat (two for big eaters). Kibble: whoever isn't hungry yet leaves their share
    for later. Nicer food: everyone comes, and loves it."""
    food = MENU.get(_text(body.get("food")) or "kibble")
    if not food:
        raise CafeError("That isn't on the menu.")
    if not c["cats"]:
        raise CafeError("There's nobody to feed yet.")
    b = c["bowl"]
    if why := bowl_shut(c):
        raise CafeError(why)
    if food["love"] and (why := fancy_shut(c)):
        raise CafeError(why)
    _pay(feed_cost(c, food), f"{food['emoji']} {food['name']} for the cats")
    b["left"] = sum(appetite(cat)[1] for cat in c["cats"])
    if "fountain" in c["placed"].values():  # they drink at the fountain: the food goes a little further
        b["left"] += max(1, round(b["left"] * CATALOG["fountain_extra"]))
    b.update(food=food["id"], of=b["left"], at=round(_now()), empty_at=None)
    if food["love"]:
        c["fancy_day"] = energy.day_key()
    ups = []
    for cat in c["cats"]:
        _treat_love(c, cat, food, ups)
    come = {cat["id"] for cat in c["cats"] if food["love"] or hunger(cat) <= CATALOG["dinner"]}
    ate = _eat(c, come)
    return {"levels": ups, "food": food["id"], "ate": ate}


def snacks_today(cat):
    return cat.get("snacks_today", 0) if cat.get("snack_day") == energy.day_key() else 0


def snack_wait(cat):
    """Why this cat can't have a snack now, or None: 2 a day, a couple of hours apart."""
    s = CATALOG["snack"]
    if snacks_today(cat) >= s["a_day"]:
        return f"{cat['name']} has had today's snacks. More tomorrow!"
    left = cat.get("snack_at", 0) + s["gap_minutes"] * 60 - _now()
    if left > 0:
        return f"{cat['name']} had a snack not long ago. Another in {math.ceil(left / 60)} min."
    return None


def snack(c, body):
    """🍪 A little crunchy snack: for one cat (from its card) or everyone (from the cat row). 1 ⚡ a cat (paying for at
    most 4, like the bowl), +1 ♥, twice a day for each cat, a couple of hours apart. It doesn't fill them up."""
    s, day, now = CATALOG["snack"], energy.day_key(), round(_now())
    if level_of(c)["n"] < s["level"]:
        raise CafeError(f"Snacks open at level {s['level']}: {LEVELS[s['level']]['name']}.")
    if body.get("all"):
        if not c["cats"]:
            raise CafeError("There's nobody to give a snack to yet.")
        ready = [cat for cat in c["cats"] if not snack_wait(cat)]
        if not ready:
            raise CafeError("They've all had a snack not long ago. More in a little while!")
        _pay(s["cost"] * min(len(ready), CATALOG["bowl_feeds"]), f"{s['emoji']} {s['name']} for everyone")
    else:
        cat = _cat(c, body.get("id"))
        if why := snack_wait(cat):
            raise CafeError(why)
        ready = [cat]
        _pay(s["cost"], f"{s['emoji']} {s['name']} for {cat['name']}")
    ups = []
    for cat in ready:
        cat["snacks_today"], cat["snack_day"], cat["snack_at"] = snacks_today(cat) + 1, day, now
        _love(cat, s["love"], ups)
        _round(c, cat, s["round"])
    return {"levels": ups, "snacked": [cat["id"] for cat in ready]}


def treat(c, body):
    """🍬 A treat for one cat, from her hand: its favourite food unless she picks another. Fills it up, and it loves it.
    One a day for each cat."""
    cat = _cat(c, body.get("id"))
    food = MENU.get(_text(body.get("food")) or cat["food"])
    if not food or not food["love"]:
        raise CafeError("That isn't a treat.")
    if cat.get("treat_day") == energy.day_key():
        raise CafeError(f"{cat['name']} has had a treat today. Another one tomorrow!")
    cat["treat_day"] = energy.day_key()
    _pay(food["per_cat"], f"{food['emoji']} {food['name']} for {cat['name']}")
    _ate(cat, _now(), appetite(cat)[1])
    ups = []
    _treat_love(c, cat, food, ups, bowl=False)
    return {"levels": ups, "food": food["id"]}


def level_up(c, _body):
    """The next café level, once its checklist is done."""
    nxt = LEVELS.get(level_of(c)["n"] + 1)
    if not nxt:
        raise CafeError("Your café is as famous as a café can be. 🏆")
    todo = [x["text"] for x in checklist(c, nxt) if not x["done"]]
    if todo:
        raise CafeError("Not yet: " + ", ".join(todo).lower() + ".")
    _pay(nxt.get("price", 0), f"⬆ {nxt['name']}", nxt.get("stars", 0))
    c["level"] = nxt["n"]
    if nxt.get("legend"):  # the golden trophy, for the most famous café in town
        c["owned"]["trophy"] = c["owned"].get("trophy", 0) + 1
        c["placed"].setdefault(f"{nxt['area']}-F1", "trophy")
    if nxt.get("area"):  # a new room: things in storage move in
        _move_in(c, {s for s, d in slots(c).items() if d.get("area") == nxt["area"]})
    return {"level": nxt["n"]}


def _move_in(c, new):
    """Things in storage go into new places."""
    for item in [i for i in c["owned"] if i in ITEMS]:
        for s in _free_slots(c, ITEMS[item], new=new)[:max(0, _spare(c, item))]:
            c["placed"][s] = item


def build(c, body):
    """A wing for one of her rooms, from the shop: more places for things, and room for more cats in that room."""
    w = WINGS.get(body.get("wing"))
    if not w:
        raise CafeError("There's no such wing.")
    why = wing_lock(c, w)
    if why:
        raise CafeError("It's built already." if why == "Built" else f"Not yet. {why}.")
    _pay(w["price"], f"🏗 {w['name']}", w.get("stars", 0))
    c["wings"].append(w["id"])
    _move_in(c, {s for s, d in CATALOG["slots"].items() if d.get("wing") == w["id"]})
    return {"wing": w["id"]}


def theme(c, body):
    """A room's look (walls, floor, decorations), bought once with 🌟 and then switched for free. "classic": the room as
    it came (with the wallpaper and floor from the shop, in the café)."""
    area, tid = body.get("area"), body.get("theme")
    if tid in (None, "", "classic"):
        if area == "main":
            c["themes"]["over"] = []
        c["themes"]["on"].pop(area, None)
        return {"theme": None}
    t = THEMES.get(tid)
    if not t:
        raise CafeError("There's no such look.")
    if area and area != t["area"]:
        raise CafeError("That look is for another room.")
    if t["area"] not in areas(c) or t["level"] > level_of(c)["n"]:
        raise CafeError(f"Not yet. Opens at level {t['level']}: {LEVELS[t['level']]['name']}.")
    if tid not in c["themes"]["owned"]:
        _pay(0, f"🎨 {t['name']}", t["stars"])
        c["themes"]["owned"].append(tid)
    c["themes"]["on"][t["area"]] = tid
    if t["area"] == "main":  # a makeover starts with its own walls and floor
        c["themes"]["over"] = []
    return {"theme": tid}


def _has_perk(c, perk):
    return any(WINGS[w].get(perk) for w in c["wings"])


def _night():
    """From 8 in the evening to 6 in the morning, by her clock: when the shooting star comes."""
    h = time.localtime(_now()).tm_hour
    return h >= 20 or h < 6


def _night_key():
    """One night, from evening to morning, as the day it began."""
    return time.strftime("%Y-%m-%d", time.localtime(_now() - 6 * 3600))


def _lure(c, tag, flag="lure"):
    """A rare visitor, straight away: a special breed she hasn't had yet, half the time."""
    day = energy.day_key()
    _today(c)
    rng = random.Random(f"{c['created']}:{day}:{tag}")
    fresh = [b for b in CATALOG["breeds"] if breed_open(c, b) and f"breed:{b['id']}" not in c["had"] and b["tier"] != "uncommon"]
    if fresh and rng.random() < 0.5:
        cat = _breed_visitor(c, rng, f"v{day}-{tag}", rng.choice(fresh))
    else:
        cat = _rare_visitor(c, rng, f"v{day}-{tag}", lambda x: rarity_score(x) >= 3, 30)
    c["visitors"]["cats"].append(dict(cat, **{flag: True}))
    _saw(c, [cat])
    return cat


def catnip(c, _body):
    """The greenhouse grows a sprig of catnip every day: picked, every cat loves her a little more. Free."""
    amount = max([WINGS[w].get("catnip", 0) for w in c["wings"]] or [0])
    if not amount:
        raise CafeError("Catnip grows in the greenhouse. Build it on the terrace first.")
    if c.get("catnip_day") == energy.day_key():
        raise CafeError("You've picked today's catnip. More grows by tomorrow.")
    c["catnip_day"] = energy.day_key()
    ups = []
    for cat in c["cats"]:
        _love(cat, amount, ups)
    return {"love": amount, "levels": ups}


def wish(c, _body):
    """The moon balcony: on clear nights a shooting star. A wish on it brings a rare cat to visit, once a night. Free."""
    if not _has_perk(c, "wish"):
        raise CafeError("Shooting stars are seen from the moon balcony. Build it in the attic first.")
    if not _night():
        raise CafeError("The shooting star comes at night.")
    if c.get("wish_night") == _night_key():
        raise CafeError("You've made tonight's wish. Another star comes tomorrow night.")
    c["wish_night"] = _night_key()
    return {"visitor": _lure(c, f"wish{_night_key()}", flag="wish")["id"]}  # one for each night, not each day


def bouquet(c, _body):
    """1 🌟, once a day: a rare cat comes to visit straight away."""
    b, day = CATALOG["bouquet"], energy.day_key()
    if level_of(c)["n"] < b["level"]:
        raise CafeError(f"The catnip bouquet opens at level {b['level']}.")
    if c["bouquet_day"] == day:
        raise CafeError("There's a bouquet by the door already today. Try again tomorrow.")
    if not c["cats"]:
        raise CafeError("Adopt your first cat first.")
    _pay(0, f"🌿 {b['name']}", b["stars"])
    c["bouquet_day"] = day
    return {"visitor": _lure(c, "lure")["id"]}


def dress(c, body):
    """Buy an outfit for a cat (it's theirs from then on), or put one on or take it off. Free once bought."""
    cat, oid = _cat(c, body.get("id")), body.get("outfit")
    wear = cat.setdefault("wear", {})
    if oid in (None, "") and body.get("on") in OUTFITS_ON:
        wear.pop(body["on"], None)
        return {}
    o = OUTFITS.get(oid)
    if not o:
        raise CafeError("There's no such outfit.")
    bought = False
    if oid not in cat.get("outfits", []):
        if o["level"] > level_of(c)["n"]:
            raise CafeError(f"Not yet. Opens at level {o['level']}: {LEVELS[o['level']]['name']}.")
        _pay(o["price"], f"🎀 {o['name']} for {cat['name']}", o.get("stars", 0))
        cat.setdefault("outfits", []).append(oid)
        bought = True
    if not bought and wear.get(o["on"]) == oid:
        wear.pop(o["on"])  # tapping what it's wearing takes it off
    else:
        wear[o["on"]] = oid
    return {}


OUTFITS_ON = {"head", "neck"}


# ---------------------------------------------------------------- mischief 😼
DID = {"scratch": "scratched", "knock": "knocked over", "crooked": "knocked", "shreds": "shredded"}


def trimmed(cat, at=None):
    return (cat.get("trimmed") or 0) > (_now() if at is None else at)


def _spa(c):
    return "groomstation" in c["placed"].values()


def trim_terms(c):
    m = MISCHIEF
    return {"cost": m["spa_trim"], "days": m["spa_trim_days"]} if _spa(c) else {"cost": m["trim"], "days": m["trim_days"]}


def fix_cost(c, slot):
    """What putting a thing right costs: 1–3 ⚡ to mend a scratch (by how fancy it is), 1 to stand something back up,
    nothing to straighten a picture. A shredded box can only be replaced."""
    d, m = c["damage"].get(slot), MISCHIEF
    if not d:
        return 0
    if d["kind"] == "scratch":
        price = ITEMS[c["placed"][slot]]["price"]
        return next(cost for upto, cost in m["repair"] if price <= upto)
    if d["kind"] == "knock":
        return m["sweep"]
    if d["kind"] == "shreds":
        return ITEMS["box"]["price"]
    if d["kind"] == "lost":
        return 0
    return 0


def _event(c, at, kind, cat, text, **more):
    c["events"] = (c["events"] + [dict(t=round(at), kind=kind, cat=cat["id"], name=cat["name"], text=text, **more)])[-30:]


def _to_fix(c):
    """How many things need putting right (crooked pictures and lost toys are free, so they don't count)."""
    return sum(1 for d in c["damage"].values() if d["kind"] not in ("crooked", "lost")) + len(c["mess"])


def _hairball_clock(c):
    """Sets when the first hairball comes. True if anything changed."""
    if c["hairball_at"] is not None or not c["cats"] or level_of(c)["n"] < MISCHIEF["from_level"]:
        return False
    c["hairball_at"] = _next_hairball()
    return True


def _next_hairball():
    return round(_now() + random.uniform(*MISCHIEF["hairball_days"]) * 86400)


def hairball_due(c):
    """Whether a cat is about to cough up a hairball. It waits until she's looking: the page shows a cat doing it, and
    only then is there something to clean up (see hairball). However long she's away, it's just the one."""
    return bool(c["hairball_at"] is not None and c["hairball_at"] <= _now() and c["cats"]
                and level_of(c)["n"] >= MISCHIEF["from_level"] and _to_fix(c) < MISCHIEF["most_to_fix"])


def _mischief(c):
    """Every 6 to 14 hours a cat may get up to something: more likely when it's bored. While she's away it catches up a
    little (at most a few things), so there's something to put right when she's back. True if anything changed."""
    m, now = MISCHIEF, _now()
    stuck = c.get("stuck")
    if stuck and (now - stuck["t"] > 86400 or stuck["cat"] not in {x["id"] for x in c["cats"]}
                  or not c["placed"].get(stuck["slot"])):
        c["stuck"] = None  # got down on its own in the end
        return True
    if level_of(c)["n"] < m["from_level"] or not c["cats"]:
        return False
    lo, hi = m["every_hours"]
    if c["mischief_at"] is None:
        c["mischief_at"] = round(now + random.uniform(lo, hi) * 3600)
        return True
    if c["mischief_at"] > now:
        return False
    for _ in range(m["catch_up"]):
        if c["mischief_at"] > now:
            break
        _mischief_one(c, c["mischief_at"], random.Random(f"{c['created']}:{c['mischief_at']}"))
        c["mischief_at"] += round(random.uniform(lo, hi) * 3600)
    if c["mischief_at"] <= now:  # away a long time: no more than that
        c["mischief_at"] = round(now + random.uniform(lo, hi) * 3600)
    return True


def _mischief_one(c, at, rng):
    m = MISCHIEF
    cats = c["cats"]
    bored = [cat for cat in cats if fun(cat, at, fun_hours(c, cat)) < 0.35]
    cat = rng.choice(bored) if bored and rng.random() < 0.7 else rng.choice(cats)
    if rng.random() > (m["bored_chance"] if fun(cat, at, fun_hours(c, cat)) < 0.35 else m["chance"]):
        return
    last = next((e.get("slot") for e in reversed(c["events"]) if e.get("slot")), None)
    placed = [(s, i) for s, i in c["placed"].items() if s not in c["damage"] and (s != last or i == "box")]  # not the same thing twice
    has_post = any(i in ("post", "tree") for i in c["placed"].values())
    calm = _to_fix(c) >= m["most_to_fix"]  # enough to put right already: only boxes and crooked pictures for now
    options = []
    if not trimmed(cat, at) and not calm:
        options += [(4, "scratch", s) for s, i in placed if ITEMS[i].get("scratch")]
    options += [(4, "box", s) for s, i in placed if i == "box" and (not calm or c["wear"].get(s, 0) + 1 < m["box_wear"])]
    if not calm:
        options += [(2, "knock", s) for s, i in placed if ITEMS[i].get("knock")]
    options += [(1.5, "crooked", s) for s, i in placed if ITEMS[i].get("crooked")]
    options += [(1.5, "lost", s) for s, i in placed if ITEMS[i]["kind"] == "toy"]  # zoomies: a toy batted under something
    if not c.get("stuck"):
        options += [(1.5, "stuck", s) for s, i in placed if CATALOG["slots"][s]["kind"] == "climb"]
    if not options:
        return
    _w, kind, slot = rng.choices(options, [o[0] for o in options])[0]
    name = ITEMS[c["placed"][slot]]["name"].lower()
    if kind == "scratch" and has_post and rng.random() < 0.5:
        return  # used the scratching post instead, good cat
    if kind == "box":
        c["wear"][slot] = c["wear"].get(slot, 0) + 1
        if c["wear"][slot] >= m["box_wear"]:  # shredded: only a new one will do
            del c["placed"][slot]
            c["wear"].pop(slot)
            c["owned"]["box"] = max(0, c["owned"].get("box", 0) - 1)
            c["damage"][slot] = {"kind": "shreds", "cat": cat["id"], "name": cat["name"], "t": round(at)}
            _event(c, at, "shreds", cat, f"{cat['name']} shredded the cardboard box to bits 📦", slot=slot)
        else:
            _event(c, at, "box", cat, f"{cat['name']} has been scratching the cardboard box", slot=slot)
        return
    if kind == "stuck":  # up on the top of the climbing wall and can't get down: free, she just helps
        c["stuck"] = {"cat": cat["id"], "name": cat["name"], "slot": slot, "t": round(at)}
        _event(c, at, "stuck", cat, f"{cat['name']} is stuck on top of the {name} 😿", slot=slot)
        return
    if kind == "scratch" and c["wear"].get(slot, 0) + 1 < ITEMS[c["placed"][slot]].get("tough", 1):
        c["wear"][slot] = c["wear"].get(slot, 0) + 1  # tough: it takes a few goes before it shows
        return
    c["wear"].pop(slot, None)
    c["damage"][slot] = {"kind": kind, "cat": cat["id"], "name": cat["name"], "t": round(at)}
    text = {"scratch": f"{cat['name']} scratched the {name} 🙀", "knock": f"{cat['name']} knocked the {name} over 🪴",
            "crooked": f"{cat['name']} knocked the {name} crooked",
            "lost": f"{cat['name']} had the zoomies and batted the {name} under the furniture 💨"}[kind]
    _event(c, at, kind, cat, text, slot=slot)


def repair(c, body):
    """Put a scratched, knocked-over or crooked thing right."""
    slot = body.get("slot")
    d = c["damage"].get(slot)
    if not d:
        raise CafeError("There's nothing to fix there.")
    if d["kind"] == "shreds":
        raise CafeError("A shredded box can't be mended. Get a new one.")
    what = ITEMS[c["placed"][slot]]["name"]
    cost = fix_cost(c, slot)
    if cost:
        _pay(cost, {"scratch": f"🔧 Mended the {what.lower()}", "knock": f"🧹 Swept up the {what.lower()}"}[d["kind"]])
    del c["damage"][slot]


def replace_box(c, body):
    """A new box where the old one was shredded."""
    slot = body.get("slot")
    if c["damage"].get(slot, {}).get("kind") != "shreds":
        raise CafeError("There's no shredded box there.")
    _pay(ITEMS["box"]["price"], "🛒 A new cardboard box")
    del c["damage"][slot]
    c["owned"]["box"] = c["owned"].get("box", 0) + 1
    c["placed"][slot] = "box"
    _new_thing(c, ITEMS["box"])


def rescue(c, body):
    """Help a stuck cat down from the top of the climbing wall. Free, and it's very grateful."""
    stuck = c.get("stuck")
    if not stuck:
        raise CafeError("Nobody's stuck. They got down on their own.")
    cat, ups = _cat(c, stuck["cat"]), []
    c["stuck"] = None
    _love(cat, 3, ups)
    return {"levels": ups, "cat": cat["id"]}


def _number(v, lo, hi):
    """A number from the page, kept between two others (or the middle, if it isn't a number)."""
    ok = isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
    return round(min(hi, max(lo, v)) if ok else (lo + hi) / 2)


def hairball(c, body):
    """She has just watched a cat cough one up: it's on the floor now, right there. The next is 2 to 5 days away."""
    if not hairball_due(c):
        raise CafeError("Everyone's tummy is fine.")
    cat = _cat(c, body.get("id"))
    area = body.get("area") if body.get("area") in areas(c) else "main"
    sides = [WINGS[w]["side"] for w in c["wings"] if WINGS[w]["area"] == area]
    mess = {"id": uuid.uuid4().hex[:8], "area": area, "x": _number(body.get("x"), 70 - 400 * ("left" in sides), 730 + 400 * sides.count("right")),
            "y": _number(body.get("y"), 645, 965), "cat": cat["id"], "name": cat["name"], "t": round(_now())}
    c["mess"].append(mess)
    c["hairball_at"] = _next_hairball()
    _event(c, _now(), "hairball", cat, f"{cat['name']} coughed up a hairball 🤢", mess=mess["id"])
    return {"mess_id": mess["id"]}


def clean(c, body):
    mess = next((x for x in c["mess"] if x["id"] == body.get("id")), None)
    if not mess:
        raise CafeError("It's already clean.")
    _pay(MISCHIEF["hairball"], "🧹 Cleaned up a hairball")
    c["mess"].remove(mess)


def trim(c, body):
    """✂ Short nails: that cat leaves the furniture alone for a few days (boxes are fair game)."""
    cat = _cat(c, body.get("id"))
    if trimmed(cat):
        raise CafeError(f"{cat['name']}'s nails are still short.")
    t = trim_terms(c)
    _pay(t["cost"], f"✂ Trimmed {cat['name']}'s nails")
    cat["trimmed"] = round(_now() + t["days"] * 86400)
    return {"days": t["days"]}


ACTIONS = {"name": set_name, "gift": open_gift, "adopt": adopt, "rename": rename_cat, "pet": pet, "play": play,
           "buy": buy, "place": place, "feed": feed, "treat": treat, "snack": snack, "level": level_up, "build": build, "theme": theme, "catnip": catnip, "wish": wish, "bouquet": bouquet, "dress": dress,
           "repair": repair, "replace": replace_box, "hairball": hairball, "clean": clean, "trim": trim, "playtime": playtime, "rescue": rescue, "pet_all": pet_all}
