# Plan: Energy ⚡ and the Cat Café 🐾

Writing the story costs energy. Walking charges it up (steps from her iPhone), and a cosy cat café is where extra energy
goes: she adopts cats, feeds them and fills the café with furniture and toys. The cats are drawn in code and are animated:
they wander, nap, play and look out of the window.

Everything can be switched off with one setting (`"energy": false`), and then the app works exactly as it does today.

---

## Part 1 — Energy

### The wallet

One shared wallet, kept in `data/energy.json`:

- **Free energy: 15 ⚡ every day.** It refills at midnight and doesn't pile up, so she can always play a little.
- **Earned energy** comes from steps. It carries over with no cap; the café is where extra energy gets spent.
- Spending uses the free energy first, then the earned energy.
- A short log of the last 100 changes (`+34 ⚡ steps`, `−1 ⚡ scene`, `−60 ⚡ adopted Mochi`), shown in the energy panel.

### What things cost

| Action | Cost |
|---|---|
| A scene (write what she does, ✒ Write the story, ⏭ Continue) | **1 ⚡, whatever the length** |
| ↻ Rewrite a scene | free |
| 💡 Suggest options (also each time it runs automatically) | free |
| 🖼 Picture this | free |
| ✨ Write the card from my idea | free |
| Free: reading, edit, undo, ⑂ What if, memory, planned events, characters, automatic portraits | 0 |

- If a scene fails, or she stops it before any text appears, the energy comes back.
- Undo does not refund (otherwise rewriting would be free).
- All prices live in `config.json` under `energy_costs`, so they can be tuned without touching code.

### Running out

- The ⚡ bar is always visible at the top of a story, with the number. It pulses gently when 5 or less are left.
- At 0 the writing buttons are replaced by a friendly card: *"Out of energy — a walk would charge you up 🚶‍♀️"*, with
  **⚡ Charge up** (on her iPhone) and the time until the free energy refills.
- She can still read, edit, browse her stories and visit the café; she just can't buy anything there.

### Steps → energy

She already walks about **7,500 steps a day**, so her normal day should be enough for a normal evening of story, and
**walking more than usual** should be what really pays off:

- **Her usual steps:** 1 ⚡ for every 100 steps, up to 7,500 steps (= 75 ⚡).
- **Every step beyond that counts double:** 1 ⚡ for every 50 steps. A 30-minute walk (about 3,500 steps) adds about
  70 ⚡, nearly doubling her day.
- Up to 30,000 steps a day count.
- Leftover steps carry over (50 steps = 0 ⚡ now, but they count toward the next one).
- **Walking also helps the café:** on a day with 10,000+ steps (her usual day plus a 25-minute walk) an extra visitor cat
  turns up (see Part 3).
- **The 7,500 is a fixed setting, not her running average.** If it followed her average, walking more would raise the bar
  and she'd earn less for it. Raise it by hand later if her normal days get longer.
- The energy panel shows her progress: *"7,500 ✓ — now every step counts double"*.
- Settings: `energy_free_daily`, `energy_steps_per_point`, `energy_bonus_after_steps`, `energy_daily_step_cap`.

### 📅 My walks: her history, day by day

Tapping the ⚡ bar opens the energy panel, and **📅 My walks** in it shows her days. It's kept forever: one small entry
per day in `data/energy.json`, a few kilobytes a year.

- **A bar chart** of the last 7 days (swipe for 30 days or a year, shown by week):
  - each bar is her steps that day;
  - a dotted line at 7,500;
  - the part above the line is a brighter colour, labelled "double ⚡";
  - a 🐾 on 10,000+ days, when a visitor cat came;
  - tapping a bar shows that day.
- **A list of days**, newest first, one line each:

  | | Steps | ⚡ earned | ⚡ spent |
  |---|---|---|---|
  | Thu 18 Dec | 🚶‍♀️ 11,240 | +149 (75 + 74 double) | 32 story · 20 café |
  | Wed 17 Dec | 🚶‍♀️ 7,610 | +77 | 45 story |

  Tapping a day shows its details: when she charged up and how much each time, and what she bought at the café.
- **At the top, the highlights:**
  - this week's steps and ⚡, compared with last week ("+12% 🎉");
  - her best day ever;
  - her streak of days over 7,500 steps;
  - her total ⚡ from walking since the start.
- The steps of a day are the latest she sent from her phone. If she never charged on a day, that day shows "—" (the app
  never saw her steps). Yesterday's steps are filled in when she charges up the next morning.
- Visible on every device, including her laptop.
- Drawn with plain SVG like the rest of the page; no chart library.

---

## Part 2 — Charging from her iPhone

Apple Health can only be read on the phone itself, so a **Shortcut** on her iPhone reads her steps and sends them to the
PC.

### What she does

1. She taps **⚡ Charge up** in the app (in the energy panel, or on the out-of-energy card).
2. The iPhone switches to Shortcuts and runs "Charge Energy" by itself, which takes a second or two.
3. A banner appears: *"+34 ⚡ — 3,400 new steps"*.
4. She taps "◀" at the top-left to go back; the energy bar is already updated.

### How it works

- The button is a link: `shortcuts://run-shortcut?name=Charge%20Energy&input=text&text=<sync address>`.
- **The app hands the Shortcut the address to send to.** That address includes a one-time code that the server makes when
  she taps the button, and it works only once, for 5 minutes. So:
  - the Shortcut needs no settings, no PC address and no saved password;
  - it works on whichever address she's using (home network or Tailscale);
  - it can't be run on its own to add energy.
- The Shortcut finds today's and yesterday's steps in Health and posts them: `{"2026-12-18": 6420, "2026-12-17": 8211}`.
- The server remembers how many steps it already paid out for each day and adds only new steps. Tapping five times gives
  nothing extra, and steps walked late in the evening still count the next morning (yesterday is sent again). Days older
  than yesterday are ignored.
- It answers with the text for the banner.

### On other devices

- The button is active only on an iPhone. On her laptop (or any computer) it's greyed out: *"Charge up from your iPhone —
  energy is shared."*
- The app refreshes the energy bar whenever it comes back into view, so a charge from the phone shows on the laptop too.

### The Shortcut (built once, on her phone)

About 8 actions: get the address it was given → find the step samples for today and add them up → the same for
yesterday → put both in a dictionary → *Get Contents of URL* (POST, JSON) → show the answer as a notification. I'll write
exact step-by-step instructions with screenshots-in-words once the server side works. On the first run iPhone asks her to
allow access to steps and to allow connecting to the PC; after that it just runs.

### The test panel (only on your PC)

On `http://localhost:8765` only (she connects via your PC's network address, so she never sees it), the energy panel gets
a 🔧 section:

- set the energy to any number, add or take some;
- give back today's free energy;
- **pretend she walked** N steps today or yesterday (runs the real sync code, so you can test without the phone);
- later: gifts ("+50 ⚡ happy birthday").

---

## Part 3 — The Cat Café 🐾

A new **🐾 Café** button on the home page (and in a story's ⋯ menu). It opens a cosy café drawn as a cutaway room, like a
dollhouse: wall, floor, a big window, furniture, toys, and cats living their lives.

### A lively café

**How it's built (researched Dec 2026):** cats and furniture are SVG drawn in code, so coats can be made from traits
(no art pack has calico, tuxedo or colour-point cats, or lets fur length vary). Small idle movements (breathing, blinking,
tail) are CSS animations. Behaviour (walk to a spot, climb, pounce, chase) uses the browser's own **Web Animations**
API: the research suggested GSAP, but Web Animations does all the café needs with nothing to download. Everything pauses when the café isn't on screen, to save her battery. No
WebGL, so nothing breaks when iPhone puts the app in the background. If the hand-drawn cats look too plain, the
fallback is PixiJS with the ToffeeCraft cat pixel-art bundle (a few dollars), recoloured by palette swap.

The cats are drawn in code (SVG) from parts, so each one can move:

- **Always:** breathing, blinking, ear twitches and tail swishing, each at its own pace so they never move in sync.
- **What they do:** walk around, sit, loaf, curl up and sleep (with little *z z z*), groom, stretch, yawn, sit at the
  window watching birds, eat at the bowl, climb the cat tree, bat a yarn ball, chase each other, hide in a box.
- **The furniture decides where they go.** Each item has "spots" where a cat can be (on the cushion: sleep; at the top of
  the cat tree: sit and look down; inside the box: peek out). Each cat picks its next spot every few seconds, based on its
  personality.
- **Personalities:** lazy (sleeps a lot, loves cushions), playful (always at the toys), shy (hides in boxes and tunnels),
  curious (window, shelves, follows other cats), cuddly (comes to the front when she opens the café), greedy (hangs
  around the food bowl).
- **The window shows the real time:** sunny morning, golden evening, a night sky with stars. At night the lamps glow and
  some cats get the zoomies (with a laser toy).
- **Tapping a cat:** it looks at her, purrs (hearts float up) and maybe meows a speech bubble. A second tap opens its card.
- **Tapping a toy:** the cats near it play with it (the yarn ball rolls, the feather wand swings).

### Cats

Every cat is generated from:

- **Coat colour:** black, white, grey, orange, cream, brown, cinnamon, lilac.
- **Pattern:** solid, tabby stripes, spotted, tuxedo, bicolour, calico, tortoiseshell, colour-point (Siamese-like),
  smoke.
- **Build:** kitten, regular, chubby, long-haired (fluffy outline), with ear and tail variations (folded ears, bobtail).
- **Eyes:** green, gold, blue, copper, odd-eyed (rare).
- **Personality**, and a favourite food and toy.

That makes hundreds of different cats without drawing each one by hand. Some combinations are rare (odd eyes, calico
long-hair, lilac colour-point).

**Cat card:** name (she picks it, or taps 🎲 for an idea), personality, favourite things, an affection level (♥ 1–5), its
needs, and when it moved in.

### Getting cats: visitors and adopting

- **Her first visit** (once only):
  1. **She names the café.** The name shows on a sign over the window, and she can rename it later.
  2. **A gift box** sits in the middle of the empty café. She taps it: it wobbles, the lid pops off, and **50 ⚡** sparkle
     out into her energy bar.
  3. **Three cats are waiting at the door.** She adopts one of them for **50 ⚡** (her first purchase) and names it. The
     other two wander off; they may come back as visitors.
- **Every day 1–3 stray cats visit** and walk around among hers, with a small "visitor" tag. She can tap one and
  **adopt** it. Visitors are the same on every device (picked by the date), and they leave at midnight.
- **Prices depend on rarity:** common 30 ⚡, uncommon 60 ⚡, rare 120 ⚡, very rare 250 ⚡.
- **Rarer cats come when the café is nicer.** Every item has cosiness points; the cosier the café, the better the
  visitors. Some cats only visit with a certain item: a fluffy long-hair needs the velvet sofa, a curious cat needs the
  aquarium, a sleepy one needs the fireplace. The shop shows a hint ("loved by long-haired cats").
- **Walking brings visitors:** after a 10,000-step day an extra visitor comes, sometimes a rare one.
- **Seasonal visitors:** a kitten in a Santa hat in December, a black cat at Halloween, one in a flower crown in spring.
- **The cat album:** every pattern and colour as a silhouette until she has seen it, in colour once she's adopted one.
  Something to complete.
- **✨ Special breeds** (added after the playtest showed the album filling by month 3): 12 cats with their own looks
  that only visit once the café has what brings them. A new one visits on about 3 days in 10 (a breed she already has,
  now and then); the catnip bouquet can bring one too. Each has its own album page, which says what brings it.

  | Breed | Comes when | Price |
  |---|---|---|
  | Russian Blue | level 2 | 60 ⚡ |
  | Scottish Fold | the basket bed is in the café | 60 ⚡ |
  | Turkish Van (odd eyes, coloured head and tail) | the fish tank | 120 ⚡ |
  | The Professor (wears glasses) | the bookcase | 120 ⚡ |
  | Norwegian Forest Cat (big, tufted ears) | the fireplace | 120 ⚡ |
  | Ragdoll | level 5 | 120 ⚡ |
  | Lucky Cat (calico with a bell) | the golden bowl | 120 ⚡ + 1 🌟 |
  | Maine Coon (big, tufted ears) | level 7 | 120 ⚡ + 1 🌟 |
  | Bengal (leopard rosettes) | level 8 | 250 ⚡ + 1 🌟 |
  | Sphynx (no fur, wrinkles) | level 9 | 250 ⚡ + 1 🌟 |
  | Cloud Cat | the cloud bed | 250 ⚡ + 2 🌟 |
  | Starry Cat (twinkling night-sky coat) | the telescope | 250 ⚡ + 3 🌟 |
- **Café size:** the café holds 4 cats at first, and room upgrades make space for more.

### Looking after them (light needs)

- **Two needs per cat: 🍗 food and 🧶 fun.** Fun goes down over about 2–3 days. Food over 24–36 hours, and every cat
  has its own curve for life: some get peckish soon after a meal and then hold out, others stay full for ages and then
  get hungry all at once. A cat looks "Hungry!" below a fifth full: with one dinner a day that's at most about 6 hours
  of the day for the fastest eaters. Greedy and chubby cats eat a double portion.
- **Food:** filling the bowl puts a portion in it for every cat (1 ⚡ per cat for kibble, paying for at most 4 cats: a
  big café shares the bowl, so more cats never make care a tax). The bowl shows the food and goes down as they eat;
  a cat that isn't hungry yet leaves its share and eats it when it gets peckish (a greedy cat may get there first).
  One bowl at a time: it can be filled once it's empty and someone's peckish, so nicer food is a nicer dinner, not
  something to buy again and again, and nicer food is one special dinner a day (kibble any time). A treat from a cat's card is for that cat alone, at one cat's price, once a day. Nicer food (wet food, tuna, salmon, a birthday
  cake) costs more and also raises affection; a cat's favourite food raises it extra.
- **Fun:** playing with a toy, or a treat. Each cat's favourite toy helps the most. From 3 cats, **🧶 Playtime for
  everyone** (6 ⚡) cheers up the whole café at once.
- **When a need is low,** the cat shows it but never suffers: it sits by the empty bowl with a little fish in a thought
  bubble, or lies around looking bored. **Cats never leave, get sick or die.**
- **Petting is free** (a few times a day per cat) and slowly raises affection.
- **Affection comes day by day:** up to 3 pets a day, at least half an hour apart, and the first game of the day (alone or at playtime) warm a cat to
  her. Later games still cheer it up, but give no more love until tomorrow, so the ♥ goals of the late levels can't be
  bought in one sitting. The cat card shows what's warmed it today.
- **Affection ♥1–♥5 unlocks things:** at ♥2 it comes to the front when she opens the café, at ♥3 a trick (high-five, roll
  over), at ♥4 a special sleeping spot (on the window sill in the sun), at ♥5 a golden heart on its card and a special
  pose in the album.

### The shop

Everything in the café is something she buys. Items go into **slots**: floor spots, wall spots, the window, the ceiling.
She taps an empty slot (or a "+" in edit mode) and picks an item. Moving and swapping are free. Free dragging around the
room can come later.

| Category | Examples (price in ⚡) |
|---|---|
| **Beds and spots** | cardboard box 10, cushion 20, basket 30, window perch 40, hammock 60, heated bed 80 |
| **Cat furniture** | scratching post 25, small cat tree 60, big cat tree 150, wall shelves 70, tunnel 40, cat castle 300 |
| **Toys** | toy mouse 8, yarn ball 10, paper bag 5, feather wand 20, catnip plant 30, laser pointer 40, robot mouse 60 |
| **Café furniture** | rug 30, armchair 60, bookshelf 80, velvet sofa 150, fireplace 200, aquarium 250, piano 300 |
| **Decoration** | plants, lamps, fairy lights, paintings (of her cats!), curtains, clock: 15–80 |
| **Wallpaper and floor** | 10 of each: pastel stripes, brick, wood panels, stars, tiles, carpet: 40–120 |
| **Window view** | garden, city, sea, forest, snowy mountains, Japanese street: 80–200 |
| **Food** | kibble 2/cat, wet food 4/cat, tuna 6/cat, salmon 8/cat, birthday cake 30 |
| **For a cat** | collars, bows, bells, scarves, glasses, seasonal hats: 10–50 |
| **Café upgrades** | room for 2 more cats 300, upstairs room 800, garden 1,200, sunroom 1,500 |

- Every item has: price, cosiness points, the slot it fits, the spots it gives cats (sleep, perch, hide, play, watch) and
  which cats it attracts. All items live in one data file, so adding more is just adding entries.
- **Seasonal items** appear in the shop only during their season (Christmas tree, pumpkins, snow on the window).

### Roughly how far a day goes

| Her day | Energy | What it buys |
|---|---|---|
| Usual day, 7,500 steps | 75 + 15 free = **90 ⚡** | an evening of about 40 short scenes and feeding the cats, with some left to save |
| + a 30-minute walk, 11,000 steps | 145 + 15 = **160 ⚡** | the same evening, plus a toy and a common cat, and a 10,000-step visitor |
| + a run or a long walk, 15,000 steps | 225 + 15 = **240 ⚡** | a big purchase: a cat tree, a sofa, a rare cat in a few days |

So a normal day keeps the story going, and the café grows with the extra walking. All prices are in config files, and the
test panel makes them easy to try.

---

## Part 4 — Growing the café ⬆

The café grows in **levels**. Each level is bought like an item, but only once a short checklist is done ("have a cat
tree", "3 cats", "★20 cosy"). Every level unlocks a new row in the shop, room for more cats, and twice the room
itself gets bigger. Locked things show in the shop with a 🔒 and what opens them, so there's always a next goal in view.

### What she has to spend

| Her week | ⚡ for the café | 🌟 |
|---|---|---|
| Usual days: 90 ⚡ a day, about 40 on the story | about 50 a day | — |
| A 10,000-step day: about 140 ⚡ | about 100 | +1 |
| A week with two long walks | **about 450 ⚡** | **2** |

### 🌟 Stars: the reward for a 10,000-step day

- Every day she reaches **10,000 steps** she gets one 🌟 (the next charge-up after she passes it). One a day at most.
- Stars are rare, so they buy the big moments: café levels from level 3 up, a few special things (the cat castle, the
  golden bowl, the crown), and the 🌿 **catnip bouquet** (from level 2; 1 🌟, once a day): a rare cat comes to visit straight away.
- The ⚡ panel shows her stars and how many steps are left for today's; 📅 My walks marks star days with 🌟.

### The levels

| Level | Needs | Price | Opens |
|---|---|---|---|
| 1 · Little café | (the start) | | 4 cats; boxes, cushions, toys, rug, paintings, clock |
| 2 · Cosy café | 2 cats, 5 things in the café | 30 ⚡ | 5 cats; basket, cat tree, window perch, lamp, feather wand, tunnel, tiled and carpet floors; round mirror; collars and bows; 🍪 snacks; the 🌿 catnip bouquet |
| 3 · Neighbourhood café | the cat tree, 3 cats, ★20 cosy | 35 ⚡ | 6 cats; armchair, shelves, fairy lights, fish tank, starry wallpaper; bandanas; the reading nook can be built; 💞 best friends, 👋 regulars |
| 4 · Bookish café | the armchair, the fish tank, a cat at ♥3, ★28, **the reading nook with 2 things in it** | 40 ⚡ + 1 🌟 | 7 cats; fireplace, bookcase, hammock, wall walkway, flower crown; the garden room can be built; 🍰 well-fed cats and the 🎡 exercise wheel |
| 5 · Garden café | the fireplace, 4 cats, ★42, **the garden room with 2 things in it** | 45 ⚡ + 1 🌟 | 8 cats; fountain, flower bed, cat grass; the cat castle; the cake counter can be built |
| 6 · Famous cat café | the cat castle, 6 cats, a cat at ♥5, ★55, **the cake counter with 2 things in it** | 50 ⚡ + 2 🌟 | a golden sign, 10 cats, one more (and rarer) visitor every day, the golden bowl and the crown |

Roughly: level 2 in her first few days, level 3 in the second week, level 4 after about three weeks, level 5 after about
a month, and level 6 after two to three months (its ♥5 cat takes the longest). A test simulates a player on 450 ⚡ and
2 🌟 a week and checks those numbers, so changing a price can't quietly break the pacing.

### Wings 🏗

Level ups are cheap (30–50 ⚡ each, 400 in all; 2,260 before); what slows them down is building the café out. Every room can
grow a **wing** 400 wide to each side, bought in 🛒 Shop → 🏗 Build (120–250 ⚡, no stars), which she swipes across:

| Room | Left wing | Right wing |
|---|---|---|
| 🏠 Café | 🧁 the cake counter (level 5) | 📚 the reading nook (level 3), then 🌿 the glass garden room (level 4) |
| 🪜 Loft | 📦 the box corner | 🪟 the little balcony |
| ☀ Terrace | 🪴 the greenhouse | 🕊 the pigeon loft |
| 🛁 Spa | 🧖 the sauna | 🐟 the koi pond |
| 🔭 Attic | 📜 the star library | 🌙 the moon balcony |

A wing counts ★3 cosy by itself, has 5 places for things (the reading nook 8) (things in storage move straight in) and room for 2 more
cats in that room. From
level 4 each level needs the wing that opened last, with things in it: the nook, the garden room, the counter, then
a wing of the loft, the terrace and the spa (3 things each). The attic's wings are for after level 10. Cafés from
before wings keep the nook and the garden room they got with levels 4 and 5.

### What rooms and wings do

The server knows which rooms and wings she has, not which room each cat is in, so these work for the whole café:

| Room or wing | What it does |
|---|---|
| 🛁 The spa, 🕊 the pigeon loft, 🐟 the koi pond | each: cats get bored 12 hours later (60 → up to 96) |
| 🧁 The cake counter | one more visitor every day |
| 🪴 The greenhouse | a sprig of catnip grows every day; picking it gives every cat +2 ♥ (free) |
| 🌙 The moon balcony | from 8 in the evening to 6 in the morning a shooting star passes; a wish on it brings a rare visitor, once a night (free) |
| 📚 The reading nook, 📜 the star library | cats curl up there with a book |
| The others | space, ★3 cosy and room for 2 more cats |

The 🏗 Build tab says what each wing does.

### Small, gentle extras

| What | How it works |
|---|---|
| 🍰 Well fed (from level 4, with the wheel) | each treat adds a little roundness (card treat 0.3, a nicer bowl 0.2), play takes it off (0.3, playtime 0.2), and it halves every 3 days by itself (1.5 with the 🎡 exercise wheel; moving the wheel doesn't change what has already worn off). At 0.35 and 0.7 the cat is drawn a little rounder, naps a bit more and plays a bit less. A game or playtime with a well-fed cat gives +1 ♥. Nothing bad ever happens |
| 🍪 Snacks (from level 2) | a little crunchy snack for one cat (its card) or everyone who's ready (the cat row): 1 ⚡ a cat, paying for at most 4, +1 ♥ and a bit of roundness (0.1). 2 a day for each cat, at least 2 hours apart; it doesn't fill them up |
| 🍼 Kittens | grow up 14 days after she first has them |
| 💞 Best friends (from level 3) | two cats who get on (same personality, or lazy and cuddly, playful and curious...) and have both lived here 5 days; one each. They like the same room, sit and nap side by side, and get +1 ♥ each at playtime for everyone |
| 👋 Regulars (from level 3) | the latest 15 visitors she didn't adopt are remembered; on 4 days in 10 one comes back ("back again: visited 3 times") |
| ⛲ Cat fountain | cats drink there; each bowl holds a quarter more food, free |
| Quiet wings | the box corner (shy), the garden room's butterflies (playful, curious) and the sauna (lazy, cuddly; they wake up happy) each keep those cats from getting bored for 24 hours longer; the little balcony has a sunny spot |

### Room makeovers 🌟

Something to spend stars on that's just for fun. Each room has a whole new look (its own walls, floor and
decorations), bought once with 🌟 and then switched for free in 🛒 Shop → 🎨 Wallpaper & floor, below the wallpapers and floors (👀 Try it, next to Buy, previews it on the room for 3 seconds, locked ones too, then goes back by itself and reopens the shop; nothing is saved. Wallpapers and floors have it too). A makeover starts with its own walls and floor; a wallpaper or floor she uses afterwards goes on top and the decorations stay ("Its own walls & floor" on the card puts it back). Her things never move; "As it came" goes
back to the room's own look (in the café, her wallpaper and floor from the shop). Looks don't count for cosiness.

| Room | Look | Price |
|---|---|---|
| 🏠 Café | ❄ Winter cabin (logs, a lit garland, snow falling outside, firewood, a wreath) · 🐚 Seaside café (painted waves, a sea view with a lighthouse, a sandy floor with shells) | 3 🌟 each, from level 2 |
| 🏠 Café | 🌸 Cherry blossom (a mountain and cherry trees outside, paper lanterns, a bonsai, falling petals) | 3 🌟, from level 3 |
| 🪜 Loft | ✨ Fairy-light loft (vines and lights, glowing mushrooms, a tiny door, fireflies) | 2 🌟 |
| ☀ Terrace | 🏮 Lantern garden (sky lanterns rising, a bamboo fence, a stone lantern, a lawn) | 2 🌟 |
| 🛁 Spa | 🌹 Rose bath house (roses round the window and door, candles, bubbles, petals) | 3 🌟 |
| 🔭 Attic | 🌌 Aurora dome (dancing lights, snowy peaks, ice crystals, a cat constellation) | 4 🌟 |

### Level-up

The level card shows the checklist with ticks, the price, and only a hint of the next level ("There's a ladder in the
corner… where does it go?"): what it opens is a surprise. Buying it sets off a little celebration (sparkles, every cat
comes running), then a window shows everything that's new. The level card keeps "This level brought: …" to reread. Bigger levels build the new part of the room in
front of her eyes.

### Never running out of things to want

- **Outfits for each cat** (bought for that cat, worn from its card): collar with a bell 15, bow 20, bandana 25, flower
  crown 40, crown 50 + 2 🌟.
- **Rarer cats**: a cosier café brings rarer visitors, and the bouquet brings one on the day.
- **Treats** keep raising affection, and ♥ levels unlock tricks.
- More levels, rooms and seasonal things can be added later by adding to `cafe-catalog.json`.

---

## Part 5 — More rooms, levels 7–10, and mischief 🐾

After level 6 the café grows **upwards and outwards into separate rooms**, and the cats start causing (small, funny)
trouble that costs a little energy to put right.

### Rooms

- The café so far (the main room, with its wings) stays one room she swipes across. From level 7
  each level adds **a new room behind a door**. Room tabs above the café show each room's name and how many cats are
  in it (`🏠 Café 6 · 🪜 Loft 3 · ☀ Terrace 2`).
- **Cats move between rooms** on their own: now and then a cat walks to the door and out, and turns up in another
  room. Every room has its own wallpaper, floor, furniture places and favourite activities, so cats with different
  personalities prefer different rooms (lazy cats drift to the loft, curious ones to the terrace). A room holds at
  most 6 of her cats (2 more for each wing), so no room gets packed; at dinner the hungry ones come down to the bowl, eat in turns (six at
  the bowl at once), and those from other rooms go back up afterwards.
- Her furniture is shared: anything in storage can go in any room (the ✎ Arrange mode works per room).

| Level | Room | Max cats | Needs | Price | Opens |
|---|---|---|---|---|---|
| 7 | 🪜 **The loft** (upstairs, sloping roof, skylight) | 12 | ★60 cosy, 8 cats, 3 cats at ♥4 | 50 ⚡ + 2 🌟 | beanbags, a toy chest, a skylight hammock, a ball pit, rope bridge between beams |
| 8 | ☀ **The rooftop terrace** (sky, chimney pots, pigeons) | 14 | ★75 cosy, 10 cats, a loft wing with 3 things in it, a cat at ♥5 | 50 ⚡ + 3 🌟 | sun loungers, potted catmint, a bird bath (birds land!), a parasol, string lights at night |
| 9 | 🛁 **The cat spa** (tiles, steam, warm towels) | 16 | a sun lounger, ★95 cosy, a terrace wing with 3 things in it, 12 cats | 50 ⚡ + 3 🌟 | a heated bed, a grooming station, a towel warmer, an aquarium wall; spa days make cats happier for longer |
| 10 | 🔭 **The starry attic** (an observatory) | 20 | ★115 cosy, a spa wing with 3 things in it, 15 cats, 5 cats at ♥5 | 50 ⚡ + 4 🌟 | a telescope, a moon lamp, a cloud bed, a planet mobile; a legendary visitor once a week; the café's golden trophy |

A playtest bot playing the real game day by day (3 pets a day, playtime every 3 days) reaches level 10 on about day 69
at her pace (about 600 ⚡ and 4 🌟 a week: levels on days 2, 7, 12, 19, 28, 34, 44, 56, 69) and on about day 93 on
450 ⚡ and 2 🌟. A player who only pets once a day waits much longer for the ♥5 goals of levels 6, 8 and 10. The
pacing test's own simulation counts affection more slowly than real play, so its numbers are an upper bound. Every cosiness goal asks for about three quarters of the cosiest the café can be
by then with only the wings it needs, so it never means filling every last place with the dearest things. (A playtest showed the old prices, 1,000–2,000 ⚡, left 6–8 weeks of saving with nothing to buy;
the late levels now ask for things in the newest room instead, so she buys along the way.) The pacing test is extended to 10 levels.

### Climbing walls (simpler, and better for the cats)

- Each room gets **one dedicated climbing wall**: a fixed run of shelf places going up the wall like stairs, from a
  piece of furniture on the floor to a wide top shelf. Wall shelves, the walkway, wall hammocks and a wall bridge go
  **only** there, piece by piece. The other wall places are for pictures, the clock and so on, so they never compete.
- Cats **climb step by step**: hop from the floor (or the cat tree under it) to the first shelf, then to the next,
  and the same way down, sometimes jumping off onto the sofa or tree below.
- The **top shelf is a napping spot** (and the favourite spot of lazy cats), and two cats can sit on one long shelf.

### The cardboard box

- Cats **jump into it**, hide with their ears peeking out, pounce out at passing cats, and paw at toys from inside.
- They also **scratch and shred it**. It looks more battered over a few days (dented, torn flaps, shreds on the floor)
  and in the end it's **destroyed**: a pile of cardboard. A box can't be repaired, only replaced (10 ⚡). Cats love a
  new box: everyone comes to inspect it, it fills up every cat's 🧶 fun, and while it's out they all get bored a day later.

### Mischief and repairs

Cats with little 🧶 fun, or no scratching post nearby, get up to things. At most 2 bits of mischief a day, found when
she opens the café ("Uh-oh… Pepper scratched the armchair 🙀"), sometimes seen happening live. Nothing is ever lost
except boxes; it just looks scruffy and counts for less ★ cosy until fixed.

| Mischief | What she sees | Fix |
|---|---|---|
| Scratching furniture (armchair, cushions, rug, beds) | claw marks and fluff; less ★ cosy | 🔧 Repair: 1–3 ⚡ (1 for most things); soft things take 2–3 scratches first; sturdy things never break |
| Shredding the box | a battered box, then a pile of cardboard | buy a new box (10 ⚡) |
| Knocking over a plant or vase | soil on the floor, cat looking innocent | 🧹 Stand it back up (1 ⚡; an armchair can tip over too) |
| Crooked picture | a tilted frame | tap it to straighten it (free) |
| Hairball, every 2–5 days | a cat heaves and coughs it up while she's watching (after dinner, or soon after she opens the café), then a small mess | 🧹 Clean up (1 ⚡) |
|  | never more than 3 things to put right at once: then the cats calm down |  |

- **✂ Trim nails** (5 ⚡, on a cat's card): a short, funny scene (the cat squirms, a little "hiss!", then a treat and
  a sulk). For 4 days that cat won't scratch furniture (a ✂ shows on its card), but it still loves the box.
- A **scratching post** or cat tree near a cat makes it scratch that instead most of the time, and playing (🧶) lowers
  the chance of mischief, so taking care of the cats and buying the right things really helps.
- About 5–15 ⚡ a day goes on mischief: a small, regular way to spend spare energy.

### Changes to existing things

- The current wall places are split into the climbing-wall run and decoration places; anything already on a wall is
  moved to the right kind of place.
- The scratching post and cat tree get "scratch here" behaviour, so cats visibly use them.
- The level 6 checklist and shop stay the same; levels 7–10 add their own shop sections.

## Files

- `mos/energy.py`: the wallet, costs, refunds, step syncing, the one-time codes.
- `mos/cafe.py`: cats, needs, visitors of the day, buying, placing.
- `static/cafe-catalog.json`: every item and its price, the places in the room, coats, patterns, personalities, names.
- `static/cats.js`: draws a cat from its traits, in four poses, with its idle animation.
- `static/cafe-art.js`: the room (window by time of day, door, sign) and every item.
- `static/cafe.js`, `static/cafe.css`: the café screen, what the cats do, the first visit, the shop, arranging, feeding.
- `data/energy.json`, `data/cafe.json`: her wallet and her café.
- Tests in `tests/test_energy.py` and `tests/test_cafe.py`: costs, refunds, step syncing never paying twice, needs going
  down over time, visitors being the same on every device.

## Order of work

Done: 1 (energy), 2 (charging from the iPhone, My walks), 3 (the café's first version), 4 (visitors and care) and the
café levels with 🌟 stars (Part 4).

1. **Energy:** the wallet, costs on every action, the ⚡ bar, the out-of-energy card, refunds, and the test panel. Test
   it all on your PC.
2. **Charging from the iPhone:** the sync address with a one-time code, the ⚡ Charge up button (greyed out off the
   iPhone), the Shortcut instructions, and 📅 My walks. Then test it on her phone.
3. **Café, first version:** the room with its day and night window, the first visit (naming the café, the gift box with
   50 ⚡, choosing and naming her first cat for 50 ⚡), the
   animated cats (walk, sit, sleep, groom, tail, blink), petting, the food bowl, and about 15 items with slots.
4. **Visitors and care:** daily visitors, adopting, rarity and prices, the needs, affection levels, and the album.
5. **More content, little by little:** more items, wallpapers, window views, cat accessories, seasonal events, room
   upgrades.
6. **Later ideas:**
   - bring one of her cats into a story as a character (only when she chooses);
   - a café photo to share;
   - soft purr and meow sounds (off by default);
   - rain and snow on the window;
   - cats reacting to each other (play-fighting, cuddling together).

## Still open

- **How much does she play in an evening?** The numbers assume about 40 short scenes. If it's much more or less, the
  100-step rate should change so a usual day still covers it.

## Decided

- **Playing on the PC costs energy too**, like on any other device: one shared wallet. Only the 🔧 test panel is
  PC-only.
- **She names the café** on her first visit.
- **Starting gift:** a gift box with 50 ⚡ on her first visit, and her first cat costs 50 ⚡.
- **Steps:** her usual 7,500 a day covers a normal evening; steps beyond that count double.
