"""Settings (config.json, overridden by config.local.json and STORY_* environment variables) and folders."""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC_DIR = os.path.join(ROOT, "static")
DATA_ROOT = os.environ.get("STORY_DATA") or os.path.join(ROOT, "data")
DATA_DIR = os.path.join(DATA_ROOT, "stories")
PIC_DIR = os.path.join(DATA_ROOT, "pictures")
os.makedirs(DATA_DIR, exist_ok=True)

CONFIG_PATH = os.environ.get("STORY_CONFIG", os.path.join(ROOT, "config.json"))
with open(CONFIG_PATH, encoding="utf-8") as f:
    CFG = json.load(f)
# config.local.json (ignored by git) overrides config.json - keep the real password there. In Docker it's in the data folder.
_LOCAL = os.environ.get("STORY_LOCAL_CONFIG") or os.path.join(os.path.dirname(CONFIG_PATH), "config.local.json")
if os.path.exists(_LOCAL):
    with open(_LOCAL, encoding="utf-8") as f:
        CFG.update(json.load(f))
for key, cast in [("port", int), ("context_size", int), ("password", str), ("admin_password", str), ("model", str), ("image_url", str),
                  ("narrator_url", str), ("narrator_key", str)]:
    env = os.environ.get("STORY_" + key.upper())
    if env is not None:
        CFG[key] = cast(env)
