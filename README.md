# My Own Story 🥀

A private, choose-your-path story website. You describe what the story is about, and an AI narrator writes it with **you as the main character**. After every scene you pick one of **4 options**, or type your own action.

The GGUF model runs inside the app through llama.cpp, so you don't need KoboldCpp or SillyTavern.

## Run it

Double-click **`start.bat`**, or run:

```powershell
.\.venv\Scripts\python server.py
```

Then open **http://localhost:8765**. On the first run, `start.bat` creates the Python environment for you.

### Choose the engine (`"backend"` in `config.json`)

- **`"koboldcpp"`** (the default) uses your running **KoboldCpp** app at `koboldcpp_url` (`http://localhost:5001`). Start KoboldCpp with the model first; the site waits and connects as soon as it's up. The context size follows what KoboldCpp was started with, and SillyTavern can keep using KoboldCpp at the same time (requests take turns).
- **`"local"`** loads the GGUF at `model_path` directly on the GPU, so KoboldCpp isn't needed. Close KoboldCpp first, because two copies of the model don't fit in 16 GB. The console should say `GPU: 40/40 layers offloaded`.

Either way, scenes are streamed live and appear word by word.

## Let others on your network use it

The server listens on all interfaces (`0.0.0.0`) on port **8765**.

1. Find your PC's IP address with `ipconfig` (for example 192.168.1.20).
2. On her phone or laptop, open `http://192.168.1.20:8765`.
3. If it doesn't load, allow the port through Windows Firewall from an **admin** PowerShell:

   ```powershell
   New-NetFirewallRule -DisplayName "MyOwnStory" -Direction Inbound -Protocol TCP -LocalPort 8765 -Action Allow -Profile Private
   ```

**Put it on her phone's home screen** so it opens full-screen like an app:
- **iPhone (Safari):** tap the Share button, then *Add to Home Screen*.
- **Android (Chrome):** open the ⋮ menu, then *Add to Home screen* (or *Install app*).

To reach it from outside your home, use a private tunnel such as Tailscale. Don't open the port on your router without a password, and see the password setting below.

## Settings (`config.json`)

| Key | Meaning |
|---|---|
| `backend` | `koboldcpp` (use the KoboldCpp app) or `local` (load the GGUF directly) |
| `koboldcpp_url` | Where KoboldCpp listens, normally `http://localhost:5001` |
| `model_path` | For `local`: any GGUF chat model (ChatML template, like Impish Bloodmoon) |
| `port` / `host` | Where the site is served |
| `gpu_layers` | For `local`: `-1` puts the whole model on the GPU |
| `context_size` | How much story the narrator remembers (in tokens). 16384 is about 40 to 60 scenes. |
| `max_reply_tokens` | The longest a single scene can be |
| `temperature`, `top_p`, `min_p`, `repeat_penalty` | Creativity and sampling settings |
| `password` | Login password for the site. Leave it empty (`""`) to turn the login off. Changing it logs everyone out. |
| `recent_turns` | How many recent turns (scenes plus her choices) the narrator sees word for word; older ones come from the continuity record |
| `memory_every` | Update the continuity record every N scenes |
| `dry_multiplier` | KoboldCpp anti-repetition strength (`0` turns it off) |
| `plan_ahead` | `true` makes the narrator write a hidden story plan before the first scene |
| `replan_every` | Rethink the plan in the background every N scenes (`0` turns this off) |

## Password

Put the real password in **`config.local.json`**, which git ignores, so it never reaches GitHub:

```json
{ "password": "your-secret-here" }
```

Any setting in `config.local.json` overrides `config.json`. Restart the server after changing it. The site shows a login page, and once she logs in a browser stays logged in for 90 days. Wrong guesses are slowed down.

## Features

- **Several stories at once.** The ☰ Stories button inside a story opens a drawer where she can switch stories or start a new one. Scenes keep writing on the server even if she switches away or closes the browser. Badges show ✎ writing…, ⏳ waiting and *new scene*. There is only one GPU, so scenes from different stories are written one after another.
- **It doesn't forget, even in long stories.** Every couple of scenes, while she reads, a background step updates a *continuity record*: established facts (who is who, relationships, who lives where, secrets revealed, promises) plus a compact "story so far" and the current situation. The narrator sees that record plus only the most recent scenes word for word, so the context stays short and the model stays sharp, instead of a long transcript that slowly overflows. Right before each reply it also gets a reminder: the facts, her chosen action (which *always* happens), and "3 to 5 fresh paragraphs, no repeated phrases". *⋯ → Memory & notes* shows the record, and she can correct it.
- **Less repetition.** With KoboldCpp, the DRY sampler penalizes repeating earlier passages, and only the last two scenes keep their choice lists in the prompt, so there are fewer patterns to copy.
- **The narrator plans ahead.** When a story begins, the narrator first writes a hidden plan: characters with secrets, the central conflict, a three-act arc, the next beats and twists, and threads to pay off later. Every few scenes, while she is reading, it rethinks the plan in the background, records what has happened so far and adapts the coming beats to her choices. If she picks an option during a rethink, the rethink is dropped so she never waits for it. The menu item *🔮 Narrator's secret plan* shows the plan (spoilers!) and lets you edit it to steer the story.

- Stories save automatically in `data/stories/` and can be continued later from the home screen.
- **⋯ menu**: *Rewrite last scene* (try another version), *Undo my last choice*, *Story notes* (facts the narrator must always remember, which matters for long stories), *Rename*.
- Keys 1 to 4 pick a choice on desktop. **■ Stop** cancels a scene while it is being written.
- When a story outgrows the context, older middle scenes drop out of the prompt automatically. The opening scene and your Story notes are always kept.
- Built for phones first: story text is never covered, a new scene opens at its start so she can read top to bottom, there are big tap targets and a floating Stop button, and *⋯ → Aa Text size* has small, medium and large.

## Files

- `server.py` is the web server, the model loader, the prompt builder and the choice parser. It only needs the Python standard library plus llama-cpp-python.
- `static/` holds the web UI (plain HTML, CSS and JS, no build step).
- To change the narrator's style, edit `SYSTEM_TEMPLATE` in `server.py`.
