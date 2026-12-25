"""narrator.py with a scripted model instead of a real one, for test_remote.py: python scripted_narrator.py PORT KEY [PROTOCOL]"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import narrator  # noqa: E402
from mos import llm  # noqa: E402


class Scripted(llm.Writer):
    context_size = 9000

    def __init__(self):
        import threading
        self.lock, self.ctx, self.model, self.key = threading.RLock(), None, None, None

    def use(self, key):
        if key == self.key:
            return
        if llm.OFF[0]:
            raise llm.NarratorOff("The narrator is switched off.")
        if key not in llm.models():
            raise RuntimeError(f"no model called {key!r}")
        time.sleep(0.5)
        self.ctx = self.model = object()
        self.key = key
        llm.MODEL.update(state="ready", key=key, name=key.upper(), error=None)

    def unload(self):
        self.ctx = self.model = self.key = None

    def count(self, text):
        return len(text.split())

    def can_draw(self):
        return False

    def _stream(self, prompt, max_tokens, temperature, should_stop, stop, grammar, plain):
        if "DIE" in prompt:
            yield "Damien "
            time.sleep(0.4)
            os._exit(1)
        if "FAIL" in prompt:
            raise RuntimeError("the model fell over")
        if "SETTINGS" in prompt:
            yield f"{llm.setting('min_p')} {llm.setting('banned_phrases')} {temperature} {max_tokens} {stop} {grammar} {plain}"
            return
        if "LONG" in prompt:
            for i in range(400):
                if should_stop():
                    print("STOPPED", flush=True)
                    return
                yield f"w{i} "
                time.sleep(0.02)
            print("FINISHED", flush=True)
            return
        if "THINK" in prompt:
            time.sleep(1.2)
        yield from ("Damien ", "nods – ", '"Fine," ', "he says.")


narrator.CFG.update(narrator_port=int(sys.argv[1]), narrator_key=sys.argv[2], narrator_host="127.0.0.1", idle_unload_minutes=0,
                    models={k: {"name": k.upper(), "file": __file__ if k != "gone" else "missing"} for k in ("a", "b", "gone")}, model="a")
if len(sys.argv) > 3:
    narrator.PROTOCOL = int(sys.argv[3])
llm.BACKEND = Scripted()
sys.exit(narrator.main())
