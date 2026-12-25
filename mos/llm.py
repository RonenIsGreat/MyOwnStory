"""The narrator's model, run right here with llama-cpp-python (no KoboldCpp), and whose turn it is on the GPU.
With "narrator_url" in the settings the model runs on another computer instead (see remote.py).

Each story can have its own model (the "models" in config.json). Only one fits on the GPU, so going to a story with
another model loads that one first (a few seconds). The model keeps two caches in one block of GPU memory: one usually
holds the story, the other the small questions asked in the background, so going back to the story doesn't mean
reading it all again.

Nothing is loaded at start: the model loads when she opens a story (or something needs it) and leaves the GPU again
after "idle_unload_minutes" with nothing to do.
"""
import base64
import bisect
import contextlib
import ctypes
import glob
import hashlib
import json
import os
import random
import sys
import threading
import time
import traceback
import urllib.request

from .config import CFG

MODEL = {"state": "asleep", "error": None, "engine": None, "name": None, "key": None}  # asleep: nothing loaded
LAST_USED = [time.time()]    # when the model last did something: it leaves the GPU after idle_unload_minutes
STOP = ["<|im_end|>", "<|im_start|>"]
GEN_LOCK = threading.Lock()  # one generation at a time: scenes take turns
WAITING = [0]                # scenes waiting for the GPU: background work steps aside as soon as it sees one
WAITING_LOCK = threading.Lock()
DRY_BREAKERS = ["\n", ":", "\"", "*"]


def chatml(role, content):
    return f"<|im_start|>{role}\n{content}<|im_end|>\n"


def wanted():
    """True when a scene (or something else she asked for) waits for the GPU: background work must stop."""
    return WAITING[0] > 0


# ---------------------------------------------------------------- off: the admin can switch the narrator off
# (to play a game, say): the model leaves the GPU and nothing loads it again until it is switched back on. She sees
# why on the page and can still read and visit the café. Not saved: the app always starts with the narrator on.
OFF = [None]  # None while on, else {"text": why, "since": when}
AWAY = [None]  # the same (with "away"), while the narrator runs on another computer and that one doesn't answer


class NarratorOff(RuntimeError):
    pass


def narrator_off():
    """Why there's no narrator now, or None."""
    return OFF[0] or AWAY[0]


def look_again():
    """She wants to write, and last time the narrator's computer didn't answer: maybe it does now."""
    if AWAY[0]:
        BACKEND.check()


def turn_off(text=""):
    """Switch the narrator off now; the model leaves the GPU as soon as what is running there steps aside."""
    off = {"text": str(text or "").strip()[:120], "since": round(time.time())}
    if BACKEND.remote:  # that computer frees its own GPU
        BACKEND.switch(off)
        return
    OFF[0] = off
    MODEL.update(state="off", error=None)
    log("OFF   narrator switched off" + (f": {OFF[0]['text']}" if OFF[0]["text"] else ""))

    def free_gpu():
        gpu_first(lambda: OFF[0] and BACKEND.unload())  # not if it was switched on again meanwhile
        if OFF[0]:
            log("OFF   the model has left the GPU")
    threading.Thread(target=free_gpu, daemon=True).start()


def turn_on():
    """Switch it back on. The model loads again when a story is opened."""
    if not OFF[0]:
        return
    if BACKEND.remote:
        BACKEND.switch(None)
        return
    OFF[0] = None
    MODEL.update(state="ready" if BACKEND.ctx is not None else "asleep", error=None)
    log("ON    narrator switched on")


def log(text):
    """A line in the console window, with the time: so you can see when the model is busy."""
    with contextlib.suppress(Exception):  # a console that can't show a character mustn't stop the story
        print(time.strftime("[%H:%M:%S] ") + text, flush=True)


def gpu_first(fn, model=None):
    """Run fn() on the GPU ahead of background upkeep (which steps aside), with that model loaded if one is given."""
    with WAITING_LOCK:
        WAITING[0] += 1
    try:
        GEN_LOCK.acquire()
    finally:
        with WAITING_LOCK:
            WAITING[0] -= 1
    try:
        if model:
            BACKEND.use(model)
        return fn()
    finally:
        LAST_USED[0] = time.time()
        GEN_LOCK.release()


# ---------------------------------------------------------------- loading when needed, leaving when idle
def warm(key):
    """She opened a story: load its model in the background, so the first scene doesn't wait for it. Only when no
    model is on the GPU: if another one is, the next scene switches (as it always has)."""
    if narrator_off() or BACKEND.ctx is not None or GEN_LOCK.locked() or key not in models():
        return

    def load():
        try:
            gpu_first(lambda: BACKEND.ctx is None and BACKEND.use(key))
        except NarratorOff:
            pass
        except Exception:  # noqa: BLE001  (use() has put the error in MODEL for the page)
            traceback.print_exc()
    threading.Thread(target=load, daemon=True).start()


def idle_minutes():
    return float(CFG.get("idle_unload_minutes", 30) or 0)


def unload_if_idle():
    """Free the GPU when the model has had nothing to do for idle_unload_minutes (0: never). True if it left."""
    mins = idle_minutes()
    idle = lambda: BACKEND.ctx is not None and time.time() - LAST_USED[0] >= mins * 60  # noqa: E731
    if mins <= 0 or not idle() or not GEN_LOCK.acquire(blocking=False):  # busy: try again later
        return False
    try:
        if not idle():
            return False
        name = MODEL["name"]
        BACKEND.unload()
        if not OFF[0]:
            MODEL.update(state="asleep", error=None, name=None, key=None)
        log(f"IDLE  {name} left the GPU after {mins:g} minutes with nothing to do")
        return True
    finally:
        GEN_LOCK.release()


def watch_idle():
    """Runs in the background for as long as the app does."""
    while True:
        time.sleep(30)
        with contextlib.suppress(Exception):
            unload_if_idle()


# ---------------------------------------------------------------- which model
def models():
    """The models she can choose from, {key: entry from config.json}, only those whose file is there."""
    if BACKEND.remote:
        return BACKEND.models()
    return {k: m for k, m in (CFG.get("models") or {}).items()
            if isinstance(m, dict) and os.path.isfile(str(m.get("file", "")))}


def default_model():
    ms = models()
    return CFG.get("model") if CFG.get("model") in ms else next(iter(ms), None)


def model_of(story):
    """The model a story is written with: her choice for it, or the default."""
    key = ((story or {}).get("setup") or {}).get("model")
    return key if key in models() else default_model()


def model_list():
    """For the page: what each model is called and what to expect from it."""
    return [{"key": k, "name": m.get("name") or k, "about": m.get("about", ""), "expect": m.get("expect", []),
             "default": k == default_model()} for k, m in models().items()]


def setting(key, default=None):
    """A setting from the loaded model's own entry in "models", else from the config. (narrator.py: as the app sent it.)"""
    if key in BACKEND.sampling:
        return BACKEND.sampling[key]
    own = (CFG.get("models") or {}).get(BACKEND.key) or {}
    return own[key] if key in own else CFG.get(key, default)


# ---------------------------------------------------------------- text helpers (no model needed)
def held_back(text, strings):
    """How many characters at the end of text could still become one of strings (compared in lower case)."""
    low = text.lower()
    best = 0
    for s in strings:
        for n in range(min(len(s), len(low)), best, -1):
            if s.startswith(low[-n:]):
                best = n
                break
    return best


def first_hit(text, strings, start):
    """(position, string) of the earliest of strings in text at or after start, compared in lower case, or None."""
    low = text.lower()
    hits = [(i, s) for s in strings if (i := low.find(s, start)) >= 0]
    return min(hits) if hits else None


def common_prefix(a, b):
    n = min(len(a), len(b))
    i = 0
    while i < n and a[i] == b[i]:
        i += 1
    return i


def _cuda_dlls():
    """Let Windows find the CUDA runtime that pip put in the venv (the nvidia-* packages)."""
    dirs = glob.glob(os.path.join(sys.prefix, "Lib", "site-packages", "nvidia", "*", "bin"))
    os.environ["PATH"] = os.pathsep.join(dirs + [os.environ.get("PATH", "")])
    for d in dirs:
        try:
            os.add_dll_directory(d)
        except (OSError, AttributeError):
            pass


# ---------------------------------------------------------------- the model
class Writer:
    """What writing looks like to the rest of the app, wherever the model runs: a subclass has _stream()."""

    remote = False
    sampling = {}  # settings that go before the config's (see setting)

    def stream(self, prompt, max_tokens, temperature, should_stop=lambda: False, stop=None, grammar=None, plain=False,
               what=None):
        """Yields the text as it is written. plain: for notes and questions, with no creativity and no repetition
        penalties, which would garble names. Banned phrases are never written: the model backs up and writes something
        else, so the text is given out only once it can't turn into one any more. what: printed in the console when the
        model starts and finishes (none for the many small memory questions: memory prints its own lines)."""
        if not what:
            yield from self._stream(prompt, max_tokens, temperature, should_stop, stop, grammar, plain)
            return
        log(f"START {what} ({self.key})")
        t0, n, done = time.time(), 0, False
        try:
            for piece in self._stream(prompt, max_tokens, temperature, should_stop, stop, grammar, plain):
                n += len(piece)
                yield piece
            done = not should_stop()
        except GeneratorExit:  # the caller had enough text
            done = not should_stop()
            raise
        finally:
            log(f"{'DONE ' if done else 'STOP '} {what} in {time.time() - t0:.1f}s ({n:,} characters)")

    def note(self, prompt, max_tokens, should_stop=lambda: False, stop=None, grammar=None, temperature=0.1, what=None):
        """A short, factual answer. Returns None if it was interrupted."""
        out = "".join(self.stream(prompt, max_tokens, temperature, should_stop, stop, grammar, plain=True, what=what))
        return None if should_stop() else out.strip()

    def prime(self, texts):
        """These texts are about to be counted, one by one."""


class LlamaBackend(Writer):
    """A GGUF model loaded with llama.cpp. Every call except count() is made while holding GEN_LOCK."""

    SLOTS = 2

    def __init__(self):
        self.key = None
        self.model = self.ctx = None
        self.context_size = int(CFG.get("context_size", 16384))
        self.lock = threading.RLock()  # count() may run outside GEN_LOCK: never while the model is swapped
        self.cache = [[] for _ in range(self.SLOTS)]  # the tokens each cache holds
        self._counts = {}
        self._pieces = {}
        self._draw, self._draw_at = False, 0

    # ------------------------------------------------ loading
    def lib(self):
        if "llama_cpp" not in sys.modules:
            _cuda_dlls()
        import llama_cpp
        from llama_cpp import _logger
        _logger.set_verbose(False)  # only errors from llama.cpp in the console
        return llama_cpp

    def use(self, key):
        """Load model key from config.json's "models", unless it's the one loaded already."""
        if key == self.key and self.ctx is not None:
            return
        if OFF[0]:
            raise NarratorOff("The narrator is switched off.")
        info = models().get(key)
        if not info:
            raise RuntimeError(f"There's no narrator model called {key!r} - check \"models\" in config.json.")
        name = info.get("name") or key
        if self.ctx is None:
            MODEL.update(state="loading", error=None)  # before the import: the first one takes a few seconds
        try:
            llama_cpp = self.lib()
        except Exception as e:
            MODEL.update(state="error", error=str(e))
            raise
        from llama_cpp._internals import LlamaContext, LlamaModel
        print(f"Loading {name} ({info['file']}) ...", flush=True)
        MODEL["switching"] = name
        started = time.time()
        with self.lock:
            self.unload()
            try:
                mp = llama_cpp.llama_model_default_params()
                mp.n_gpu_layers = int(CFG.get("gpu_layers", 999))
                model = LlamaModel(path_model=info["file"], params=mp, verbose=False)
                cp = llama_cpp.llama_context_default_params()
                cp.n_ctx = min(int(CFG.get("context_size", 16384)), model.n_ctx_train())
                cp.n_batch = cp.n_ubatch = int(CFG.get("batch_size", 512))
                cp.n_seq_max = self.SLOTS
                cp.kv_unified = True  # both caches share one block of memory as big as the context
                cp.flash_attn_type = (llama_cpp.LLAMA_FLASH_ATTN_TYPE_ENABLED if CFG.get("flash_attention", True)
                                      else llama_cpp.LLAMA_FLASH_ATTN_TYPE_DISABLED)
                cp.n_threads = cp.n_threads_batch = max(1, (os.cpu_count() or 4) // 2)
                cp.no_perf = True
                ctx = LlamaContext(model=model, params=cp, verbose=False)
            except Exception as e:
                MODEL.update(state="error", error=str(e), name=None, key=None)
                raise
            finally:
                MODEL.pop("switching", None)
            self.model, self.ctx, self.key = model, ctx, key
            self.context_size = cp.n_ctx
            self.n_vocab = llama_cpp.llama_vocab_n_tokens(model.vocab)
        gpu = "GPU" if llama_cpp.llama_supports_gpu_offload() else "CPU only (this llama-cpp-python has no GPU support)"
        MODEL.update(state="ready", error=None, name=name, key=key,
                     engine=f"llama.cpp in this app, {gpu}, context {self.context_size}")
        LAST_USED[0] = time.time()
        print(f"{name} ready in {time.time() - started:.1f} s ({gpu}, context {self.context_size} tokens)", flush=True)

    def unload(self):
        with self.lock:
            if self.ctx is not None:
                self.ctx.close()
            if self.model is not None:
                self.model.close()
            self.model = self.ctx = self.key = None
            self.cache = [[] for _ in range(self.SLOTS)]
            self._counts, self._pieces = {}, {}

    def ready(self):
        """Make sure some model is loaded (background work uses whichever is)."""
        if self.ctx is None:
            self.use(default_model())

    # ------------------------------------------------ tokens
    def tokens(self, text, bos=False):
        return self.model.tokenize(text.encode("utf-8"), bos, True)

    def count(self, text):
        key = hashlib.sha1(text.encode("utf-8")).hexdigest()
        if key not in self._counts:
            with self.lock:
                if self.model is None:
                    return len(text) // 3 + 1  # rough estimate while no model is loaded
                self._counts[key] = len(self.tokens(text))
            if len(self._counts) > 5000:
                self._counts = {key: self._counts[key]}
        return self._counts[key]

    def piece(self, tok):
        p = self._pieces.get(tok)
        if p is None:
            llama_cpp = self.lib()
            buf = ctypes.create_string_buffer(64)
            n = llama_cpp.llama_token_to_piece(self.model.vocab, tok, buf, 64, 0, False)
            if n < 0:
                buf = ctypes.create_string_buffer(-n)
                n = llama_cpp.llama_token_to_piece(self.model.vocab, tok, buf, -n, 0, False)
            p = self._pieces[tok] = buf.raw[:n]
        return p

    # ------------------------------------------------ the caches
    def pick_cache(self, toks):
        """The cache that already holds most of this prompt, or else the smaller one (to keep the story's)."""
        shared = [common_prefix(c, toks) for c in self.cache]
        best = max(range(self.SLOTS), key=lambda i: shared[i])
        if shared[best] >= min(512, len(toks) // 2):
            return best
        return min(range(self.SLOTS), key=lambda i: len(self.cache[i]))

    def _decode(self, slot, toks, pos, should_stop=lambda: False):
        """Feed toks into cache slot from position pos; logits for the last one. False if stopped first."""
        llama_cpp = self.lib()
        from llama_cpp._internals import LlamaBatch
        n_batch = int(CFG.get("batch_size", 512))
        batch = LlamaBatch(n_tokens=n_batch, embd=0, n_seq_max=1)
        try:
            for start in range(0, len(toks), n_batch):
                if start and should_stop():
                    return False
                chunk = toks[start:start + n_batch]
                b = batch.batch
                b.n_tokens = len(chunk)
                for i, t in enumerate(chunk):
                    b.token[i], b.pos[i], b.n_seq_id[i] = t, pos + start + i, 1
                    b.seq_id[i][0] = slot
                    b.logits[i] = start + i == len(toks) - 1
                rc = llama_cpp.llama_decode(self.ctx.ctx, b)
                if rc == 1:  # no room: give up the other cache and try again
                    for other in range(self.SLOTS):
                        if other != slot and self.cache[other]:
                            llama_cpp.llama_memory_seq_rm(self.ctx.memory, other, -1, -1)
                            self.cache[other] = []
                    rc = llama_cpp.llama_decode(self.ctx.ctx, b)
                if rc != 0:
                    raise RuntimeError(f"The model couldn't read the story (llama_decode returned {rc}).")
                self.cache[slot] = self.cache[slot][:pos + start] + chunk
            return True
        finally:
            batch.close()

    def _load_prompt(self, slot, toks, should_stop):
        """Cache slot holds toks, with the logits after the last one. Reuses what it already had."""
        llama_cpp = self.lib()
        keep = min(common_prefix(self.cache[slot], toks), len(toks) - 1)
        llama_cpp.llama_memory_seq_rm(self.ctx.memory, slot, keep, -1)
        self.cache[slot] = self.cache[slot][:keep]
        return self._decode(slot, toks[keep:], keep, should_stop)

    # ------------------------------------------------ sampling
    def _sampler(self, temperature, grammar, plain, history):
        llama_cpp = self.lib()
        chain = llama_cpp.llama_sampler_chain_init(llama_cpp.llama_sampler_chain_default_params())
        add = lambda s: llama_cpp.llama_sampler_chain_add(chain, s)  # noqa: E731
        if grammar:
            g = llama_cpp.llama_sampler_init_grammar(self.model.vocab, grammar.encode("utf-8"), b"root")
            if not g:
                llama_cpp.llama_sampler_free(chain)
                raise ValueError(f"Bad grammar: {grammar}")
            add(g)
        dry = 0 if plain else float(setting("dry_multiplier", 0.3) or 0)
        if dry:  # DRY: penalizes repeating sequences from earlier in the story
            breakers = (ctypes.c_char_p * len(DRY_BREAKERS))(*[b.encode() for b in DRY_BREAKERS])
            add(llama_cpp.llama_sampler_init_dry(self.model.vocab, dry, 1.75, 4, 4096, breakers, len(DRY_BREAKERS)))
        top_p = 1 if plain else float(setting("top_p", 1))
        if top_p < 1:
            add(llama_cpp.llama_sampler_init_top_p(top_p, 1))
        add(llama_cpp.llama_sampler_init_min_p(0.1 if plain else float(setting("min_p", 0.1)), 1))
        add(llama_cpp.llama_sampler_init_temp(float(temperature)))
        add(llama_cpp.llama_sampler_init_dist(random.getrandbits(32)))
        if dry:  # the sampler needs to have seen the story so far
            for t in history[-4096:]:
                llama_cpp.llama_sampler_accept(chain, t)
        return chain

    def _stream(self, prompt, max_tokens, temperature, should_stop, stop, grammar, plain):
        self.ready()
        LAST_USED[0] = time.time()  # background upkeep (which doesn't go through gpu_first) counts as use too
        llama_cpp = self.lib()
        prompt_toks = self.tokens(prompt, bos=True)
        room = self.context_size - len(prompt_toks) - 1
        if room < 1:
            raise RuntimeError("This is more than the narrator can read at once (context_size).")
        max_tokens = min(max_tokens, room)
        slot = self.pick_cache(prompt_toks)
        if not self._load_prompt(slot, prompt_toks, should_stop):
            return
        n_prompt = len(prompt_toks)
        stops = STOP + list(stop or [])
        banned = [] if plain else [b.lower() for b in setting("banned_phrases", []) or [] if b]
        rep_pen = 1 if plain else float(setting("repeat_penalty", 1))
        vocab = self.model.vocab
        out, starts, pieces = [], [], []  # tokens written, where each one's text starts, their bytes
        bans = {}  # position -> tokens that started a banned phrase there
        backups = 0
        sent = 0  # characters already given out
        text = ""
        sampler = self._sampler(temperature, grammar, plain, prompt_toks)
        try:
            while len(out) < max_tokens:
                if should_stop():
                    return
                logits = llama_cpp.llama_get_logits_ith(self.ctx.ctx, -1)
                for t in bans.get(len(out), ()):
                    logits[t] = -float("inf")
                if rep_pen != 1:
                    for t in set((prompt_toks + out)[-1024:]):
                        logits[t] = logits[t] / rep_pen if logits[t] > 0 else logits[t] * rep_pen
                tok = llama_cpp.llama_sampler_sample(sampler, self.ctx.ctx, -1)
                if llama_cpp.llama_vocab_is_eog(vocab, tok):
                    break
                starts.append(len(text))
                out.append(tok)
                pieces.append(self.piece(tok))
                text = b"".join(pieces).decode("utf-8", errors="ignore")
                hit = first_hit(text, stops, sent)
                if hit:
                    text = text[:hit[0]]
                    break
                hit = first_hit(text, banned, sent) if backups < 40 else None
                if hit:  # back up to the token where the phrase began and don't take that token there again
                    i = bisect.bisect_right(starts, hit[0]) - 1
                    bans.setdefault(i, set()).add(out[i])
                    backups += 1
                    del out[i:], starts[i:], pieces[i:]
                    text = b"".join(pieces).decode("utf-8", errors="ignore")
                    kept = n_prompt + i
                    llama_cpp.llama_memory_seq_rm(self.ctx.memory, slot, kept - 1, -1)
                    self.cache[slot] = self.cache[slot][:kept - 1]
                    self._decode(slot, (prompt_toks + out)[kept - 1:kept], kept - 1)
                    llama_cpp.llama_sampler_free(sampler)
                    sampler = self._sampler(temperature, grammar, plain, prompt_toks + out)
                    continue
                self._decode(slot, [tok], n_prompt + len(out) - 1)
                # give out the text up to the start of the token where a stop or banned phrase could be beginning
                maybe = len(text) - held_back(text, stops + banned)
                safe = starts[bisect.bisect_right(starts, maybe) - 1] if maybe < len(text) else len(text)
                if safe > sent:
                    yield text[sent:safe]
                    sent = safe
            if len(text) > sent:
                yield text[sent:]
        finally:
            llama_cpp.llama_sampler_free(sampler)

    # ------------------------------------------------ pictures (an image server with an A1111-style API)
    def _img(self, path, body=None, timeout=30):
        url = str(CFG.get("image_url") or "").rstrip("/")
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url + path, data=data, headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read())

    def can_draw(self):
        """Is an image server with a model running? Answers at once: the check itself runs in the background at most once
        a minute (with no server there, Windows takes 8 s to give up)."""
        if not CFG.get("image_url"):
            return False
        now = time.time()
        if now - self._draw_at > 60:
            self._draw_at = now
            threading.Thread(target=self._check_draw, daemon=True).start()
        return self._draw

    def _check_draw(self):
        try:
            self._draw = bool(self._img("/sdapi/v1/sd-models", timeout=5))
        except Exception:  # noqa: BLE001
            try:  # KoboldCpp answers this instead
                self._draw = bool(self._img("/api/extra/version", timeout=5).get("txt2img"))
            except Exception:  # noqa: BLE001
                self._draw = False

    def draw(self, prompt, negative, width=None, height=None):
        """One picture. Returns image bytes."""
        size = int(CFG.get("portrait_size", 768))
        body = {"prompt": prompt, "negative_prompt": negative, "width": width or size, "height": height or size,
                "steps": int(CFG.get("portrait_steps", 6)), "cfg_scale": float(CFG.get("portrait_cfg", 2)),
                "sampler_name": CFG.get("portrait_sampler", "Euler a"), "seed": -1}
        out = self._img("/sdapi/v1/txt2img", body, timeout=600)
        return base64.b64decode(out["images"][0].split(",")[-1])


if CFG.get("narrator_url"):
    from .remote import RemoteBackend  # here: it needs what is above
    BACKEND = RemoteBackend()
else:
    BACKEND = LlamaBackend()


def start():
    """At start nothing is loaded: the model waits until she opens a story. Looks for the image server and starts the
    watch that frees the GPU when the model has been idle. With the narrator on another computer: looks for that one."""
    if BACKEND.remote:
        log(f"The narrator runs on another computer: {CFG['narrator_url']}")
        BACKEND.check()
        threading.Thread(target=BACKEND.watch, daemon=True).start()
        return
    BACKEND.can_draw()
    if not models():
        MODEL.update(state="error", error="None of the model files in config.json's \"models\" were found.")
    mins = idle_minutes()
    log("The narrator loads when a story is opened" + (f", and leaves the GPU after {mins:g} idle minutes" if mins > 0 else ""))
    threading.Thread(target=watch_idle, daemon=True).start()
