"""The narrator when it runs on another computer: the app on the NAS, the model on the PC with the GPU (narrator.py).

Used when "narrator_url" is set. Everything about the stories stays here; the PC only gets prompts and sends text back.
While the PC doesn't answer, the narrator counts as resting: she can still read her stories and visit the café.
"""
import hashlib
import http.client
import json
import threading
import time
from urllib.parse import urlparse

from . import llm
from .config import CFG

PROTOCOL = 1      # goes up when the app and narrator.py can no longer talk to each other's older version
CHECK_EVERY = 10  # seconds between looks at whether the PC is there
SILENCE = 20      # the PC says something several times a second while it works: silent this long, it's gone
SAMPLING = ("top_p", "min_p", "repeat_penalty", "dry_multiplier", "banned_phrases")


class NarratorAway(llm.NarratorOff):
    """The PC with the narrator doesn't answer."""


class RemoteBackend(llm.Writer):
    """Does what LlamaBackend does, by asking narrator.py. Every call except count() and check() is made while holding
    GEN_LOCK."""

    remote = True

    def __init__(self):
        self.key = None  # the model that is loaded over there
        self.context_size = int(CFG.get("context_size", 16384))
        self.there = None  # the models the PC has the files of; None until it has answered once
        self.busy = False  # it is working for us: no need to look whether it's there
        self.missed = 0
        self.lock = threading.RLock()  # one look or switch at a time
        self._counts = {}

    @property
    def ctx(self):
        """Not None when a model is loaded, like LlamaBackend's."""
        return self.key

    # ------------------------------------------------ talking to the PC
    def _connect(self, timeout):
        u = urlparse(str(CFG.get("narrator_url")))
        return http.client.HTTPConnection(u.hostname, u.port or 8770, timeout=timeout)

    def _send(self, c, path, body=None):
        c.request("GET" if body is None else "POST", path, None if body is None else json.dumps(body).encode(),
                  {"Authorization": "Bearer " + str(CFG.get("narrator_key") or ""), "Content-Type": "application/json"})
        r = c.getresponse()
        if r.status == 401:
            raise NarratorAway("the narrator's key doesn't match")
        if r.status != 200:
            raise RuntimeError(f"The narrator's computer answered with an error ({r.status}).")
        return r

    def _ask(self, path, body=None, timeout=4):
        """One question with a short answer."""
        c = self._connect(timeout)
        try:
            return json.loads(self._send(c, path, body).read())
        finally:
            c.close()

    def _work(self, path, body, should_stop=lambda: False):
        """Something that takes a while: yields the text it writes. Stopping (or not reading on) closes the connection,
        and that stops the PC too."""
        self.busy = True
        c = self._connect(4)
        try:
            try:
                c.connect()
                c.sock.settimeout(SILENCE)
                r = self._send(c, path, body)
                while True:
                    line = r.readline()
                    if not line.endswith(b"\n"):
                        raise ConnectionError("it stopped in the middle")
                    got = json.loads(line)
                    if should_stop():
                        return
                    if "text" in got:
                        yield got["text"]
                    elif "error" in got:
                        self._take(got["status"])
                        raise (llm.NarratorOff if got.get("off") else RuntimeError)(got["error"])
                    elif got.get("done"):
                        self._take(got["status"])
                        return
            except (OSError, http.client.HTTPException, ValueError) as e:
                self._away("the PC isn't answering")
                raise NarratorAway("The narrator's computer stopped answering. Try again in a moment.") from e
            except NarratorAway as e:
                self._away(str(e))
                raise
        finally:
            c.close()
            self.busy = False

    # ------------------------------------------------ is it there, and what is it doing
    def _take(self, s):
        """What the PC says about itself."""
        if s.get("protocol") != PROTOCOL:
            self._away("the app and the PC have different versions. Restart the narrator on the PC to update it")
            return
        self.missed = 0
        if llm.AWAY[0]:
            llm.AWAY[0] = None
            llm.log("HERE  the narrator's computer is there")
        self.there, self.key, self.context_size = set(s["models"]), s["loaded"], s["context_size"] or self.context_size
        llm.OFF[0] = s["off"]
        llm.MODEL.pop("switching", None)
        llm.MODEL.update(s["model"])

    def _away(self, why):
        if not llm.AWAY[0]:
            llm.log(f"AWAY  the narrator can't be used: {why}")
            llm.AWAY[0] = {"since": round(time.time())}
        llm.AWAY[0] = {"text": why, "since": llm.AWAY[0]["since"], "away": True}
        self.key = None
        llm.MODEL.pop("switching", None)
        llm.MODEL.update(state="away", error=None, name=None, key=None)

    def check(self):
        """Look whether the PC is there. One slow answer isn't enough to call it gone."""
        with self.lock:
            if self.busy:
                return
            try:
                s = self._ask("/status")
            except NarratorAway as e:
                return self._away(str(e))
            except ConnectionRefusedError:
                return self._away("the PC is on, but the narrator isn't running there")
            except (OSError, http.client.HTTPException, ValueError, RuntimeError) as e:
                self.missed += 1
                if self.missed > 1 or self.there is None or not isinstance(e, TimeoutError):
                    self._away("the PC is off, or the narrator isn't running there")
                return
            if not self.busy:  # work that began meanwhile knows better
                try:
                    self._take(s)
                except (KeyError, TypeError, AttributeError):
                    self._away("something else than the narrator answers at that address")

    def watch(self):
        while True:
            time.sleep(2 if self.missed == 1 else CHECK_EVERY)  # one slow answer: look again soon
            try:
                self.check()
            except Exception as e:  # noqa: BLE001  (an answer that makes no sense mustn't end the watch)
                self._away(f"the PC gave a strange answer ({type(e).__name__})")

    def switch(self, off):
        """Tell the PC to rest (off: {"text": why}) or, with None, to be there again. It frees its GPU by itself."""
        with self.lock:
            try:
                self._take(self._ask("/switch", {"off": off}))
            except (OSError, http.client.HTTPException, ValueError) as e:
                self._away("the PC isn't answering")
                raise NarratorAway("The narrator's computer isn't answering.") from e

    # ------------------------------------------------ the model
    def models(self):
        """The models of config.json here that the PC has the files of (all of them until it has said which)."""
        return {k: m for k, m in (CFG.get("models") or {}).items()
                if isinstance(m, dict) and (self.there is None or k in self.there)}

    def use(self, key):
        """Have the PC load this model, unless it's the one that is loaded already."""
        if key == self.key:
            return
        if llm.OFF[0]:
            raise llm.NarratorOff("The narrator is switched off.")
        info = self.models().get(key)
        if not info:
            raise RuntimeError(f"There's no narrator model called {key!r} - check \"models\" in config.json.")
        if self.key is None:
            llm.MODEL.update(state="loading", error=None)
        llm.MODEL["switching"] = info.get("name") or key
        for _ in self._work("/use", {"model": key}):
            pass

    def ready(self):
        if self.key is None:
            self.use(llm.default_model())

    def unload(self):
        """The PC does this by itself, when it's idle or switched off."""

    def _stream(self, prompt, max_tokens, temperature, should_stop, stop, grammar, plain):
        self.ready()
        yield from self._work("/stream", {
            "model": self.key, "prompt": prompt, "max_tokens": max_tokens, "temperature": temperature, "stop": list(stop or []),
            "grammar": grammar, "plain": plain, "sampling": {k: v for k in SAMPLING if (v := llm.setting(k)) is not None}}, should_stop)

    # ------------------------------------------------ counting tokens
    def _hash(self, text):
        return self.key, hashlib.sha1(text.encode("utf-8")).digest()

    def prime(self, texts):
        """Count many texts in one go, so that count() has them ready. If the PC can't, count() estimates."""
        key = self.key
        if not key or llm.AWAY[0]:
            return
        new = list({t for t in texts if self._hash(t) not in self._counts})
        if not new:
            return
        try:
            got = self._ask("/count", {"model": key, "texts": new}, timeout=10)
        except (OSError, http.client.HTTPException, ValueError, RuntimeError):
            return
        if got.get("counts"):
            if len(self._counts) > 20000:
                self._counts = {}
            for t, n in zip(new, got["counts"]):
                self._counts[key, hashlib.sha1(t.encode("utf-8")).digest()] = n

    def count(self, text):
        self.prime([text])
        return self._counts.get(self._hash(text), len(text) // 3 + 1)  # a rough, high estimate while no model is loaded

    # ------------------------------------------------ pictures: not drawn over there
    def can_draw(self):
        return False

    def draw(self, *_a, **_k):
        raise RuntimeError("Pictures can't be drawn here.")
