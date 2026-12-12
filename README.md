# My Own Story 🥀

A private, choose-your-path story website. You pick a genre, describe what the story is about in your own words, and an AI narrator writes it with **you as the main character**. After every scene you write what you do in your own words, or, if you turn them on, pick one of **4 suggested actions**.

The narrator is your local **KoboldCpp** app. My Own Story itself needs only Python (standard library, nothing to install).

## Run it

1. Start KoboldCpp (it runs on port 5001). For example:

   ```bat
   cd /d "C:\AI"
   start "" koboldcpp.exe --model "C:\AI\Models\Impish_Bloodmoon_12B.i1-Q5_K_M.gguf" --port 5001 --usecublas --gpulayers 99 --contextsize 12288 --flashattention
   ```

2. Double-click **`start.bat`** (or run `python server.py`).
3. Open **http://localhost:8765**.

If KoboldCpp isn't up yet, the site waits and connects as soon as it is. SillyTavern can keep using KoboldCpp at the same time; requests take turns.

### Context size

`context_size` in `config.json` should match KoboldCpp's `--contextsize` (the site uses the smaller of the two). **12288 is a good fit for a 12B Q5_K_M model on a 16 GB GPU:** the model takes about 8.7 GB and 12k of context about 2 GB, leaving room to spare. Because the narrator works from a continuity record plus only the recent scenes, a prompt is usually 5–8k tokens, so a bigger context wouldn't help much. `--flashattention` makes long prompts faster and uses a little less VRAM.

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
| `recent_turns` | How many recent turns the narrator sees word for word; older ones come from the continuity record |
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
- **More ways to move on:** *⤵ Let the scene continue* (her character waits and watches), *↻ Other options* (four new choices for the same scene), or her own typed action.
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
- To change the narrator's style, edit `SYSTEM_TEMPLATE` in `server.py`.
- The old `.venv` folder is no longer needed and can be deleted.
