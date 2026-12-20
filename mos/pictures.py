"""Portraits and scene pictures: hers, or drawn by the image server (image_url)."""
import os
import re
import shutil
import time
import uuid

from .config import CFG, PIC_DIR
from .llm import BACKEND, chatml, wanted
from .memory import facts_about
from .people import cast_of, find_character, lib_pic_file, named_in
from .prompts import world_of
from .store import ID_RE, STORY_LOCK, load_story, player, save_story
from .turns import all_versions, as_played

# ---------------------------------------------------------------- pictures
WHO_RE = re.compile(r"^s?[a-f0-9]{12}$")  # a character id, or a scene picture
PIC_TYPES = ((b"\xff\xd8\xff", "image/jpeg"), (b"\x89PNG", "image/png"), (b"RIFF", "image/webp"), (b"GIF8", "image/gif"))


def pic_file(sid, who):
    if not ID_RE.match(sid) or not WHO_RE.match(who):
        raise KeyError(who)
    return os.path.join(PIC_DIR, sid, who + ".img")


def pic_type(data):
    for magic, mime in PIC_TYPES:
        if data.startswith(magic) and (mime != "image/webp" or data[8:12] == b"WEBP"):
            return mime
    return None


def someone(story, who):
    return next((c for c in story["cast"] if c["id"] == who), None)


def set_pic(story, who, data, auto=False):
    """Store (or with data=None remove) a picture. Call with STORY_LOCK held; the caller saves the story."""
    path = pic_file(story["id"], who)
    meta = {"v": int(time.time() * 1000), "auto": auto} if data else None
    c = someone(story, who)
    if c is None:
        raise KeyError(who)
    if data:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)
    elif os.path.exists(path):
        os.remove(path)
    c["pic"] = meta
    c.pop("pic_fail", None)


PORTRAIT_STYLE = {
    "romance": "romantic cinematic portrait photo, soft warm candlelight, shallow depth of field",
    "fantasy": "fantasy character portrait, detailed painterly illustration, dramatic lighting",
    "scifi": "science fiction character portrait, cinematic, neon rim light, futuristic",
    "mystery": "film noir portrait, dramatic shadows, moody 1940s photograph",
    "horror": "dark gothic portrait, candlelight, eerie atmosphere, muted colors",
    "fiction": "natural portrait photo, soft daylight, realistic",
}
PORTRAIT_NEGATIVE = ("nsfw, nude, naked, cleavage, child, teen, minor, deformed face, extra limbs, blurry, lowres, "
                     "text, watermark, signature, multiple people, frame")


def appeared(story, name):
    return any(named_in(name, t["narration"]) for t in story["turns"] if t["role"] == "narrator")


def portrait_wanted(story):
    """Who still needs a picture: whom she plays first, then characters who have entered the story."""
    if not any(t["role"] == "narrator" for t in story["turns"]):
        return None
    for c in [player(story)] + cast_of(story):
        if not c.get("pic") and c.get("pic_fail", 0) < 2 and (c["id"] == story["me"] or appeared(story, c["name"])):
            return c["id"]
    return None


def describe_for_portrait(story, who):
    c = someone(story, who)
    name = f"{c['name'] or 'The protagonist'} (the protagonist)" if who == story["me"] else c["name"]
    return f"{name}. {c.get('persona', '')} " + "; ".join(f["text"] for f in facts_about(story, c["name"])[-6:])


def portrait_prompt(story, who, stop):
    """A short image prompt (visual tags only) written by the chat model from the character's description."""
    user = (f"GENRE: {story['setup'].get('genre') or 'fiction'}\nWORLD / SETTING: {world_of(story)}\n"
            f"CHARACTER: {describe_for_portrait(story, who)}\n\n"
            "Write an image-generation prompt for a head-and-shoulders portrait of this character: comma-separated "
            "visual details only (man or woman, approximate adult age, hair, eyes, face, expression, clothing that fits "
            "the setting, simple background). If a detail is unknown, choose one that fits the character. "
            "No names, no actions, no story events. Under 40 words, one line.")
    raw = BACKEND.note(chatml("system", "You write short prompts for an image generator.") + chatml("user", user)
                       + "<|im_start|>assistant\n", 100, stop, ["\n"], temperature=0.6, what=f"portrait prompt for {story['id'][:8]}") or ""
    return re.sub(r"\s+", " ", raw.split("\n")[0]).strip(" .\"'")[:400]


def draw_missing_portrait(sid):
    """Background, GPU held: give one more character a picture, if the image server can draw. One per call.
    Returns True if it tried someone (so the caller may go on to the next)."""
    if not CFG.get("portraits", True) or not BACKEND.can_draw():
        return False
    story = load_story(sid)
    who = portrait_wanted(story)
    if not who:
        return False
    stop = wanted
    t0 = time.time()
    tags = portrait_prompt(story, who, stop)
    if stop() or not tags:
        return False
    style = PORTRAIT_STYLE.get(story["setup"].get("theme"), PORTRAIT_STYLE["fiction"])
    try:  # the drawing itself can't be interrupted; it takes a few seconds
        prefix = CFG.get("portrait_prefix", "")
        data = BACKEND.draw(f"{prefix + ', ' if prefix else ''}{style}, {tags}, adult, head and shoulders portrait, "
                            "fully clothed, detailed face", PORTRAIT_NEGATIVE)
    except Exception as e:  # noqa: BLE001
        data = None
        print(f"portrait for {sid[:8]}/{who} failed: {e}", flush=True)
    with STORY_LOCK:
        fresh = load_story(sid)
        c = someone(fresh, who)
        if not c or c.get("pic"):
            return True  # removed, or she uploaded one meanwhile
        if data and pic_type(data):
            set_pic(fresh, who, data, auto=True)
            print(f"portrait for {sid[:8]}/{who} in {time.time() - t0:.1f}s: {tags[:100]}", flush=True)
        else:
            c["pic_fail"] = c.get("pic_fail", 0) + 1
        save_story(fresh)
    return True


# ---------------------------------------------------------------- scene pictures
SCENE_STYLE = {
    "romance": "romantic cinematic film still, soft warm candlelight, shallow depth of field",
    "fantasy": "fantasy illustration, detailed painterly art, dramatic lighting",
    "scifi": "science fiction cinematic film still, neon rim light, futuristic",
    "mystery": "film noir still, dramatic shadows, moody 1940s photograph",
    "horror": "dark gothic film still, candlelight, eerie atmosphere, muted colors",
    "fiction": "cinematic film still, natural light, realistic",
}
SCENE_NEGATIVE = ("nsfw, nude, naked, cleavage, child, teen, minor, deformed face, extra limbs, bad hands, blurry, "
                  "lowres, text, watermark, signature, frame, split screen, collage")
SCENE_DRAWING = set()  # (story id, turn index) being drawn


def people_in(story, text):
    """Who appears in a scene: whom she plays, plus living characters whose first name it mentions."""
    return ([story["me"]] + [c["id"] for c in cast_of(story) if not c.get("died") and named_in(c["name"], text)])[:4]


def scene_prompt(story, text, stop):
    """A short image prompt for one moment of a scene, written by the chat model."""
    looks = "\n".join(f"- {describe_for_portrait(story, w)[:500]}" for w in people_in(story, text))
    user = (f"GENRE: {story['setup'].get('genre') or 'fiction'}\nWORLD / SETTING: {world_of(story)}\n"
            f"PEOPLE WHO MAY BE IN THE PICTURE (how they look):\n{looks}\n\nSCENE:\n{text[-3000:]}\n\n"
            "Write an image-generation prompt for ONE illustration of the most striking moment of this scene: "
            "comma-separated visual details only (the place, light and time of day; who is there - man or woman, "
            "approximate adult age, hair, clothing; their poses and expressions; the mood). At most two people, both "
            "fully clothed adults. No names, no dialogue, no text. Under 60 words, one line.")
    raw = BACKEND.note(chatml("system", "You write short prompts for an image generator.") + chatml("user", user)
                       + "<|im_start|>assistant\n", 140, stop, ["\n"], temperature=0.6, what=f"scene picture prompt for {story['id'][:8]}") or ""
    return re.sub(r"\s+", " ", raw.split("\n")[0]).strip(" .\"'")[:500]


def scene_key(turn):
    return (turn.get("pic") or {}).get("key")


def drop_scene_pic(sid, turn):
    """Delete a scene's picture file (the scene is being rewritten or undone, or she removed the picture)."""
    key = scene_key(turn)
    if key:
        try:
            os.remove(pic_file(sid, key))
        except (KeyError, OSError):
            pass
    turn.pop("pic", None)


def drop_turn_pics(sid, turn):
    for v in all_versions(turn):
        drop_scene_pic(sid, v)


def copy_pics(story, sid):
    """Give this story its own copies of the pictures it shows, from the story it was branched off."""
    keys = [c["id"] for c in story["cast"]]
    keys += [scene_key(v) for t in story["turns"] if t["role"] == "narrator" for v in all_versions(t) if scene_key(v)]
    for key in keys:
        src, dst = pic_file(sid, key), pic_file(story["id"], key)
        if os.path.exists(src):
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copyfile(src, dst)


def draw_scene(sid, i):
    """Draw a picture of scene i (GPU held by the caller). Returns the turn's new pic info."""
    story = load_story(sid)
    turn = story["turns"][i]
    text = turn["narration"]
    tags = scene_prompt(as_played(story, turn), text, lambda: False)
    if not tags:
        raise RuntimeError("The narrator couldn't describe this scene. Try again.")
    style = SCENE_STYLE.get(story["setup"].get("theme"), SCENE_STYLE["fiction"])
    prefix = CFG.get("portrait_prefix", "")
    w, h = (int(x) for x in CFG.get("scene_size", [1024, 640]))
    data = BACKEND.draw(f"{prefix + ', ' if prefix else ''}{style}, {tags}, adults, fully clothed, detailed faces",
                        SCENE_NEGATIVE, w, h)
    if not pic_type(data):
        raise RuntimeError("The image server didn't return a picture.")
    with STORY_LOCK:
        fresh = load_story(sid)
        t = fresh["turns"][i] if i < len(fresh["turns"]) else None
        if not t or t["role"] != "narrator" or t.get("narration") != turn.get("narration"):
            raise RuntimeError("The scene changed while it was being drawn.")
        drop_scene_pic(sid, t)
        key = "s" + uuid.uuid4().hex[:12]
        path = pic_file(sid, key)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)
        t["pic"] = {"key": key, "v": int(time.time() * 1000)}
        save_story(fresh)
    print(f"scene picture for {sid[:8]}/{i}: {tags[:100]}", flush=True)
    return t["pic"]


def adopt_library_pics(story, items):
    """Characters added from her library bring their picture into the story."""
    for raw in items if isinstance(items, list) else []:
        lid = str((raw or {}).get("lib") or "") if isinstance(raw, dict) else ""
        if not lid:
            continue
        c = find_character(story["cast"], str(raw.get("name", "")).strip())
        try:
            src = lib_pic_file(lid)
        except KeyError:
            continue
        if c and not c.get("pic") and os.path.exists(src):
            with open(src, "rb") as f:
                data = f.read()
            if pic_type(data):
                set_pic(story, c["id"], data)
