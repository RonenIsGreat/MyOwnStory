"""Energy ⚡: writing the story costs some, walking earns it.

One wallet for everyone, in data/energy.json. Every day starts with some free energy that doesn't pile up; energy earned
from steps carries over. Spending takes the free energy first. Each day keeps its steps and what was earned and spent,
for her walk history. With "energy": false in the settings nothing costs anything.
"""
import json
import os
import re
import secrets
import threading
import time

from .config import CFG, DATA_ROOT

PATH = os.path.join(DATA_ROOT, "energy.json")
LOCK = threading.RLock()
LOG_KEEP = 200

COSTS = {"scene_short": 1, "scene_medium": 1, "scene_long": 1, "rewrite": 1, "options": 1, "picture": 3, "card": 2}


class NoEnergy(Exception):
    """Not enough energy for what she asked."""


def _now():
    return time.time()  # tests move the clock


def on():
    return bool(CFG.get("energy", True))


def setting(key, default):
    return int(CFG.get(key, default))


def cost(key):
    return int({**COSTS, **(CFG.get("energy_costs") or {})}.get(key, 0))


def day_key(t=None):
    return time.strftime("%Y-%m-%d", time.localtime(_now() if t is None else t))


def yesterday():
    return day_key(_now() - 86400)


def until_midnight():
    lt = time.localtime(_now())
    return 86400 - (lt.tm_hour * 3600 + lt.tm_min * 60 + lt.tm_sec)


# ---------------------------------------------------------------- steps
def walk_points(steps):
    """Energy for a day's steps: her usual steps at the normal rate, every step beyond them counts double."""
    per = max(1, setting("energy_steps_per_point", 100))
    usual = setting("energy_bonus_after_steps", 7500)
    steps = min(max(0, int(steps)), setting("energy_daily_step_cap", 30000))
    base = min(steps, usual)
    return base // per + (steps - base) * 2 // per


# ---------------------------------------------------------------- the wallet on disk
def _empty():
    return {"earned": 0, "free": setting("energy_free_daily", 15), "free_day": day_key(), "days": {}, "log": [], "stars": 0}


def star_steps():
    """A day with this many steps earns a 🌟."""
    return setting("energy_star_steps", 10000)


def _load():
    try:
        with open(PATH, encoding="utf-8") as f:
            w = {**_empty(), **json.load(f)}
    except (OSError, ValueError):
        w = _empty()
    if w["free_day"] != day_key():  # a new day: the free energy is full again
        w["free"], w["free_day"] = setting("energy_free_daily", 15), day_key()
    return w


def _save(w):
    tmp = PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(w, f, ensure_ascii=False, indent=1)
    os.replace(tmp, PATH)


def _day(w, key):
    return w["days"].setdefault(key, {"steps": 0, "walk": 0, "story": 0, "cafe": 0, "gift": 0, "charges": []})


def _log(w, n, what, kind):
    w["log"] = (w["log"] + [{"t": round(_now()), "n": n, "what": what, "kind": kind}])[-LOG_KEEP:]


# ---------------------------------------------------------------- spending
def spend(n, what, kind="story", stars=0):
    """Take n energy (free energy first) and any stars. A receipt for refund(), or None when nothing was taken."""
    if not on() or (n <= 0 and stars <= 0):
        return None
    n = max(0, n)
    with LOCK:
        w = _load()
        if w["free"] + w["earned"] < n:
            raise NoEnergy(f"Not enough energy: {what} needs {n} ⚡ and you have {w['free'] + w['earned']} ⚡.")
        if w["stars"] < stars:
            raise NoEnergy(f"Not enough stars: {what} needs {stars} 🌟 and you have {w['stars']} 🌟. "
                           f"Every {star_steps():,}-step day brings one.")
        free = min(w["free"], n)
        w["free"] -= free
        w["earned"] -= n - free
        w["stars"] -= stars
        _day(w, day_key())[kind] += n
        _log(w, -n, what + (f" ({stars} 🌟)" if stars else ""), kind)
        _save(w)
    return {"n": n, "free": free, "day": day_key(), "what": what, "kind": kind, "stars": stars}


def refund(receipt):
    """Give back what something cost when it didn't work."""
    if not receipt:
        return
    with LOCK:
        w = _load()
        free = receipt["free"] if receipt["day"] == day_key() else 0  # after midnight the free energy is full anyway
        w["free"] += free
        w["earned"] += receipt["n"] - free
        w["stars"] += receipt.get("stars", 0)
        day = _day(w, receipt["day"])
        day[receipt["kind"]] = max(0, day[receipt["kind"]] - receipt["n"])
        _log(w, receipt["n"], "Given back: " + receipt["what"], "refund")
        _save(w)


# ---------------------------------------------------------------- earning
def add_steps(day, steps, how="phone"):
    """A day's step count from her phone (today or yesterday). Only steps not paid for before earn energy."""
    if day not in (day_key(), yesterday()):
        raise ValueError("Only today's and yesterday's steps count.")
    steps = max(0, int(steps))
    with LOCK:
        w = _load()
        d = _day(w, day)
        new_steps = max(0, steps - d["steps"])
        d["steps"] = max(d["steps"], steps)
        n = max(0, walk_points(d["steps"]) - d["walk"])
        d["walk"] += n
        w["earned"] += n
        d["charges"].append({"t": round(_now()), "steps": d["steps"], "n": n, "how": how})
        if n:
            _log(w, n, f"{new_steps:,} steps" + (" yesterday" if day != day_key() else ""), "walk")
        star = d["steps"] >= star_steps() and not d.get("star")
        if star:  # a 10,000-step day: one star, once
            d["star"] = 1
            w["stars"] += 1
            _log(w, 0, f"🌟 A {star_steps():,}-step day" + (" (yesterday)" if day != day_key() else ""), "star")
        _save(w)
    return {"day": day, "steps": d["steps"], "new_steps": new_steps, "n": n, "star": star}


def gift(n, what):
    with LOCK:
        w = _load()
        w["earned"] += n
        _day(w, day_key())["gift"] += n
        _log(w, n, what, "gift")
        _save(w)


# ---------------------------------------------------------------- charging from her iPhone
# The ⚡ Charge up button asks for a one-time code and hands her Shortcut the address to send her steps to, with the code
# in it. So the Shortcut needs no password, and it can't add energy on its own: only right after she taps the button.
CODES = {}
CODE_LIFE = 300


def new_code():
    with LOCK:
        now = _now()
        for c in [c for c, t in CODES.items() if t < now]:
            del CODES[c]
        code = secrets.token_urlsafe(18)
        CODES[code] = now + CODE_LIFE
    return code


def use_code(code):
    with LOCK:
        return CODES.pop(code, 0) >= _now()


def step_count(v):
    """Steps as the Shortcut sends them: a number, or text like "6,420" or "6420.0". None if there is none."""
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, (int, float)):
        return max(0, int(v))
    m = re.match(r"\s*([\d,. ]+)", str(v))
    digits = re.sub(r"[^\d]", "", re.split(r"[.](?=\d{1,2}\s*$)", m.group(1))[0]) if m else ""
    return int(digits) if digits else None


def sync(body):
    """Her steps from the Shortcut: {"today": 6420, "yesterday": 8211} (yesterday may be missing). The text she sees."""
    got = {key: step_count(body.get(name)) for name, key in (("yesterday", yesterday()), ("today", day_key()))}
    if got[day_key()] is None:
        raise ValueError("no number arrived. In the Shortcut, the URL must be Shortcut Input followed by Statistics Result.")
    n = new = stars = 0
    for day, steps in got.items():
        if steps is not None:
            r = add_steps(day, steps)
            n, new, stars = n + r["n"], new + r["new_steps"], stars + r["star"]
    v = view()
    usual, steps = v["usual_steps"], v["today"]["steps"]
    more = "Every step counts double now!" if steps >= usual else f"{usual - steps:,} more steps until they count double."
    if steps < v["star_steps"] and steps >= usual:
        more += f" {v['star_steps'] - steps:,} more for today's 🌟."
    if stars:
        more = f"🌟 +{stars} star for {v['star_steps']:,} steps! " + more
    if n:
        return f"+{n} ⚡ from {new:,} new steps. You have {v['total']} ⚡. {more}"
    if new:
        return f"{new:,} new steps: a few more for the next ⚡. You have {v['total']} ⚡. {more}"
    return f"No new steps since last time. You have {v['total']} ⚡. {more}"


# ---------------------------------------------------------------- her walks, day by day
def history():
    with LOCK:
        w = _load()
    usual, per = setting("energy_bonus_after_steps", 7500), max(1, setting("energy_steps_per_point", 100))
    days = []
    for key in sorted(w["days"], reverse=True):
        d = w["days"][key]
        base = min(min(d["steps"], usual) // per, d["walk"])
        days.append({"day": key, "steps": d["steps"], "counted": bool(d["charges"]), "walk": d["walk"], "usual": base,
                     "star": bool(d.get("star")),
                     "double": d["walk"] - base, "story": d["story"], "cafe": d["cafe"], "gift": d["gift"],
                     "charges": d["charges"][-20:][::-1]})
    by_day = {d["day"]: d for d in days}

    def steps_in(first, last):  # days ago, both included
        return sum(by_day.get(day_key(_now() - i * 86400), {}).get("steps", 0) for i in range(first, last + 1))

    def walk_in(first, last):
        return sum(by_day.get(day_key(_now() - i * 86400), {}).get("walk", 0) for i in range(first, last + 1))

    streak, i = 0, 0 if by_day.get(day_key(), {}).get("steps", 0) >= usual else 1  # today may still be going
    while by_day.get(day_key(_now() - i * 86400), {}).get("steps", 0) >= usual:
        streak, i = streak + 1, i + 1
    best = max(days, key=lambda d: d["steps"], default=None)
    return {"days": days, "today": day_key(), "usual": usual,
            "week": {"steps": steps_in(0, 6), "before": steps_in(7, 13), "walk": walk_in(0, 6)},
            "best": {"day": best["day"], "steps": best["steps"]} if best and best["steps"] else None,
            "streak": streak, "total_walk": sum(d["walk"] for d in days), "stars_ever": sum(d["star"] for d in days),
            "star_steps": star_steps()}


# ---------------------------------------------------------------- for the page
def shortcut_link():
    """The ready-made Shortcut, shared from an iPhone (Share → Copy iCloud Link), if it's in the settings."""
    link = str(CFG.get("shortcut_link") or "").strip()
    return link if link.startswith("https://www.icloud.com/shortcuts/") else ""


def view():
    if not on():
        return {"on": False}
    with LOCK:
        w = _load()
    usual = setting("energy_bonus_after_steps", 7500)
    today = w["days"].get(day_key(), {"steps": 0, "walk": 0})
    return {"on": True, "free": w["free"], "earned": w["earned"], "total": w["free"] + w["earned"],
            "stars": w["stars"], "star_steps": star_steps(), "star_today": bool(today.get("star")),
            "free_daily": setting("energy_free_daily", 15), "refill_in": until_midnight(),
            "costs": {k: cost(k) for k in COSTS}, "usual_steps": usual,
            "today": {"steps": today["steps"], "walk": today["walk"]}, "shortcut_link": shortcut_link(),
            "log": w["log"][-30:][::-1]}


# ---------------------------------------------------------------- the test panel (only on the PC)
def test_op(body):
    op = body.get("op")
    with LOCK:
        w = _load()
        if op in ("set", "add"):
            n = int(body.get("n", 0))
            total = max(0, n if op == "set" else w["free"] + w["earned"] + n)
            w["free"] = min(w["free"], total)
            w["earned"] = total - w["free"]
            _log(w, 0, f"Test: energy set to {total}", "test")
        elif op == "stars":
            w["stars"] = max(0, int(body.get("n", 0)))
            _log(w, 0, f"Test: stars set to {w['stars']}", "test")
        elif op == "refill":
            w["free"] = setting("energy_free_daily", 15)
            _log(w, 0, "Test: free energy refilled", "test")
        elif op == "forget_steps":
            for d in w["days"].values():
                d["steps"] = d["walk"] = d["star"] = 0
            _log(w, 0, "Test: paid-out steps forgotten", "test")
        elif op == "reset":
            w = _empty()
        elif op == "walk":
            _save(w)
            day = yesterday() if body.get("day") == "yesterday" else day_key()
            return add_steps(day, int(body.get("steps", 0)), "test")
        else:
            raise ValueError("Unknown test action.")
        _save(w)
    return None
