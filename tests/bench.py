"""Times each model in config.json on a real story prompt. Not a unit test: it loads the models.

    .venv\\Scripts\\python tests\\bench.py [story id]     (uses the longest story in data/ if none is given)
"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout.reconfigure(encoding="utf-8")
from mos import prompts  # noqa: E402
from mos.config import CFG, DATA_DIR  # noqa: E402
from mos.llm import BACKEND, GEN_LOCK, models, setting  # noqa: E402
from mos.store import load_story  # noqa: E402


def longest_story():
    files = [os.path.join(DATA_DIR, f) for f in os.listdir(DATA_DIR) if f.endswith(".json")]
    return max(files, key=os.path.getsize).rsplit(os.sep, 1)[-1][:-5]


def scene(prompt, n=300):
    t0 = time.time()
    first = None
    text = ""
    for piece in BACKEND.stream(prompt, n, setting("temperature", 1.0)):
        first = first or time.time()
        text += piece
    end = time.time()
    toks = BACKEND.count(text)
    return {"first_text_s": round((first or end) - t0, 2), "tokens": toks,
            "tok_per_s": round(toks / max(end - (first or end), 1e-3), 1), "total_s": round(end - t0, 1), "text": text}


def main():
    sid = sys.argv[1] if len(sys.argv) > 1 else longest_story()
    story = load_story(sid)
    results = {}
    for key, info in models().items():
        with GEN_LOCK:
            t0 = time.time()
            BACKEND.use(key)
            load_s = time.time() - t0
            prompt = prompts.build_prompt(story)
            n_prompt = BACKEND.count(prompt)
            cold = scene(prompt)                      # reads the whole prompt
            warm = scene(prompt)                      # the same prompt: read from the cache
            t0 = time.time()                          # a background question in the other cache
            yes = BACKEND.note("<|im_start|>user\nIs the sky blue? Answer yes or no.<|im_end|>\n<|im_start|>assistant\n",
                               2, grammar='root ::= "yes" | "no"', temperature=0.01)
            note_s = time.time() - t0
            back = scene(prompt)                      # back to the story: its cache is still there
        results[key] = {"load_s": round(load_s, 1), "prompt_tokens": n_prompt, "cold": cold, "warm": warm,
                        "question": [yes, round(note_s, 2)], "back_to_story": back}
        print(f"\n=== {info.get('name')}: loaded in {load_s:.1f} s, prompt {n_prompt} tokens")
        for label, r in (("cold", cold), ("warm", warm), ("after a question", back)):
            print(f"  {label:17} first text after {r['first_text_s']:5.2f} s, {r['tokens']} tokens at {r['tok_per_s']} tok/s")
        print(f"  question -> {yes!r} in {note_s:.2f} s")
        print("  sample:", cold["text"][:600].replace("\n", " / "))
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "bench.json"), "w", encoding="utf-8") as f:
        json.dump(results, f, indent=1, ensure_ascii=False)
    BACKEND.unload()


if __name__ == "__main__":
    CFG["portraits"] = False
    main()
