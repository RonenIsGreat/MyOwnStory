"""The KoboldCpp client, and whose turn it is on the GPU."""
import base64
import hashlib
import json
import secrets
import threading
import time
import traceback
import urllib.request

from .config import CFG

MODEL = {"state": "loading", "error": None, "engine": None, "name": None}
STOP = ["<|im_end|>", "<|im_start|>"]
GEN_LOCK = threading.Lock()  # KoboldCpp runs one generation at a time: scenes take turns
WAITING = [0]                # scenes waiting for the GPU: background work steps aside as soon as it sees one
WAITING_LOCK = threading.Lock()


def chatml(role, content):
    return f"<|im_start|>{role}\n{content}<|im_end|>\n"


def wanted():
    """True when a scene (or something else she asked for) waits for the GPU: background work must stop."""
    return WAITING[0] > 0


def gpu_first(fn):
    """Run fn() on the GPU ahead of background upkeep (which steps aside)."""
    with WAITING_LOCK:
        WAITING[0] += 1
    try:
        GEN_LOCK.acquire()
    finally:
        with WAITING_LOCK:
            WAITING[0] -= 1
    try:
        return fn()
    finally:
        GEN_LOCK.release()


class KoboldBackend:
    """Uses a running KoboldCpp app (default http://localhost:5001) over its HTTP API."""

    def __init__(self):
        self.url = CFG.get("koboldcpp_url", "http://localhost:5001").rstrip("/")
        # Pictures come from the same KoboldCpp unless another one (with only an image model) is set.
        self.img_url = (CFG.get("image_url") or self.url).rstrip("/")
        self.context_size = CFG.get("context_size", 16384)  # match KoboldCpp's --contextsize
        self._counts = {}

    def _req(self, path, body=None, timeout=30, base=None):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request((base or self.url) + path, data=data, headers={"Content-Type": "application/json"})
        return urllib.request.urlopen(req, timeout=timeout)

    def _json(self, path, body=None, timeout=30, base=None):
        with self._req(path, body, timeout, base) as r:
            return json.loads(r.read())

    def load(self):
        print(f"Connecting to KoboldCpp at {self.url} ...", flush=True)
        while True:
            try:
                name = self._json("/api/v1/model", timeout=5)["result"]
                break
            except Exception as e:  # noqa: BLE001
                MODEL["error"] = f"Can't reach KoboldCpp at {self.url} - is it running? ({e.__class__.__name__})"
                time.sleep(5)
        MODEL["error"] = None
        try:  # never ask for more context than KoboldCpp was started with
            self.context_size = min(self.context_size, int(self._json("/api/extra/true_max_context_length")["value"]))
        except Exception:  # noqa: BLE001
            pass
        MODEL["name"] = name.split("/")[-1]
        MODEL["engine"] = f"KoboldCpp ({self.url}), context {self.context_size}"
        print(f"Connected to KoboldCpp: {MODEL['name']}, context {self.context_size} tokens", flush=True)

    def count(self, text):
        key = hashlib.sha1(text.encode("utf-8")).hexdigest()
        if key not in self._counts:
            try:
                self._counts[key] = int(self._json("/api/extra/tokencount", {"prompt": text})["value"])
            except Exception:  # noqa: BLE001
                return len(text) // 3 + 1  # rough estimate if KoboldCpp can't count
            if len(self._counts) > 5000:
                self._counts = {key: self._counts[key]}
        return self._counts[key]

    def _body(self, prompt, max_tokens, temperature, genkey, stop=None, grammar=None, plain=False):
        """plain: for notes and questions. No creativity and no repetition penalties, which would garble names."""
        body = {"prompt": prompt, "max_length": max_tokens, "max_context_length": self.context_size,
                "temperature": temperature, "top_p": 1 if plain else CFG.get("top_p", 1), "top_k": 0,
                "min_p": 0.1 if plain else CFG.get("min_p", 0.1),
                "rep_pen": 1 if plain else CFG.get("repeat_penalty", 1), "rep_pen_range": 1024,
                "stop_sequence": STOP + (stop or []), "trim_stop": True, "genkey": genkey}
        if not plain and CFG.get("dry_multiplier", 0.3):
            # DRY: penalizes repeating sequences from earlier in the story
            body.update(dry_multiplier=CFG.get("dry_multiplier", 0.3), dry_base=1.75, dry_allowed_length=4,
                        dry_penalty_last_n=4096, dry_sequence_breakers=["\n", ":", "\"", "*"])
        if not plain and CFG.get("banned_phrases"):
            body["banned_strings"] = CFG["banned_phrases"]  # KoboldCpp backs up and writes something else
        if grammar:
            body["grammar"] = grammar
        return body

    def stream(self, prompt, max_tokens, temperature, should_stop=lambda: False, stop=None, grammar=None, plain=False):
        genkey = "KCPP" + secrets.token_hex(4)
        resp = self._req("/api/extra/generate/stream",
                         self._body(prompt, max_tokens, temperature, genkey, stop, grammar, plain), timeout=600)
        done = False
        try:
            for line in resp:
                if should_stop():
                    return
                if line.startswith(b"data:"):
                    ev = json.loads(line[5:])
                    if ev.get("token"):
                        yield ev["token"]
                    if ev.get("finish_reason") not in (None, ""):
                        done = True
                        return
            done = True
        finally:
            if not done:  # interrupted, or the caller has read enough: free the GPU
                try:
                    self._json("/api/extra/abort", {"genkey": genkey}, timeout=5)
                except Exception:  # noqa: BLE001
                    pass
            resp.close()

    def note(self, prompt, max_tokens, should_stop=lambda: False, stop=None, grammar=None, temperature=0.1):
        """A short, factual answer. Returns None if it was interrupted."""
        out = "".join(self.stream(prompt, max_tokens, temperature, should_stop, stop, grammar, plain=True))
        return None if should_stop() else out.strip()

    def can_draw(self):
        """Does KoboldCpp have an image model loaded? Checked at most once a minute."""
        now = time.time()
        if now - getattr(self, "_draw_at", 0) > 60:
            self._draw_at = now
            try:
                self._draw = bool(self._json("/api/extra/version", timeout=5, base=self.img_url).get("txt2img"))
            except Exception:  # noqa: BLE001
                self._draw = False
        return self._draw

    def draw(self, prompt, negative, width=None, height=None):
        """One picture from KoboldCpp's image model (A1111-compatible API). Returns image bytes."""
        size = int(CFG.get("portrait_size", 768))
        body = {"prompt": prompt, "negative_prompt": negative, "width": width or size, "height": height or size,
                "steps": int(CFG.get("portrait_steps", 6)), "cfg_scale": float(CFG.get("portrait_cfg", 2)),
                "sampler_name": CFG.get("portrait_sampler", "Euler a"), "seed": -1}
        out = self._json("/sdapi/v1/txt2img", body, timeout=600, base=self.img_url)
        return base64.b64decode(out["images"][0].split(",")[-1])


BACKEND = KoboldBackend()


def load_model():
    try:
        BACKEND.load()
        MODEL["state"] = "ready"
    except Exception as e:  # noqa: BLE001
        MODEL["state"] = "error"
        MODEL["error"] = str(e)
        traceback.print_exc()
