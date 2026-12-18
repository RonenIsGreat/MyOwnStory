"""Energy ⚡: writing the story costs some, walking earns it.

One wallet for everyone, in data/energy.json. Every day starts with some free energy that doesn't pile up; energy earned
from steps carries over. Spending takes the free energy first. Each day keeps its steps and what was earned and spent,
for her walk history. With "energy": false in the settings nothing costs anything.
"""
import json
import os
import threading
import time

from .config import CFG, DATA_ROOT

PATH = os.path.join(DATA_ROOT, "energy.json")
LOCK = threading.RLock()
LOG_KEEP = 200

COSTS = {"scene_short": 1, "scene_medium": 2, "scene_long": 3, "rewrite": 1, "options": 1, "picture": 3, "card": 2}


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
    per = max(1, setting("energy_steps_per_point", 150))
    usual = setting("energy_bonus_after_steps", 7500)
    steps = min(max(0, int(steps)), setting("energy_daily_step_cap", 30000))
    base = min(steps, usual)
    return base // per + (steps - base) * 2 // per


# ---------------------------------------------------------------- the wallet on disk
def _empty():
    return {"earned": 0, "free": setting("energy_free_daily", 15), "free_day": day_key(), "days": {}, "log": []}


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
def spend(n, what, kind="story"):
    """Take n energy, free energy first. A receipt for refund(), or None when nothing was taken."""
    if not on() or n <= 0:
        return None
    with LOCK:
        w = _load()
        if w["free"] + w["earned"] < n:
            raise NoEnergy(f"Not enough energy: {what} needs {n} ⚡ and you have {w['free'] + w['earned']} ⚡.")
        free = min(w["free"], n)
        w["free"] -= free
        w["earned"] -= n - free
        _day(w, day_key())[kind] += n
        _log(w, -n, what, kind)
        _save(w)
    return {"n": n, "free": free, "day": day_key(), "what": what, "kind": kind}


def refund(receipt):
    """Give back what something cost when it didn't work."""
    if not receipt:
        return
    with LOCK:
        w = _load()
        free = receipt["free"] if receipt["day"] == day_key() else 0  # after midnight the free energy is full anyway
        w["free"] += free
        w["earned"] += receipt["n"] - free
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
        _save(w)
    return {"day": day, "steps": d["steps"], "new_steps": new_steps, "n": n}


def gift(n, what):
    with LOCK:
        w = _load()
        w["earned"] += n
        _day(w, day_key())["gift"] += n
        _log(w, n, what, "gift")
        _save(w)


# ---------------------------------------------------------------- for the page
def view():
    if not on():
        return {"on": False}
    with LOCK:
        w = _load()
    usual = setting("energy_bonus_after_steps", 7500)
    today = w["days"].get(day_key(), {"steps": 0, "walk": 0})
    return {"on": True, "free": w["free"], "earned": w["earned"], "total": w["free"] + w["earned"],
            "free_daily": setting("energy_free_daily", 15), "refill_in": until_midnight(),
            "costs": {k: cost(k) for k in COSTS}, "usual_steps": usual,
            "today": {"steps": today["steps"], "walk": today["walk"]},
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
        elif op == "refill":
            w["free"] = setting("energy_free_daily", 15)
            _log(w, 0, "Test: free energy refilled", "test")
        elif op == "forget_steps":
            for d in w["days"].values():
                d["steps"] = d["walk"] = 0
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
