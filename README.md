# My Own Story 🥀

A private, choose-your-path story website. You pick a genre, describe what the story is about in your own words, and an AI narrator writes it with **you as the main character**. After every scene you write what you do in your own words, or, if you turn them on, pick one of **4 suggested actions**.

The narrator is your local **KoboldCpp** app. My Own Story itself needs only Python (standard library, nothing to install).

## Run it

1. Start KoboldCpp (it runs on port 5001). For example:

   ```bat
   cd /d "C:\AI"
   start "" koboldcpp.exe --model "C:\AI\Models\Impish_Bloodmoon_12B.i1-Q5_K_M.gguf" --port 5001 --usecublas --gpulayers 99 --contextsize 24576 --quantkv q8_0
   ```

2. Double-click **`start.bat`** (or run `python server.py`).
3. Open **http://localhost:8765**.

If KoboldCpp isn't up yet, the site waits and connects as soon as it is. SillyTavern can keep using KoboldCpp at the same time; requests take turns.

### Context size

`context_size` in `config.json` should match KoboldCpp's `--contextsize` (the site uses the smaller of the two).
The narrator re-reads **the whole current chapter word for word** (about 10–14k tokens for a 16–20 scene chapter), so
use **24576** with `--quantkv q8_0`. The 8-bit cache halves the memory the context needs: on the RTX 3080 16 GB, a 12B
Q5_K_M model with 24k of context uses about 11.5 GB at idle, the same as 12k did without it. Flash attention is on by
default in current KoboldCpp. With a smaller context, the oldest scenes of a long chapter are left out (the continuity
record still covers them), or set `recent_turns` to keep only the latest turns.

### Choosing a model

The prompts use the **ChatML** format, so pick a ChatML model (most Mistral-Nemo 12B roleplay models are). Any 12B
Q5_K_M fits next to the image model. Impish Bloodmoon is tuned for dark stories; for softer romance with humor, try:
- **MN-12B-Mag-Mell-R1** (ChatML): warm, playful prose; well liked for romance and character chat.
- **Rocinante-X-12B** (TheDrummer): fun dialogue and banter; check its model card for the chat format.

Change `--model` in your KoboldCpp start line. The tone setting below matters at least as much as the model.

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

To reach it from outside your home, use a private tunnel such as Tailscale rather than opening the port on your router.

## Settings (`config.json`)

| Key | Meaning |
|---|---|
| `koboldcpp_url` | Where KoboldCpp listens, normally `http://localhost:5001` |
| `context_size` | Match KoboldCpp's `--contextsize` (tokens) |
| `port` / `host` | Where the site is served |
| `password` | Login password. Put the real one in `config.local.json` (below). `""` turns the login off. |
| `max_reply_tokens` | The longest a single scene can be |
| `temperature`, `top_p`, `min_p`, `repeat_penalty` | Creativity and sampling settings |
| `dry_multiplier` | KoboldCpp anti-repetition strength (`0` turns it off) |
| `recent_turns` | `0` (default): the narrator sees the whole current chapter word for word. A number keeps only that many recent turns (for a small context); older ones come from the continuity record |
| `memory_every` | Update the continuity record every N scenes |
| `plan_ahead` | `true` makes the narrator write a hidden story plan before the first scene |
| `replan_every` | Rethink the plan in the background every N scenes (`0` turns this off) |
| `chapter_length` | About how many scenes a chapter lasts. The narrator steers toward the ending from about 65% of this, may end it from here on, and must end it 4 scenes later |

## Password

Put the real password in **`config.local.json`**, which git ignores, so it never reaches GitHub:

```json
{ "password": "your-secret-here" }
```

Any setting in `config.local.json` overrides `config.json`. Restart the server after changing it. Once she logs in, a browser stays logged in for 90 days. Wrong guesses are slowed down.

## Features

- **Chapters with real endings.** Every chapter has a planned ending (in the narrator's secret plan). As the chapter nears its length, the narrator steers toward it and writes a proper final scene, marked *✦ End of Chapter N ✦*, without choices. She can also end a chapter whenever she likes with *⋯ → ✦ End this chapter here*. Then she chooses:
  - **End the story here.** It's marked *✦ The End ✦* and *finished* in the list (she can still continue later).
  - **Start the next chapter.** A screen shows a short summary of what happened plus 4 ideas the narrator suggests (a milestone, a complication, a secret, a twist). She taps one or writes her own, picks when it starts (right after, weeks later, a year later…) and begins.

  A new chapter keeps the characters, home, relationships and facts. The events of earlier chapters become a short "story so far" per chapter, so the narrator starts every chapter with a small, clean context. That's the main fix for long stories getting forgetful and repetitive.

- **Genres with their own look.** Romance 🥀, Fantasy RPG ⚔️, Sci-fi 🚀, Mystery & thriller 🔍, Horror 🕯️ and General fiction 📖 each have their own colours, fonts and icon, and the story keeps its theme. The genre only sets the look and the tone: what the story is about (dark, enemies to lovers, slow burn, a quest…) is whatever she writes in her description.
- **The world.** By default the story happens in the present-day real world, with no magic. She can type any setting or tap a quick pick: 1800s England, 1920s America, Ancient Rome, a fantasy realm, hidden magic today, post-apocalypse, far future. Fantasy RPG and Sci-fi start with their own kind of world.
- **Text she can select.** Story text and options are plain text, so she can long-press to select, copy or translate them. Only the round ➤ button picks an option. 📋 buttons copy a whole scene or all four options at once.
- **New options on demand:** *↻ Other options* (or *💡 Suggest options* when suggestions are off) writes four new options for the same scene.
- **Free text by default; suggestions if she wants them.** New stories start with only the text box: the narrator ends each scene at a moment to act, and *💡 Suggest options* gives four ideas when she's stuck. Ticking *Suggest 4 actions each turn* on the new-story screen, or *⋯ → Suggested actions* in a running story (from the next scene on), adds four suggested actions after every scene. Stories made before this keep the setting they had.
- **Several stories at once.** ☰ Stories opens a drawer to switch stories or start a new one. Scenes keep writing on the server even if she switches away or closes the browser, and the page reconnects by itself when she comes back to it. Badges show ✎ writing…, ⏳ waiting and *new scene*.
- **It doesn't forget, even in long stories.** Every couple of scenes, while she reads, a background step updates a *continuity record*: where everyone lives, relationships, the current situation, key facts and a short "story so far". The narrator sees that record plus only the most recent scenes, so the prompt stays short and the model stays sharp. Her chosen action always happens. *⋯ → Memory & notes* shows the record, and she can correct it. If she picks options faster than the background step can run, the narrator catches up first (a few extra seconds, shown as "catching up on the story so far"), so the record never falls far behind.
- **Less repetition.** KoboldCpp's DRY sampler penalizes repeated passages, and every reply is reminded to stay 3–5 fresh paragraphs.
- **Her characters.** On the new-story screen she can add the other characters. Each card has a **Personality** (how they behave, and how far they'd go) and a **Goal** (what they want). Characters act on their own from these, so she never controls them directly; a vindictive one escalates when crossed, a gentle one might give up. *⋯ → 👥 Characters* shows the whole cast during the story: she can edit anyone, remove them or add someone new, and the narrator brings a newly added character into the story within a scene or two. As the story goes, the background step fills in *What the story revealed* for each character (looks, past, what they want, how they feel about her), and characters the narrator introduces join the cast automatically.
- **Her choices steer the story.** Each choice has lasting consequences: people remember it and react to it, and the narrator never steers back to where it was heading before. The four options lead in genuinely different directions.
- **The narrator plans ahead, loosely.** Before the first scene it writes a hidden sketch (characters with secrets, the conflict, possible beats, two possible endings). It's a source of tension and surprises, not a script: it is rebuilt every few scenes around what she actually did, and the narrator never invents a past or secrets for her character.
- **Foiled plans change course.** The plan keeps each driving character's current goal. After every couple of scenes a quick background check (about 2 seconds) asks whether her choices foiled any of them. If so, that character gets a new, concrete scheme that follows from their personality, their card shows the new goal, (a stalker whose kidnapping failed turns to blackmail, say), and the plan is rebuilt around it right away rather than waiting for the next scheduled re-plan. The narrator is also told that a foiled plan really fails and never happens anyway. *⋯ → 🔮 Narrator's secret plan* shows it (spoilers!) and lets you edit it.
- **⋯ menu:** rewrite the last scene, undo her last choice, memory & notes, rename, *⇩ Save story as text*, and *Aa Text size*.
- Stories save automatically in `data/stories/`.

## Files

- `server.py`: the web server, the KoboldCpp client, the prompts, the memory and the choice parser. Standard library only.
- `static/`: the web UI (plain HTML, CSS and JS, no build step).
- `characters.json`: the ready-made characters offered in 📚 Choose a character (add your own entries; `theme` is the genre key).
- To change the narrator's style, edit `SYSTEM_TEMPLATE` in `server.py`.
- The old `.venv` folder is no longer needed and can be deleted.

## Character pictures

Everyone in a story can have a picture: you and every other character.

- **Your own picture:** tap the round picture next to your name when starting a story, or in **Characters** (the faces in the
  top bar, or ⋯ → Characters) during a story. Phone photos are shrunk before sending. ✕ removes a picture.
- **Drawn pictures:** anyone without a picture gets a portrait drawn from their description, in the background while you
  read, never while a scene is being written. You first, then each character once they have appeared in the story.
  Removing a drawn picture makes it draw a new one.

Drawing needs an image model loaded in KoboldCpp. Without one everything works as before, with letters instead of faces.
Tested setup (RTX 3080 16 GB): the chat model as before, plus RealVisXL Lightning, about 6–10 s per portrait:

```bat
koboldcpp.exe --model "C:\AI\Models\Impish_Bloodmoon_12B.i1-Q5_K_M.gguf" --port 5001 --usecublas --gpulayers 99 --contextsize 12288 ^
  --sdmodel "C:\Users\96ron\AppData\Local\Comfy-Desktop\ComfyUI-Shared\models\checkpoints\RealVisXL_V5.0_Lightning_fp16.safetensors" ^
  --sdquant 1 --sdoffloadcpu --sdtiledvae 512
```

`--sdoffloadcpu` keeps the image model in normal RAM and borrows the GPU only while drawing, so the chat model never has
to be unloaded. Optional settings in `config.json` / `config.local.json`:

| setting | default | |
|---|---|---|
| `portraits` | `true` | `false` turns drawing off |
| `image_url` | the KoboldCpp address | a second KoboldCpp that has only the image model |
| `portrait_steps`, `portrait_cfg`, `portrait_size`, `portrait_sampler` | `6`, `2`, `768`, `Euler a` | suit "Lightning" models; a normal SDXL model wants about `25`, `6` |
| `portrait_prefix` | empty | words put first in every picture prompt, e.g. `score_9, score_8_up` for Pony models |
| `portraits_per_pause` | `3` | most pictures drawn after one scene |
| `scene_size` | `[1024, 640]` | width and height of scene pictures |

Pictures are stored in `data/pictures/` and deleted with their story.

**Scene pictures:** 🖼 *Picture this* under any scene draws that moment (about 10–20 s), using the looks of the people in
it and the genre's style. Tap the picture to see it full size; ✕ removes it, *New picture* draws another. A scene that is
rewritten or undone loses its picture.

**Who is speaking:** a paragraph where a character speaks gets their face beside it. The story is prose, so the site
guesses, and only when it's clear: the character is named in a "says" tag, right after the quote, or opens the
paragraph. When it isn't clear, no face is shown rather than a wrong one.

## Tone: how dark a story gets

Each story has a tone, picked under the genre when starting it and changed any time with ⋯ → 🎭 Tone
(it applies from the next scene):
- **Sweet & funny:** feel-good, flirty and funny; misunderstandings and jealousy, no real danger.
- **Soft dark** (default): romance first, with lots of banter and humor, plus a touch of danger, mystery and angst.
  Love interests may be dangerous to others but are never truly abusive to her; no gore or torture.
- **Dark & intense:** high stakes, real danger, villains and heavy emotions.

The tone goes into every instruction: the narrator, the secret plan and the chapter ideas. Stories from before
this setting count as Soft dark.

## How the narrator remembers

- **This chapter:** every scene of the current chapter, word for word.
- **What's true now:** the continuity record (home, relationships, facts, what happened), updated every couple of
  scenes, plus what the story revealed about each character. Both are placed right before the narrator writes.
- **Earlier chapters:** when a chapter ends, the narrator reads the whole chapter and writes its chronicle: a summary,
  the key events in order, where each relationship stands, the open threads (promises, secrets, unanswered
  questions), and a line per character, saved in their notes as "After Chapter N". Later chapters get the latest
  chronicles in full and older ones as summaries. The new-chapter screen shows the key events under *Previously…*.

## Your characters and ready-made ones

- **📚 Choose a character** (new-story screen, and Characters during a story) lists ready-made characters and the ones
  you saved, grouped by genre. Adding one copies them into the story; change anything after.
  Ready-made ones get a portrait drawn once they appear.
- **☆** on a character saves them, with their picture, to *your characters* for other stories. Saving the same name again
  updates the saved one. 🗑 in the list deletes a saved character (stories that use them keep their copy).
- **✨ Write the card from my idea:** type a one-line idea in Personality (e.g. "cold rich duke who secretly loves me") and
  the narrator writes a full personality and a goal, and a name if there isn't one. Your goal, if you wrote one, is kept.
- Saved characters live in `data/library.json`, their pictures in `data/pictures/library/`.

## Characters the narrator adds, and deaths

- **No characters set up?** The narrator invents them in its plan. They join **Characters** once they appear, and a
  background step then writes a **Personality** and **Goal** for each card from the plan and the scenes. It does this
  once; anything you write there yourself is never overwritten.
- **Deaths:** when a named character clearly dies, their card is marked **† Died** with how, their face turns grey, and
  the narrator is told they can only appear in memories, dreams or flashbacks. The card is kept, so the story still
  knows who they were. A wrong mark can be fixed by clearing the † Died field in Characters, and you can type one
  yourself too.
