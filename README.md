# My Own Story 🥀

A private, interactive story website. You pick a genre and describe the story in your own words. Then you write what you
do, the narrator writes what happens next, and so on: **you play one of the characters, and you are the author**. The narrator has no
plot or ending of its own in mind.

The narrator is a local language model that My Own Story runs itself, on the GPU, with
[llama-cpp-python](https://github.com/abetlen/llama-cpp-python). KoboldCpp is no longer needed for the story.

## Run it

1. Double-click **`start MyOwnStory.bat`** (it runs `.venv\Scripts\python server.py`).
2. Open **http://localhost:8765**. The narrator is ready about 15 seconds after the start.

The project's `.venv` has llama-cpp-python built for CUDA, plus the CUDA runtime from pip (`nvidia-cuda-runtime-cu12`,
`nvidia-cublas-cu12`); `mos/llm.py` points Windows at those DLLs. Use that Python, not the system one.

### The models

Every story has its own narrator: pick it on the new-story screen (*Who narrates?*) or in a story's ⋯ → 🤖 Narrator.
The picker shows each model's description and what to expect. Changing applies from the next scene.

| Model | File | |
|---|---|---|
| **Impish Bloodmoon 12B** (the default) | `C:\AI\Models\Impish_Bloodmoon_12B.i1-Q5_K_M.gguf` | bold, playful, goes dark easily |
| **Mag-Mell R1 12B** | `C:\AI\Models\MN-12B-Mag-Mell-R1-Q5_K_M.gguf` | calmer, more literary prose |
| **Rudy Nemo 12B** | `C:\AI\Models\Rudy-Nemo-12B-v1-Q4_K_M.gguf` | witty, teasing dialogue (only a Q4_K_M exists; uses the Mistral format but follows ChatML well) |

All are Mistral-Nemo 12B and run equally fast on the RTX 3080 (16 GB), measured with `tests/bench.py` on a
7,800-token story: about **40 tokens/s** while writing, 4.7 s to read the whole story the first time, then under 0.1 s
to start the next scene. Only one model fits on the GPU, so the first scene after switching to a story with the other
model waits about **7–10 s** while it loads. Nothing is loaded at start: opening a story loads its model in the
background, and after `idle_unload_minutes` (30) with nothing to do it leaves the GPU again.

`tests/compare.py` plays the same short romance-comedy with each model, to compare them. Tried and left out:
Celeste V1.9 (past tense, speaks for the reader), Gutenberg Lyra4 DARKNESS (loses track of who is in the scene);
Gemma 4 12B doesn't use ChatML.

**Adding a model:** any GGUF that uses the **ChatML** format (`<|im_start|>`) works. Add it to `"models"` in
`config.json` with a `name`, its `file`, an `about` line and a few `expect` words for the picker. An entry can also set
its own `temperature`, `min_p`, `top_p`, `repeat_penalty`, `dry_multiplier` or `banned_phrases`. Models whose file is
missing don't show up.

- **16384** tokens of context hold the whole story for a few dozen scenes (the longer the scenes, the fewer); after that its
  earlier scenes are summed up. It takes about 11.5 of the 16 GB with the model.
- The model keeps two caches in that memory, one for the story and one for the small questions memory asks in the
  background, so going back to the story doesn't mean reading it all again (what KoboldCpp's `--smartcache` did).
- Banned phrases work as they did in KoboldCpp: when one appears, the narrator backs up and writes something else.

## The narrator on your PC, the rest on another computer

The app can run in two parts. The **main part** (`server.py`: the page, the stories, energy and the café) can be on a computer
without a GPU that is always on, such as a NAS. It only needs Python, no packages. The **narrator** (`narrator.py`) stays
on the PC with the GPU. It keeps nothing: it gets a prompt and sends text back.

1. On the PC, double-click **`start Narrator.bat`**. It gets the newest version with `git pull` and starts the narrator.
   The first time it prints a `narrator_key` line: put that in `config.local.json` and start it again.
2. Allow port 8770 through the PC's firewall, only for the computer with the main part (an **admin** PowerShell; put in its address):

   ```powershell
   New-NetFirewallRule -DisplayName "MyOwnStory narrator" -Direction Inbound -Protocol TCP -LocalPort 8770 -RemoteAddress 192.168.1.30 -Action Allow -Profile Private
   ```

3. On the other computer, put the PC's address and the same key in `config.local.json`, and start `server.py`:
   `{ "narrator_url": "http://192.168.1.20:8770", "narrator_key": "...", "password": "..." }`

Give the PC a fixed address in your router. Both parts need the same entries in `"models"`; the files only have to be on the PC.

- **The PC is off, or the narrator isn't running:** the page says the narrator is *not connected*, and why. (*Asleep* means it's
  connected and wakes when a story is opened; *resting* means you switched it off.) Reading, the café and charging energy still work. It
  notices within about half a minute that the PC is gone or back. A scene that was being written fails and costs nothing.
- **⏻ Switch the narrator off** still works, and the PC remembers it when the main part restarts.
- **Versions:** if the two parts are too different to work together, the page says so. Restart the narrator to update it.
- The key and the text cross your home network unencrypted, so keep port 8770 closed on your router.

With `narrator_url` empty (the default) everything runs in one program, as before.

### On a NAS, with Docker

Every push to `main` is tested on GitHub (`.github/workflows/build.yml`). If all tests pass, it publishes the image
`ghcr.io/ronenisgreat/myownstory` with the build's number and as `latest`. It's for Intel and AMD computers, such as a Synology DS220+.
It holds only the main part, without data or `config.local.json`.

On the NAS, one folder has everything:

- `compose.yaml`: from `nas/compose.yaml`.
- `.env`: from `nas/.env.example`, with your time zone (her new day starts at midnight there) and who owns the folder.
- `data`: the `data` folder, with `config.local.json` in it (`password`, `admin_password`, `narrator_url`, `narrator_key`).

- `update.sh`: from `nas/update.sh`. A task in Control Panel > Task Scheduler runs it every 15 minutes as root
  (`sh /volume1/docker/myownstory/update.sh`). When there's a new version, the app finishes the scene it is writing, her data
  is copied to `backups` (the newest 20 copies are kept, without `config.local.json`) and the new version starts. `update.log`
  says what it did. The script doesn't update itself: after a change to it, copy it again.

To go back to an earlier version, put its number in `VERSION` in `.env` and run the task; the number stays until you change it
back to `latest`. Only one copy of the app may use her data: stop the old one before you copy `data`.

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

## Features

- **⚡ Energy.** Writing costs a little energy, and walking earns it (tap ⚡ at the top for details). Every day starts with
  15 free ⚡; a scene costs 1, whatever its length; ↻ Rewrite, 💡 options, 🖼 Picture this and ✨ a character
  card are free. Reading, editing, undo, memory and planning are free, and if a scene fails the energy comes back. Steps earn
  1 ⚡ per 100, and every step beyond 7,500 a day counts double. Logged in as admin (`admin_password`), the ⚡ panel
  also has a 🔧 test section: set the energy and 🌟, pretend she walked, make a sync link to try from PowerShell.
  `"energy": false` turns it all off. The plan for the cat café is in `docs/plan-energy-and-cat-cafe.md`.
- **⚡ Charge up from her iPhone.** Apple Health can only be read on the phone, so a Shortcut called **Charge Energy**
  adds up today's steps and sends the number here. The ⚡ Charge up button runs it with a one-time address that works
  once, for 5 minutes, so the Shortcut needs no password and can't add energy on its own. Steps already paid for never
  count twice; a day's steps can only be charged on that day. To make the Shortcut, open the ⚡ panel and tap
  📱 *Set up the Shortcut* (4 actions, once). Then share it from that iPhone (in Shortcuts: long-press it → Share → Copy
  iCloud Link) and put the link in `config.local.json` as `"shortcut_link"`: the setup window then shows a one-tap
  **＋ Add the Shortcut** button for any other iPhone. On other devices the Charge up button is greyed out; the energy is
  shared, so it shows there too.
- **🐾 The cat café** (on the home page, or ⋯ → 🐾 My café in a story): somewhere to spend spare energy. The first
  visit: she names the café, opens a gift box (+50 ⚡) and adopts one of three cats waiting by the door (50 ⚡). Cats are
  drawn from their traits (coat, pattern, eyes, fur, ears, tail, size) and live their own lives: they nap on cushions,
  climb the cat tree, hide in the box, watch the window, pounce on toys and come to say hello. Tap a cat to pet it. Her
  cats are also in a row under the café, with food and fun bars and 🍗/🧶 when hungry or bored: tap one for its card. 🛒 Shop sells furniture, toys, wall things, wallpapers and floors (only what she can buy now and at the next level; the rest stays hidden until then); ✎ Arrange moves them between
  places. Each cat gets hungry in its own way over 24–36 hours (some peckish soon after a meal, others full for ages
  and then hungry all at once; greedy and chubby cats eat a double portion), and they get bored over 2–3 days, and show
  it, but nothing bad ever happens if she's away: 🍽 Feed fills the bowl with a portion for every cat, drawn with the
  food she chose and going down as they eat; whoever isn't hungry yet leaves their share and eats it when peckish.
  One bowl at a time, filled once it's empty and someone's peckish: kibble (1 ⚡ per cat) or something nicer up to
  salmon (8 ⚡) that warms them to her, their favourite most of all; she pays for at most 4 cats. A cat's card has a
  treat of its favourite food just for that cat (one cat's price, one a day). 🧶 Play on a cat's card (2 ⚡)
  cheers it up; from 3 cats, 🧶 Playtime at the start of the cat row (6 ⚡) cheers up every cat at once. From a cat at ♥2, 👋 Pet everyone (free) gives every cat a stroke. Affection goes from ♥1 to ♥5: at ♥2 a cat comes
  to say hello when she opens the café, at ♥3 it does a trick when petted, at ♥4 it naps in the sun on the window
  sill, at ♥5 it gets a golden heart. Petting is free any time (up to 3 pets a day warm a cat, at least half an hour apart). From level 2, 🍪 snacks (1 ⚡ a cat, +1 ♥) from a cat's card or for everyone from the cat row: 2 a day for each cat, two hours apart, and the first game of the day (alone or at playtime) warms a cat too; later games just cheer it up.
  **Visitors:** 1–3 stray cats visit each day (the same on every device, gone at midnight) and she can adopt them:
  30, 60, 120 or 250 ⚡ by rarity. A cosier café brings more and rarer visitors, things in it draw in the cats who
  like them, a 10,000-step day brings one more, and December brings a kitten in a Santa hat. ✨ **Special breeds** (12, from
  `breeds` in `static/cafe-catalog.json`): a Russian Blue, a Scottish Fold, a Maine Coon, a Sphynx, a Starry Cat and
  more, each with its own look, that only start visiting once the café reaches a level or has a certain thing in it
  (the fireplace brings the Norwegian Forest Cat, the telescope the Starry Cat). A new breed visits on about 3 days in
  10; the later ones cost 🌟 as well as ⚡. 📖 Album: every kind of cat she has met, with the ones she adopted marked
  ♥; the special breeds page shows what brings each one. The window follows the time of day. Everything stops while
  the café isn't on screen.
- **⬆ Café levels** (tap the level chip under the café): the café grows from level 1 (Little café) to 10 (The starry
  attic). Each level is bought once its checklist is done (a cat tree, 3 cats, ★20 cosy…) and opens new things in the
  shop (locked ones show 🔒 and what opens them) and room for more cats. Level ups cost 30–50 ⚡ (and from level 4
  1–4 🌟). 🏗 **Wings** (🛒 Shop → 🏗 Build, 120–250 ⚡): every room can grow 400 wider to the left and right, which she
  swipes across: the café gets a reading nook and a glass garden room to the right and a cake counter to the left, and
  each upper room a wing on each side (a box corner and a little balcony for the loft, a greenhouse and a pigeon loft
  for the terrace, a sauna and a koi pond for the spa, a star library and a moon balcony for the attic). A wing brings
  ★3 cosiness, new places for things and room for 2 more cats in that room. From level 4 a level needs the newest wing built, with
  things in it. Some rooms and wings do something: the spa, the pigeon loft and the koi pond each keep cats from
  getting bored for 12 hours longer; the cake counter brings one more visitor a day; the greenhouse grows catnip to
  pick once a day (+2 ♥ for every cat); from the moon balcony a shooting star passes at night, and a wish on it brings
  a rare cat; and cats curl up with a book in the reading nook and the star library. The box corner, the garden room's
  butterflies and the sauna keep shy, playful and curious, and lazy and cuddly cats from getting bored for a day longer;
  the little balcony has a sunny spot for naps. From level 4, treats show: a well-fed cat gets a little rounder, and
  play or the 🎡 exercise wheel slims it down again (a game with a well-fed cat gives +1 ♥). It wears off by itself,
  and nothing bad ever happens. Kittens grow up after two weeks. From level 3, cats who get on become best friends after five days
  together: they like the same room, sit and nap side by side, and get +1 ♥ each at playtime for everyone. From level 3, a visitor
  she didn't adopt may come back another day ("back again: visited 3 times"). With the cat fountain, each bowl goes a
  quarter further. 🌟 **Room makeovers** (🛒 Shop → 🎨 Wallpaper & floor): a whole new look for a room (walls, floor and
  decorations), bought once for 2–4 🌟 and switched for free (👀 Try it shows the room that way for 3 seconds before she buys; wallpapers and floors have it too): a winter cabin, a seaside café or cherry blossom for the
  café, fairy lights for the loft, lanterns on the terrace, a rose bath house for the spa and an aurora over the attic. Her things stay where they are, and in the café she can put another wallpaper or floor on top of a makeover.
  🎀 Outfits for each cat (collar, bow, bandana, flower crown, crown, and four bought only with 🌟: pearls, a wizard hat, a starry bow tie and a halo)
  from its card.
- **🚪 More rooms** from level 7: the loft, the rooftop terrace, the cat spa and the starry attic, each behind a door
  with its own things to buy. Tabs above the café switch rooms and show how many cats are in each; cats wander from
  room to room by themselves, at most 6 of hers in a room. At dinner the hungry ones come down to the bowl, eat six at
  a time, and then go back up to their rooms. Every room has a climbing wall: shelves, the walkway, the wall hammock and the rope
  bridge go only there, and cats hop up a step at a time and nap on the top.
- **🙀 Mischief** from level 2, up to a couple of times a day, and never more than 3 things to put right at once (then
  the cats calm down). Soft furniture takes 2–3 scratches before it shows; a scratched thing counts for less ★ until
  mended for 1–3 ⚡ (1 for most things). A tipped-over armchair or a knocked-over plant is 1 ⚡ to stand back up, a crooked picture free (tap it). Two free ones: a cat stuck on top of the climbing wall (tap it to help it down, and it loves you a little more; it gets down by itself after a day), and zoomies that bat a toy under the furniture (tap the ❓ to fish it out). Big sturdy things (the fireplace, bookcase, aquarium, cat tree…)
  never get damaged. Cardboard boxes get more battered every time and end up shredded: a new one is 10 ⚡, but it cheers every cat up, and with a box in the café they all get bored a day later. Bored cats
  do more of it; a scratching post, the cat tree and playtime do less. **✂ Trim nails** on a cat's card (5 ⚡, 3 ⚡ with
  the spa's grooming station) stops it scratching furniture for 4 days (7 with the grooming station). Tap anything
  with claw marks to fix it; the bar under the café shows how many things need fixing. 🤢 **Hairballs:** every 2–5 days a cat
  coughs one up, always while she's watching (after dinner, or a little after she opens the café). Tap it to clean it up for 1 ⚡.
- **🌟 Stars:** every 10,000-step day gives one, at the next charge-up. They pay for café levels from level 3, the cat
  castle, the golden bowl, the crown, and the 🌿 catnip bouquet (from level 2, once a day: a rare cat visits straight away). The ⚡
  panel shows how many she has and how many steps are left for today's; 📅 My walks marks star days.
- **📅 My walks** (in the ⚡ panel): her steps per day for 7 days, 30 days or a year, the energy each day brought and what
  was spent, her streak of days over 7,500 and her best day. Kept forever.
- **Short turns.** *How much to read each turn?* on the new-story screen, or ⋯ → ¶ Scenes during a story: **Short** (the
  default, a few lines, like a conversation), **Medium** or **Long** (a full page). It applies from the next scene.
- **Planned events.** 📅 *Plan an event*: write something you want to happen later, and when: in the next scene, in about
  3 or 8 scenes, much later, or *When…* something is true ("we're finally alone at the cabin"). The narrator isn't told
  before its time, so it can't give it away. ▶ makes it happen in the next scene, ✎ edits it, ✕ removes it.
- **Change a scene** with the tools under it:
  - **↻ Rewrite:** another version, with a hint if you like ("funnier", "he wouldn't apologize"). Every version is kept:
    **‹ ›** goes back and forth until you continue the story.
  - **⋯ → ✎ Edit:** fix the text yourself, also in older scenes and in what you wrote. The narrator goes on
    from there on.
  - **⋯ → ⑂ What if…:** a copy of the story up to that scene, to take somewhere else. The original stays as it is.
- **Three ways to go on.** Write what you do; tap **✒ Write the story** to write the next piece of the story itself; or tap
  **⏭ Continue** to let the others act.
- **A memory you can see and correct.** ⋯ → 🧠 *Memory & wishes* (see *How the narrator remembers*).
- **Your wishes.** In the same window: anything the narrator must always respect, such as things to avoid.
- **Genres with their own look.** Romance 🥀, Fantasy RPG ⚔️, Sci-fi 🚀, Mystery & thriller 🔍, Horror 🕯️ and General
  fiction 📖 each have their own colours, fonts and icon.
- **🎨 Looks.** Don't like a genre's look? Pick another: on the home page for everything (on that device), when starting a
  story, or in a story's ⋯ menu for that story only. There are twelve: the six genre looks, plus Cherry blossom and Daylight
  (light), Lavender dusk, Moonlit sea, Deep forest and Midnight (black, for reading in bed).
- **The world.** By default the present-day real world, without magic. Type any setting or tap a quick pick.
- **How dark?** Only in Romance, under the genre or in ⋯ → 🎭 Tone: **Sweet & funny** (no real danger), **Soft dark** (the
  default: a dangerous world where people get hurt or killed, but you are never in real danger yourself) or **Dark & intense** (the
  same kind of world and a dangerous love interest, but you can be in danger too). In the other genres
  the narrator gets no instructions about tone: it follows your story, your characters and your wishes.
- **Ideas when you're stuck.** 💡 *Suggest options* gives four things you could do; ↻ gives four others. To get them after
  every scene, turn on ⋯ → *Suggested actions*.
- **Several stories at once** (☰ Stories). Scenes keep writing on the server even if you switch away or close the browser.
- **Text you can select**, copy and translate. 📋 copies a scene.
- **⋯ menu:** undo, rename, save the story as text, text size.

## How the narrator remembers

It is kept simple on purpose, like a plain role-play chat: the narrator reads **your characters, your notes and wishes, and the
whole story word for word**. It doesn't write down facts, add characters or decide that someone died, because a wrong note
is repeated in every scene after it.

Only when a story nearly fills what the model can read (`context_size`, after a few dozen scenes: sooner with long ones, later with short ones) is it compacted, the
way Claude does it with a long conversation: the recent scenes stay word for word, and everything before them becomes one
summary, a short paragraph for each batch of scenes. The next time, the scenes since then are added to it. What is already
there isn't rewritten, because a small model loses or invents details when it redoes a big summary. Only when the summary itself gets very long (after some 170 scenes) is its oldest half
made shorter, a few paragraphs at a time.

⋯ → 🧠 *Memory & wishes* shows the summary (✎ corrects it, ✕ forgets it) and holds your own notes: anything you add there is
always in front of the narrator. A correction is carried into the next summary. Undoing or changing an old scene goes back
to the summary from before it. You can still read every scene.

## Characters

- **Add them** when starting a story or in ⋯ → 👥 *Characters*. Describe what they're like and how they treat you; they
  react in character. Someone you add during a story soon enters it.
- **✨ Write the card from my idea:** type one line ("cold rich duke who secretly loves me") and the narrator writes the
  full description, and a name if there isn't one.
- **🎭 You play one of them.** Tap *Play as them* on anyone, when starting a story or later. If you switch during a story,
  the narrator plays the one you were, and earlier scenes stay as they are.
- **Every story has its own characters.** The narrator only knows those. Adding one from 📚 puts a copy in the story.
- **👥 My characters** (on the home page) keeps characters between stories: create, edit or delete them, and **▶** starts a
  story with one. In a story, **☆** saves someone there with their picture, yourself included. Changing a saved
  character doesn't change stories they're already in.
- **📚 Choose a character:** add a ready-made one or one of yours to a story, or tap *🎭 Play* to be them.
- **People the narrator brings in** stay part of the story, but only get a card if you add one.
- **Deaths:** fill in † Died on someone's card and they only appear in memories or dreams from then on.

### Character pictures

Everyone can have a picture: tap the round picture to choose your own. Without one there's a letter. A character's face is
shown beside a paragraph when it's clear that they are the one speaking.

The app no longer draws pictures itself: `image_url` is empty. (With the narrator on this same PC it can still use an image
server with an A1111-style API, if you put its address there.)

## Settings

`config.json` has the settings. Put the real password in **`config.local.json`**, which git ignores:
`{ "password": "your-secret-here" }`. Anything in there overrides `config.json`. `STORY_PASSWORD`, `STORY_NARRATOR_URL`, `STORY_NARRATOR_KEY` and a few others
(see `mos/config.py`) can also be set as environment variables. Restart the server after a change.

| Key | Meaning |
|---|---|
| `model`, `models` | The default narrator, and every model she can choose (see *The models*) |
| `narrator_url` | Where the narrator runs, when that's another computer: `http://192.168.1.20:8770`. Empty: in this same program |
| `narrator_key` | The password between the two parts, the same in both. Only in `config.local.json` |
| `narrator_port` | Where `narrator.py` listens (8770) |
| `gpu_layers`, `flash_attention` | 999 (all of the model on the GPU), `true` |
| `context_size` | How much the narrator reads at once (16384) |
| `idle_unload_minutes` | The model loads when a story is opened (not at start) and leaves the GPU after this many minutes with nothing to do (30; `0` keeps it loaded) |
| `host`, `port` | Where the site is served |
| `password` | Login password; `""` turns the login off. A browser stays logged in for 90 days |
| `admin_password` | A second password, for you: stories cost no energy, the ⚡ panel shows the 🔧 test section, and you can switch the narrator off (to play a game) and on. Put it in `config.local.json` |
| `temperature`, `top_p`, `min_p`, `repeat_penalty` | Creativity and sampling |
| `dry_multiplier` | Strength against repeated passages (`0` turns it off) |
| `banned_phrases` | Worn-out phrases the narrator can't use. Add the ones that annoy you, but never one that starts with a word it needs: banning "eyes sparkling" produced "blue yeux" |
| `portraits` | `false` turns automatic portraits off |
| `portraits_per_pause` | Most portraits drawn after one scene (3) |
| `portrait_steps`, `portrait_cfg`, `portrait_size`, `portrait_sampler` | 6, 2, 768, `Euler a`: right for "Lightning" models; a normal SDXL model wants about 25 steps, cfg 6 |
| `portrait_prefix` | Words put first in every picture prompt, e.g. `score_9, score_8_up` for Pony models |
| `scene_size` | Size of scene pictures, `[1024, 640]` |
| `image_url` | The image server for pictures (`""`, the default, turns drawing off) |
| `energy` | `false` turns energy off: everything is free |
| `energy_free_daily` | Free energy every day (15); it doesn't pile up |
| `energy_steps_per_point`, `energy_bonus_after_steps`, `energy_daily_step_cap` | 100 steps = 1 ⚡; beyond 7,500 steps a day they count double; up to 30,000 count |
| `energy_star_steps` | 10,000: a day with this many steps gives a 🌟 |
| `energy_costs` | What each action costs |
| `shortcut_link` | The shared iCloud link of the Charge Energy Shortcut, for one-tap setup on another iPhone |

## Files

- `server.py`: the web server and the job that writes a scene.
- `narrator.py`: the narrator as its own program. `mos/remote.py`: how the main part uses it.
- `Dockerfile`, `nas/`, `.github/workflows/build.yml`: the main part as a Docker image, for a NAS.
- `mos/turns.py`: what you wrote and the versions of a scene.
- `mos/prompts.py`: what the narrator is told. Change its style in `SYSTEM`.
- `mos/energy.py`: the energy wallet, what things cost, steps.
- `mos/cafe.py`, `static/cafe-catalog.json`: the cat café and everything in its shop. `static/cats.js`,
  `static/cafe-art.js`, `static/cafe.js`: drawing the cats and the room, and what the cats do.
- `mos/memory.py`: how a story is remembered. `mos/events.py`: planned events.
- `mos/questions.py`: the small questions memory and events ask the model, with worked examples.
- `mos/people.py`, `mos/pictures.py`, `mos/store.py`, `mos/llm.py`, `mos/text.py`, `mos/config.py`: characters,
  pictures, story files, the model and whose turn it is on the GPU, text helpers and settings.
- `static/`: the page (plain HTML, CSS and JS, no build step).
- `characters.json`: the ready-made characters (`theme` is the genre key).
- `data/`: stories, pictures, saved characters, energy and the café. Back this up.

### Tests

```powershell
python -m unittest discover tests
```

These take a few seconds and don't load a model. `.venv\Scripts\python tests\play.py` and `tests\long_play.py` play
stories against the real model (a few minutes) and print what it wrote and what it remembered; `tests\bench.py` times
every model on your longest story. `sh tests/image.sh IMAGE` tries out the Docker image,
`sh tests/test_update.sh` the NAS's update script.
