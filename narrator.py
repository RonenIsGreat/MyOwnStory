"""The narrator on its own: runs the model on this PC's GPU for a My Own Story app on another computer (a NAS, say).

Run:  .venv\\Scripts\\python narrator.py   (or "start Narrator.bat").

It keeps nothing: it gets a prompt, writes, and forgets. The app reaches it at "narrator_url" and both need the same
"narrator_key" (in config.local.json). From this PC's config it uses the model files, the GPU settings, context_size and
idle_unload_minutes; everything about how the narrator writes comes with each request.

Long answers are lines of JSON: {"text": ...} as it writes, {"ping": 1} while there is nothing to say yet, and at the end
{"done": 1, "status": ...} or {"error": ..., "status": ...}. When the app closes the connection the work stops.
"""
import hmac
import json
import queue
import secrets
import socket
import sys
import threading
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from mos.config import CFG

CFG["narrator_url"] = ""  # the model is right here, also when the app's config is in the same folder

from mos import llm  # noqa: E402
from mos.remote import PROTOCOL, SAMPLING  # noqa: E402

MOST_BYTES = 8_000_000
PING = 0.3


def status():
    b = llm.BACKEND
    return {"protocol": PROTOCOL, "models": list(llm.models()), "loaded": b.key if b.ctx is not None else None,
            "context_size": b.context_size, "off": llm.OFF[0],
            "model": {k: llm.MODEL.get(k) for k in ("state", "error", "engine", "name", "key")}}


def count(body):
    """Exact counts, or none when that model isn't loaded (the app estimates then)."""
    b = llm.BACKEND
    with b.lock:
        if b.model is None or b.key != body.get("model"):
            return {"counts": None}
        return {"counts": [b.count(str(t)) for t in body["texts"]]}


def switch(body):
    off = body.get("off")
    if off:
        llm.turn_off(off.get("text"))
    else:
        llm.turn_on()
    return status()


def use(body, _stopped):
    llm.BACKEND.use(body["model"])
    return ()


def stream(body, stopped):
    b = llm.BACKEND
    b.use(body["model"])
    b.sampling = {k: v for k, v in body.get("sampling", {}).items() if k in SAMPLING}
    try:
        yield from b.stream(body["prompt"], int(body["max_tokens"]), float(body["temperature"]), stopped, body.get("stop"),
                            body.get("grammar"), bool(body.get("plain")), None if body.get("plain") else "a scene")
    finally:
        b.sampling = {}


ANSWERS = {"/count": count, "/switch": switch}
WORK = {"/use": use, "/stream": stream}


class Handler(BaseHTTPRequestHandler):
    disable_nagle_algorithm = True  # each word goes out at once
    timeout = 60

    def log_message(self, *_a):
        pass

    def allowed(self):
        want = "Bearer " + str(CFG["narrator_key"])
        return hmac.compare_digest(self.headers.get("Authorization", "").encode(), want.encode())

    def answer(self, data, code=200):
        body = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self.allowed():
            return self.answer({"error": "wrong key"}, 401)
        self.answer(status()) if self.path == "/status" else self.answer({"error": "not found"}, 404)

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length") or 0)
            if not 0 <= size <= MOST_BYTES:
                return self.answer({"error": "too long"}, 413)
            raw = self.rfile.read(size)
            if not self.allowed():
                return self.answer({"error": "wrong key"}, 401)
            body = json.loads(raw)
            if self.path in ANSWERS:
                return self.answer(ANSWERS[self.path](body))
            if self.path in WORK:
                return self.work(WORK[self.path], body)
            self.answer({"error": "not found"}, 404)
        except (ConnectionError, TimeoutError):
            pass  # the app went away
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            self.answer({"error": str(e)}, 400)

    def work(self, fn, body):
        """Runs fn on the GPU in its own thread and passes on what it writes. This thread notices when the app is gone."""
        out, gone = queue.Queue(), threading.Event()

        def job():
            if gone.is_set():
                return
            for text in fn(body, gone.is_set):
                out.put({"text": text})
                if gone.is_set():
                    break

        def run():
            end = {"done": 1}
            try:
                llm.gpu_first(job)
            except Exception as e:  # noqa: BLE001
                if not isinstance(e, llm.NarratorOff):
                    traceback.print_exc()
                end = {"error": str(e) or type(e).__name__, "off": isinstance(e, llm.NarratorOff)}
            out.put(dict(end, status=status()))

        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.end_headers()  # no length: it ends when the connection does
        threading.Thread(target=run, daemon=True).start()
        try:
            while True:
                try:
                    line = out.get(timeout=PING)
                except queue.Empty:
                    line = {"ping": 1}
                self.wfile.write(json.dumps(line).encode() + b"\n")
                if "status" in line:
                    return
        except OSError:
            pass
        finally:
            gone.set()


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = sys.platform != "win32"  # on Windows that would let two narrators share the port


def my_address():
    """This PC's address on the home network: what goes in the app's narrator_url."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("192.0.2.1", 9))  # sends nothing, only picks the network
            return s.getsockname()[0]
        except OSError:
            return "127.0.0.1"  # no network


def main():
    if len(str(CFG.get("narrator_key") or "")) < 16:
        print("The narrator needs a key, so that only your app can use it. Put the same line in config.local.json here and "
              f"in the app's:\n\n    \"narrator_key\": \"{secrets.token_urlsafe(24)}\"\n", flush=True)
        return 1
    llm.start()
    host, port = CFG.get("narrator_host", "0.0.0.0"), int(CFG.get("narrator_port", 8770))
    try:
        srv = Server((host, port), Handler)
    except OSError as e:
        print(f"Port {port} can't be used ({e}). Is the narrator running already?", flush=True)
        return 1
    print(f"The narrator is listening on {my_address() if host in ('', '0.0.0.0') else host}:{port}", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
