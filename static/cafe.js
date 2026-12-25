// The cat café 🐾: her cats living their lives in a cosy room she furnishes with spare energy.
// The room is one SVG (cafe-art.js draws it, cats.js draws the cats). Each cat is an Actor that keeps choosing what to
// do next from its personality and what's in the room: nap on a cushion, climb the cat tree, hide in the box, watch
// the window, pounce on a toy, come to say hello. Everything stops while the café isn't on screen.
// From level 7 the café has more rooms (tabs above it). One room is drawn at a time; cats wander between rooms through
// the door. Cats also get up to mischief (the server decides what), which she puts right by tapping it.
/* global CatArt, CafeArt, api, post, toast, oops, esc, show, refreshEnergy, energy, num, $, applyTheme, stopWatching, state */
/* exported Cafe */
const Cafe = (() => {
  const WALL = 600, FLOOR = { x0: 70, x1: 730, y0: 645, y1: 965 };
  const ITEM_K = 1.45, WALL_K = 1.25;  // furniture next to cats that are 1.5× their drawing
  const BOWL = { x: 330, y: 950 }, DOOR = { x: 104, y: 622 }, GIFT = { x: 420, y: 820 };
  const WAIT = [{ x: 230, y: 715 }, { x: 400, y: 760 }, { x: 570, y: 715 }];
  const NS = "http://www.w3.org/2000/svg";
  const STOP = new Error("interrupted");
  const depthScale = (y) => 0.72 + ((Math.max(WALL, y) - WALL) / 400) * 0.45;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const clampX = (x) => Math.min(FLOOR.x1, Math.max(FLOOR.x0, x));
  const clampY = (y) => Math.min(FLOOR.y1, Math.max(FLOOR.y0, y));
  const T = (x, y) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  const node = (tag, attrs = {}, html = "") => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (html) n.innerHTML = html;
    return n;
  };

  let CAT = null;  // the catalog
  let st = null;   // the café, as the server has it
  const S = { svg: null, ly: {}, actors: new Map(), spots: [], paused: true, open: false, arranging: false, ticker: null, uid: 0,
    area: "main", where: JSON.parse(localStorage.getItem("cafe-where") || "{}") };  // the room on screen; which room each of her cats is in
  const areaOf = (slot) => CAT.slots[slot].area || "main";
  const areaInfo = (id) => CAT.areas.find((x) => x.id === id);
  const myEnergy = () => (energy.v && energy.v.on ? energy.v.total : Infinity);
  const inView = (slot) => areaOf(slot) === S.area && (!CAT.slots[slot].wing || st.wings.includes(CAT.slots[slot].wing));
  // The wings she has built for a room, and how far the room reaches: 0–800, plus 400 to the left for a left wing and
  // 400 to the right for each right wing.
  const wingsIn = (area) => CAT.wings.filter((w) => w.area === area && st.wings.includes(w.id));
  function span(area = S.area) {
    const w = wingsIn(area);
    return { x0: w.some((x) => x.side === "left") ? -400 : 0, x1: 800 + 400 * w.filter((x) => x.side === "right").length, wings: w.map((x) => x.id) };
  }

  // ---------------------------------------------------------------- pausing (battery)
  function setPaused(p) {
    S.paused = p;
    if (!S.svg) return;
    S.svg.classList.toggle("paused", p);
    if (!p && S.wakeAll) { S.wakeAll(); S.wakeAll = S.resume = null; }  // cats that waited for the café to come back
    for (const a of S.svg.getAnimations({ subtree: true })) p ? a.pause() : a.play();
  }
  function wait(ms, actor) {
    return new Promise((res, rej) => {
      let left = ms, last = performance.now();
      const tick = () => {
        if (actor && actor.stop) return rej(STOP);
        const now = performance.now();
        if (!S.paused) left -= now - last;
        last = now;
        if (left <= 0) return res();
        const t = setTimeout(tick, S.paused ? 1000 : Math.min(200, left));
        if (actor) actor.wake = () => { clearTimeout(t); rej(STOP); };
      };
      tick();
    });
  }

  // ---------------------------------------------------------------- a cat in the room
  class Actor {
    constructor(cat, mode = "home") {
      this.cat = cat; this.mode = mode;  // home: lives here; waiting: at the door on her first visit; visitor; leaving
      this.k = (cat.build === "kitten" ? 0.8 : cat.build === "big" ? 1.12 : 1) * 1.5;  // cats are drawn about 70 high; the room is 1000
      this.facing = 1; this.spot = null; this.queue = []; this.alive = true;
      this.g = node("g", { class: "actor" });
      this.inner = node("g");
      this.inner.innerHTML = CatArt.svg(cat, `a${++S.uid}`);
      this.art = this.inner.querySelector(".cat");
      this.g.append(this.inner);
      if (mode === "visitor") this.tagOn();
      this.g.addEventListener("click", (e) => { e.stopPropagation(); onTap(this); });
    }
    tagOn() {
      const stars = "✦".repeat((CAT.rarity.find((r) => r.id === this.cat.rarity) || { stars: 1 }).stars);
      const breed = breedOf(this.cat.breed);
      const text = (this.cat.legend ? "👑 " : this.cat.lure ? "🌿 " : this.cat.walk ? "🚶‍♀️ " : breed ? "✨ " : this.cat.hat ? "🎄 " : this.cat.regular ? "👋 " : "") + (breed ? breed.name : this.cat.regular ? "back again" : "visiting") + " " + stars;
      const w = text.length * 7.4 + 20;
      this.tag = node("g", { class: "visitor-tag rarity-" + this.cat.rarity },
        `<rect x="${-w / 2}" y="-13" width="${w}" height="24" rx="12"/><text y="4" text-anchor="middle">${esc(text)}</text>`);
      this.g.append(this.tag);
      if (this.x != null) this.put(this.x, this.y, this.s, this.depth);
    }
    tagOff() { if (this.tag) { this.tag.remove(); this.tag = null; } }
    put(x, y, s = depthScale(y), depth = y) {
      Object.assign(this, { x, y, s, depth });
      this.g.style.transform = T(x, y);
      this.inner.style.transform = `scale(${(s * this.k * this.facing).toFixed(3)}, ${(s * this.k).toFixed(3)})`;
      this.placeTag();
    }
    placeTag() {  // the visitor tag floats just over the cat, however it's lying
      if (!this.tag || this.s == null) return;
      const h = { sit: 112, walk: 98, loaf: 70, sleep: 58 }[this.art.dataset.pose] || 100;
      this.tag.setAttribute("transform", `translate(0 ${(-h * this.s * this.k).toFixed(1)}) scale(${(this.s * 1.7).toFixed(3)})`);
    }
    pose(p, ...cls) {
      this.art.dataset.pose = p;
      this.placeTag();
      this.art.classList.remove("walking", "running", "grooming", "yawning", "eating", "crouch", "happy", "highfive", "scratching", "heaving", "retching");
      if (cls.length) this.art.classList.add(...cls.filter(Boolean));
    }
    face(dir) { if (dir) { this.facing = dir; this.put(this.x, this.y, this.s, this.depth); } }
    liveDepth() {
      if (!this.anim || !this.moving) return this.depth;
      const p = Math.min(1, (this.anim.currentTime || 0) / this.moving.dur);
      return this.moving.d0 + (this.moving.d1 - this.moving.d0) * p;
    }
    // Walk (or jump) to a point. s: its size there, depth: what it's in front of.
    async move(tx, ty, o = {}) {
      const s1 = o.s ?? depthScale(ty), d1 = o.depth ?? ty;
      const dist = Math.hypot(tx - this.x, ty - this.y);
      if (Math.abs(tx - this.x) > 4) this.facing = tx > this.x ? 1 : -1;
      if (dist < 3 && !o.jump) { this.put(tx, ty, s1, d1); return; }
      const speed = (o.run ? 260 : 95) * ((this.s + s1) / 2) * this.k;
      const dur = o.jump ? 480 + Math.min(300, dist) : Math.max(350, (dist / speed) * 1000);
      this.pose("walk", o.jump ? "" : "walking", o.run ? "running" : "");
      const lift = o.jump ? Math.max(40, (this.y - ty) * 0.35 + 50) : 0;
      const frames = o.jump
        ? [{ transform: T(this.x, this.y) }, { transform: T((this.x + tx) / 2, Math.min(this.y, ty) - lift), offset: 0.55 }, { transform: T(tx, ty) }]
        : [{ transform: T(this.x, this.y) }, { transform: T(tx, ty) }];
      const sx = (s) => `scale(${(s * this.k * this.facing).toFixed(3)}, ${(s * this.k).toFixed(3)})`;
      this.moving = { dur, d0: this.depth, d1: o.jump ? Math.max(this.depth, d1) : d1 };
      this.jumping = !!o.jump;
      this.anim = this.g.animate(frames, { duration: dur, easing: o.jump ? "ease-in-out" : "linear", fill: "forwards" });
      this.anim2 = this.inner.animate([{ transform: sx(this.s) }, { transform: sx(s1) }], { duration: dur, fill: "forwards" });
      if (S.paused) { this.anim.pause(); this.anim2.pause(); }
      try {
        await this.anim.finished;
      } catch { throw STOP; } finally { this.jumping = false; }
      this.put(tx, ty, s1, d1);
      this.anim.cancel(); this.anim2.cancel();
      this.anim = this.moving = null;
      if (this.stop) throw STOP;
    }
    // Stop whatever it's doing, right where it is.
    interrupt() {
      this.stop = true;
      if (this.wake) { const w = this.wake; this.wake = null; w(); }
      if (this.anim) {
        try { this.anim.commitStyles(); this.anim2.commitStyles(); } catch {}
        const m = new DOMMatrix(getComputedStyle(this.g).transform), n = new DOMMatrix(getComputedStyle(this.inner).transform);
        this.anim.cancel(); this.anim2.cancel(); this.anim = this.moving = null;
        this.put(m.e, m.f, Math.abs(n.d) / this.k, this.depth);
      }
    }
    async leaveSpot() {
      const sp = this.spot;
      if (!sp) return;
      sp.owner = null; this.spot = null;
      for (const c of [...(sp.chain || [])].reverse()) {  // down the climbing wall a step at a time
        await this.move(c.x, c.y, { jump: true, s: c.s, depth: c.depth });
        this.pose("sit"); await wait(rand(150, 400), this);
      }
      if (sp.elevated || sp.inside) await this.move(sp.base.x, sp.base.y, { jump: true });
    }
    async gotoSpot(sp) {
      await this.leaveSpot();
      sp.owner = this;  // kept for this cat on the way; only its spot once it's up there
      try {
        await this.move(sp.base.x, sp.base.y);
        if (sp.chain && sp.chain.length) this.spot = sp;  // on the wall: down the same way if stopped
        for (const c of sp.chain || []) {  // up the climbing wall a step at a time
          await this.move(c.x, c.y, { jump: true, s: c.s, depth: c.depth });
          this.pose("sit"); await wait(rand(200, 600), this);
        }
        await this.move(sp.x, sp.y, { jump: sp.elevated || sp.inside, s: sp.s, depth: sp.depth });
        this.spot = sp;
      } finally {
        if (this.spot !== sp && sp.owner === this) sp.owner = null;
      }
    }
    async walk(x, y, o) { await this.leaveSpot(); await this.move(clampX(x), clampY(y), o); }
    async live() {
      while (this.alive) {
        try {
          if (S.paused) { await (S.resume ||= new Promise((r) => { S.wakeAll = r; })); continue; }
          await this.next();
        } catch (e) {
          if (e !== STOP) console.error(e);
        }
        this.stop = false;
        await wait(rand(150, 600));
      }
    }
    async next() {
      const job = this.queue.shift();
      if (job) { this.stop = false; return job(this); }  // a new job: an interrupt from before it doesn't count
      if (this.mode === "leaving") return leave(this);   // a cat on its way out never settles back in
      if (this.mode === "waiting") return this.waitAtDoor();
      if (this.mode === "stuck") {  // can't get down: mews for help now and then
        this.pose("sit", Math.random() < 0.3 ? "yawning" : "");
        if (Math.random() < 0.6) say(this, pick(["Mew…", "Mew! Mew!", "😿", "Help?"]));
        return wait(rand(2500, 4500), this);
      }
      const acts = choices(this);
      const total = Object.values(acts).reduce((a, b) => a + b, 0);
      let x = Math.random() * total;
      for (const [name, w] of Object.entries(acts)) if ((x -= w) <= 0) return ACTS[name](this);
    }
    async waitAtDoor() {
      const r = Math.random();
      if (r < 0.15) { this.pose("sit", "grooming"); await wait(rand(3000, 5000), this); }
      else if (r < 0.25) { this.pose("sit", "yawning"); await wait(1500, this); }
      else if (r < 0.45) { this.pose("loaf"); await wait(rand(4000, 9000), this); }
      else { this.pose("sit"); await wait(rand(3000, 7000), this); }
    }
    full() { return this.cat.full ?? 1; }
  }

  // ---------------------------------------------------------------- what a cat feels like doing
  const LIKES = {
    lazy: { nap: 6, loaf: 3, sit: 2, groom: 2, wander: 1, perch: 1, play: 0.5, window: 1, hide: 1, front: 1, scratch: 0.5 },
    playful: { play: 6, wander: 3, perch: 3, sit: 1, nap: 1, groom: 1, zoom: 1.5, window: 1, hide: 1, front: 1, scratch: 2 },
    shy: { hide: 6, nap: 2, loaf: 2, groom: 2, wander: 1, perch: 1, window: 1, sit: 1, scratch: 1 },
    curious: { window: 5, perch: 5, wander: 3, follow: 2, sit: 1, nap: 1, play: 1, groom: 1, scratch: 1 },
    cuddly: { front: 5, loaf: 2, nap: 2, groom: 2, wander: 1, sit: 2, follow: 1.5, play: 1, scratch: 0.5 },
    greedy: { bowl: 4, nap: 2, loaf: 2, wander: 2, sit: 1, groom: 1, play: 1, scratch: 0.5 },
  };
  const freeSpot = (kind, a) => S.spots.filter((s) => s.kind === kind && (!s.owner || s.owner === a));
  function choices(a) {
    const acts = { ...(LIKES[a.cat.personality] || LIKES.lazy) };
    const night = CafeArt.timeOfDay() === "night";
    if (a.full() < CAT.hungry) acts.bowl = (acts.bowl || 0) + 8;
    if (!freeSpot("perch", a).length) delete acts.perch;
    if (!freeSpot("window", a).length) delete acts.window;
    if (!freeSpot("hide", a).length) delete acts.hide;
    else if (freeSpot("hide", a).some((s) => s.item === "box")) acts.hide = (acts.hide || 0) + 2;  // nobody can resist a box
    if (!S.spots.some((s) => s.kind === "play")) delete acts.play;
    if (!freeSpot("scratch", a).length) delete acts.scratch; else if (a.mode === "home" && (a.cat.fun ?? 1) < 0.35) acts.scratch += 3;
    if (S.area !== "main") delete acts.bowl;
    if (S.actors.size < 2) delete acts.follow;
    if (!night) delete acts.zoom; else if (acts.nap) acts.nap *= 1.5;
    if (a.mode === "home" && (a.cat.fun ?? 1) < 0.35) { acts.loaf = (acts.loaf || 0) + 5; if (acts.play) acts.play /= 3; }
    if (a.mode === "home" && freeSpot("sun", a).length && ((a.cat.level || 1) >= 4 || S.area !== "main")) acts.sun = 4;  // the café's sunny spot is for ♥4 cats
    if (S.spots.some((s) => s.item === "fountain")) acts.drink = 0.8;
    if (S.area === "main" && st.wings.includes("garden")) acts.chase = ["playful", "curious"].includes(a.cat.personality) ? 2 : 0.5;
    const pal = a.mode === "home" && a.cat.friend && S.actors.get(a.cat.friend);
    if (pal && pal.mode === "home") acts.buddy = 2.5;
    if (freeSpot("wheel", a).length) acts.run = 1 + (a.cat.plump || 0) * 2 + (a.cat.personality === "playful" ? 1 : 0);
    if (a.mode === "home" && a.cat.plump) { if (acts.nap) acts.nap *= 1 + 0.2 * a.cat.plump; if (acts.play) acts.play /= 1 + 0.25 * a.cat.plump; }
    if (a.mode === "home" && readingNook()) acts.read = a.cat.personality === "curious" || a.cat.personality === "lazy" ? 2.5 : 1.2;
    return acts;
  }
  // Where a cat can curl up with a book: the reading nook in the café, the star library in the attic.
  const readingNook = () => (S.area === "main" && st.wings.includes("nook") ? { x0: 860, x1: 1150 }
    : S.area === "attic" && st.wings.includes("library") ? { x0: -380, x1: -170 } : null);
  const BOOK = `<g transform="translate(0 -6)"><path d="M-22 0 q11 -7 22 0 q11 -7 22 0 v14 q-11 -7 -22 0 q-11 -7 -22 0z" fill="#fffaf0" stroke="#b8604a" stroke-width="2"/>
    <line x1="0" y1="0" x2="0" y2="14" stroke="#b8604a" stroke-width="2"/><path d="M-16 4 h10 M-16 8 h8 M6 4 h10 M6 8 h8" stroke="#c9b8a0" stroke-width="1.5"/></g>`;
  const ACTS = {
    async drink(a) {  // a drink at the cat fountain
      const sp = S.spots.find((s) => s.item === "fountain");
      if (!sp) return ACTS.sit(a);
      await a.walk(sp.x, sp.base.y + 6);  // beside the basin, head over the water
      a.face(-1); a.pose("walk", "eating");
      await wait(rand(2500, 4500), a);
      a.pose("sit", Math.random() < 0.4 ? "grooming" : ""); await wait(rand(1500, 3000), a);
    },
    async chase(a) {  // butterflies in the garden room
      await a.walk(rand(1250, 1540), rand(720, 900));
      for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) {
        fx(`<text font-size="26" text-anchor="middle">🦋</text>`, a.x + rand(-40, 40), a.y - 130 * a.s * a.k,
          [{ o: 0 }, { x: rand(-30, 30), y: -20, o: 1 }, { x: rand(-90, 90), y: -90, o: 0 }], 1800);
        a.pose("walk", "crouch"); await wait(rand(600, 1000), a);
        await a.move(clampX(a.x + pick([-1, 1]) * rand(40, 90)), a.y, { jump: true });
        a.pose("sit", "happy"); await wait(rand(700, 1300), a);
      }
    },
    async buddy(a) {  // sit or nap beside its best friend
      const b = S.actors.get(a.cat.friend);
      if (!b || b.mode !== "home") return ACTS.sit(a);
      const side = b.x > 400 ? -1 : 1;
      await a.walk(b.x + side * 75 * b.s, b.y + rand(-6, 6));
      a.face(-side);
      const asleep = b.art.dataset.pose === "sleep" || b.art.dataset.pose === "loaf";
      a.pose(asleep ? pick(["sleep", "loaf"]) : "sit");
      if (Math.random() < 0.5) think(a, "💞");
      await wait(rand(10000, 25000), a);
    },
    async run(a) {  // a few laps on the exercise wheel
      const sp = pick(freeSpot("wheel", a));
      if (!sp) return ACTS.sit(a);
      if (a.spot !== sp) await a.gotoSpot(sp);
      a.face(1); a.pose("walk", "walking", "running");
      sp.el?.classList.add("spinning");
      try { await wait(rand(5000, 11000), a); } finally { sp.el?.classList.remove("spinning"); }
      a.pose("sit", "happy");
      if (Math.random() < 0.5) say(a, pick(["Puff puff!", "Mrrp! 💪", "Wheee!"]));
      await wait(rand(1500, 3000), a);
    },
    async read(a) {
      const r = readingNook();
      if (!r) return ACTS.sit(a);
      await a.walk(rand(r.x0, r.x1), rand(720, 880));
      a.pose("loaf"); a.face(pick([1, -1]));
      const b = node("g", { class: "book", transform: `translate(${(a.x + 30 * a.s * (a.facing || 1)).toFixed(1)} ${(a.y + 4).toFixed(1)}) scale(${(depthScale(a.y) * 1.2).toFixed(2)})` }, BOOK);
      S.ly.fx.append(b);
      try {
        think(a, "📖");
        await wait(rand(14000, 30000), a);
      } finally { b.remove(); }
    },
    async sit(a) {
      if (a.spot && !a.spot.elevated && !a.spot.inside) await a.leaveSpot();
      a.pose("sit"); a.face(pick([1, -1]));
      await wait(rand(4000, 9000), a);
      if (Math.random() < 0.35) { a.pose("sit", "yawning"); await wait(1500, a); }
    },
    async loaf(a) {
      if (!a.spot && Math.random() < 0.5) await a.walk(a.x + rand(-160, 160), a.y + rand(-80, 80));
      a.pose("loaf");
      if (a.mode === "home" && (a.cat.fun ?? 1) < 0.35 && Math.random() < 0.5) { await wait(1500, a); think(a, "🧶"); }
      await wait(rand(8000, 18000), a);
    },
    async sun(a) { await spotStay(a, "sun", 20000, 45000); },
    async groom(a) { a.pose("sit", "grooming"); await wait(rand(4000, 8000), a); a.pose("sit"); },
    async wander(a) {
      await a.walk(a.x + rand(-300, 300), a.y + rand(-140, 140));
      a.pose("sit"); await wait(rand(2000, 5000), a);
    },
    async zoom(a) {
      for (let i = 0; i < 3; i++) await a.walk(rand(FLOOR.x0, FLOOR.x1), rand(FLOOR.y0, FLOOR.y1), { run: true });
      a.pose("loaf"); await wait(rand(4000, 7000), a);
    },
    async nap(a) {
      const beds = freeSpot("sleep", a);
      if (beds.length) {
        const sp = pick(beds);
        if (a.spot !== sp) await a.gotoSpot(sp);
        a.pose(sp.pose.includes("sleep") && Math.random() < 0.75 ? "sleep" : sp.pose[0]);
      } else {
        await a.walk(rand(FLOOR.x0 + 60, FLOOR.x1 - 60), rand(FLOOR.y0 + 40, FLOOR.y1 - 40));
        a.pose("sleep");
      }
      await wait(rand(20000, 50000), a);
      a.pose(a.spot ? a.spot.pose[a.spot.pose.length - 1] === "sleep" ? "loaf" : a.spot.pose[0] : "sit", "yawning");
      await wait(1500, a);
      if (a.spot?.sauna) { a.pose("sit", "happy"); hearts(a); await wait(2000, a); }  // warm and happy
    },
    async perch(a) { await spotStay(a, "perch", 9000, 22000); },
    async scratch(a) {  // at the scratching post, the cat tree or the box: claws out
      const sp = pick(freeSpot("scratch", a));
      if (!sp) return ACTS.sit(a);
      if (a.spot !== sp) await a.gotoSpot(sp);
      a.face(sp.face || -1); a.pose("sit", "scratching");
      await wait(rand(2500, 5000), a);
      a.pose("sit", Math.random() < 0.5 ? "happy" : ""); await wait(rand(1000, 2500), a);
    },
    async window(a) { await spotStay(a, "window", 10000, 24000); },
    async hide(a) { await spotStay(a, "hide", 9000, 22000); },
    async front(a) {
      await a.walk(rand(340, 500), rand(905, 950));
      a.pose("sit", Math.random() < 0.5 ? "happy" : "");
      if (Math.random() < 0.5) say(a, pick(["Mrrp!", "Meow~", "Prrr…", "Mew?"]));
      await wait(rand(5000, 10000), a);
    },
    async follow(a) {
      const other = pick([...S.actors.values()].filter((b) => b !== a && !b.spot?.elevated));
      if (!other) return ACTS.wander(a);
      await a.walk(other.x + pick([-1, 1]) * rand(60, 90), other.y + rand(-20, 20));
      a.face(other.x > a.x ? 1 : -1); a.pose("sit"); await wait(rand(4000, 8000), a);
    },
    async play(a) {
      const toy = pick(S.spots.filter((s) => s.kind === "play"));
      const side = Math.random() < 0.5 ? -1 : 1;
      await a.walk(toy.x + side * 95 * toy.s, toy.y + rand(-6, 6));
      a.face(-side);
      for (let i = 0, n = Math.ceil(rand(1, 3.9)); i < n; i++) {
        a.pose("walk", "crouch"); await wait(rand(500, 900), a);
        await a.move(toy.x + side * 30 * toy.s, toy.y, { jump: true });
        roll(toy, -side);
        a.pose("sit"); await wait(rand(700, 1300), a);
        await a.move(toy.x + side * 85 * toy.s, toy.y);
        a.face(-side);
      }
      a.pose("sit", "happy"); await wait(rand(2000, 4000), a);
    },
    async bowl(a) {
      const side = pick([-1, 1]);
      await a.walk(BOWL.x + side * 100, BOWL.y - 8);
      a.face(-side); a.pose("sit");
      if (bowlLevel() > 0) { a.pose("walk", "eating"); await wait(rand(4000, 7000), a); a.pose("sit", "happy"); await wait(2000, a); return; }
      if (a.full() < CAT.hungry) think(a, "🐟");
      await wait(rand(6000, 12000), a);
    },
  };
  // Wandering between rooms: out through the door here, in through the door there. A room holds at most
  // CAT.room_cats of her cats, and CAT.wing_cats more for each wing (once there's more than one room): a cat doesn't go
  // into a full one.
  const going = {};  // cats on their way out, and where to: they already count there
  const roomCount = (id) => st.cats.filter((c) => (going[c.id] || S.where[c.id] || "main") === id).length;
  const roomCats = (id) => CAT.room_cats + CAT.wing_cats * wingsIn(id).length;
  const roomFree = (id) => st.areas.length < 2 || roomCount(id) < roomCats(id);
  const otherRooms = () => st.areas.filter((x) => x !== S.area && roomFree(x));
  async function walkOut(a, to, delay = 0) {
    const id = a.cat.id;
    going[id] = to;
    try {
      if (delay) await wait(delay, a);
      await a.walk(DOOR.x + 20, DOOR.y + 10);
      const f = a.g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: "forwards" });
      await f.finished;
      if (!a.alive || a.stop) { f.cancel(); return; }  // stopped on the way (or she left the room)
      S.where[id] = to;
      removeActor(a); tabs();
    } finally { delete going[id]; }
  }
  function goElsewhere(a) {
    const others = otherRooms();
    if (!others.length || a.mode !== "home") return;
    a.queue = [() => walkOut(a, pickArea(a.cat, others))];
    a.interrupt();
  }
  function comeIn(cat) {
    S.where[cat.id] = S.area;
    const a = addActor(cat, "home", DOOR.x, DOOR.y, async (a) => { await a.walk(rand(220, 600), rand(700, 900)); a.pose("sit"); await wait(1500, a); });
    a.g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600 });
    tabs();
  }
  function pickArea(cat, list) {  // lazy cats like the loft, curious ones the terrace... (not a full room)
    const open = list.filter(roomFree);
    if (!open.length) return list.reduce((x, y) => (roomCount(y) < roomCount(x) ? y : x));
    list = open;
    const w = list.map((id) => (areaInfo(id).likes.includes(cat.personality) ? 3 : 1) * (id === "main" ? 1.5 : 1)
      * (cat.friend && S.where[cat.friend] === id ? 3 : 1));  // best friends like to be in the same room
    let x = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < list.length; i++) if ((x -= w[i]) <= 0) return list[i];
    return list[0];
  }
  function roam() {
    if (!st || st.areas.length < 2 || S.arranging) return;
    const here = [...S.actors.values()].filter((a) => a.mode === "home" && !a.queue.length && !a.jumping);
    const away = st.cats.filter((c) => S.where[c.id] && S.where[c.id] !== S.area);
    if (here.length && Math.random() < 0.5) goElsewhere(pick(here));
    else if (away.length && roomFree(S.area)) comeIn(pick(away));
  }

  async function spotStay(a, kind, lo, hi) {
    const sp = pick(freeSpot(kind, a));
    if (!sp) return ACTS.sit(a);
    if (a.spot !== sp) await a.gotoSpot(sp);
    a.pose(pick(sp.pose)); a.face(pick([1, -1]));
    await wait(rand(lo, hi), a);
    if (a.art.dataset.pose === "sleep") { a.pose("loaf", "yawning"); await wait(1500, a); }
  }
  // How full the bowl looks: what's left of the last fill (or, while they're eating it, what the dinner scene shows).
  const bowlLevel = () => S.bowlShow ?? (st?.bowl?.of ? st.bowl.left / st.bowl.of : 0);
  const bowlCrumbs = () => !!st?.bowl?.empty_at && st.now - st.bowl.empty_at < 3 * 3600;
  const bowlKey = () => [Math.ceil(bowlLevel() * 6), st?.bowl?.food, bowlCrumbs()].join();

  // ---------------------------------------------------------------- little effects
  function fx(html, x, y, frames, dur) {
    const g = node("g", { class: "fx-item" }, html);
    g.style.transform = T(x, y);
    S.ly.fx.append(g);
    const an = g.animate(frames.map((f) => ({ transform: T(x + (f.x || 0), y + (f.y || 0)), opacity: f.o ?? 1 })), { duration: dur, easing: "ease-out" });
    an.finished.then(() => g.remove(), () => g.remove());
  }
  function hearts(a) {
    for (let i = 0; i < 3; i++) {
      setTimeout(() => fx(`<path d="M0 4 C-10 -4 -8 -12 0 -7 C8 -12 10 -4 0 4z" fill="#ef6f8a"/>`, a.x + rand(-18, 18) * a.s, a.y - 120 * a.s * a.k,
        [{ o: 0 }, { y: -20, o: 1 }, { x: rand(-14, 14), y: -70, o: 0 }], 1500), i * 260);
    }
  }
  function say(a, text) {
    const w = text.length * 8 + 18;
    fx(`<rect x="${-w / 2}" y="-22" width="${w}" height="26" rx="13" fill="#fffdf8" stroke="#d8c8b4"/><path d="M-5 4 l5 8 l4 -8" fill="#fffdf8"/>`
      + `<text x="0" y="-4" text-anchor="middle" font-size="14" fill="#5a4048">${esc(text)}</text>`, a.x, a.y - 135 * a.s * a.k,
      [{ o: 0, y: 6 }, { o: 1, y: 0 }, { o: 1, y: 0 }, { o: 0, y: -6 }], 2200);
  }
  function think(a, emoji) {
    fx(`<circle cx="-14" cy="8" r="4" fill="#fffdf8" stroke="#d8c8b4"/><circle cx="-8" cy="-2" r="6" fill="#fffdf8" stroke="#d8c8b4"/>`
      + `<ellipse cx="10" cy="-22" rx="22" ry="17" fill="#fffdf8" stroke="#d8c8b4"/><text x="10" y="-16" text-anchor="middle" font-size="18">${emoji}</text>`,
      a.x + 20 * a.s, a.y - 130 * a.s * a.k, [{ o: 0 }, { o: 1 }, { o: 1 }, { o: 1 }, { o: 0 }], 4000);
  }
  function roll(toy, dir) {
    const b = toy.el && toy.el.querySelector(".toy-body");
    if (!b) return;
    b.animate([{ transform: "translate(0,0) rotate(0)" }, { transform: `translate(${dir * 34}px, 0) rotate(${dir * 200}deg)`, offset: 0.35 },
      { transform: `translate(${dir * 34}px, 0) rotate(${dir * 200}deg)`, offset: 0.7 }, { transform: "translate(0,0) rotate(0)" }],
    { duration: 2400, easing: "ease-out" });
  }

  // ---------------------------------------------------------------- tapping
  async function onTap(a) {
    if (S.arranging) return;
    if (a.mode === "waiting" || a.mode === "visitor") return openAdopt(a);
    if (a.mode === "stuck") return rescue(a);
    if (a.mode !== "home" || a.jumping) return;
    a.queue = [async () => {
      if (a.spot && !a.spot.elevated) await a.leaveSpot();
      if ((a.cat.level || 1) >= 3 && !a.spot && Math.random() < 0.5) return trick(a);
      a.pose(a.art.dataset.pose === "sleep" ? "loaf" : a.spot ? a.art.dataset.pose : "sit", "happy");
      hearts(a);
      if (Math.random() < 0.6) setTimeout(() => say(a, pick(["Prrr…", "Mrrp!", "Meow!", "Purr purr", "♥"])), 400);
      await wait(rand(3000, 5000), a);
    }];
    a.interrupt();
    hint(`${a.cat.name} loves that. ${a.cat.name}'s card is in the row below the café.`, 2500);
    try { const out = await post("/api/cafe/pet", { id: a.cat.id }); st = out; updateCats(); loveUps(out.levels); } catch {}
  }

  // ---------------------------------------------------------------- hairballs
  // Every few days (the server says when: st.hairball) a cat coughs one up, but only while she's looking: after dinner,
  // or a little after she opens the café. If something stops the cat halfway, another one tries a minute later.
  const queasy = () => st?.hairball && !S.arranging && !S.trying && !(performance.now() - S.sickAt < 45000);
  function pickSick(cats) {  // long-haired cats twice as often
    const bag = cats.flatMap((a) => (a.cat.fur === "long" ? [a, a] : [a]));
    if (bag.length) S.sickAt = performance.now();
    return bag.length ? pick(bag) : null;
  }
  function hairballSoon() {
    if (!queasy() || S.paused || S.bowlShow != null || document.querySelector("dialog[open]")) return;
    const a = pickSick([...S.actors.values()].filter((a) => a.mode === "home" && !a.queue.length && !a.jumping));
    if (!a) return;
    a.queue = [cough]; a.interrupt();
  }
  // Where a cat stands (x) and where its hairball lands (p): clear of furniture and other cats, in the part of the room
  // she's looking at, and above the hint.
  function clearFloor(a) {
    const box = $("#cafeScroll"), g = span(), k = (g.x1 - g.x0) / box.scrollWidth;
    const x0 = Math.max(FLOOR.x0, g.x0 + box.scrollLeft * k + 90), x1 = Math.min(FLOOR.x1, g.x0 + (box.scrollLeft + box.clientWidth) * k - 90);
    const taken = Object.keys(st.placed).filter(inView).map((s) => CAT.slots[s]).filter((p) => ["floor", "toy"].includes(p.kind))
      .concat(st.mess.filter((m) => m.area === S.area), S.area === "main" ? [BOWL] : [], [...S.actors.values()].filter((b) => b !== a));
    const away = (x, y) => Math.min(...taken.map((t) => Math.hypot(t.x - x, (t.y - y) * (t.y > y ? 0.25 : 1.6))), 400);  // tall things in front would hide it
    return Array.from({ length: 400 }, () => {
      const y = rand(700, 810), dir = pick([1, -1]), reach = 74 * depthScale(y) * a.k, x = rand(x0 + (dir < 0 ? reach : 0), x1 - (dir > 0 ? reach : 0));
      return { x, dir, p: { x: x + dir * reach, y }, room: Math.min(away(x, y), away(x + dir * reach, y)) };
    }).reduce((m, n) => (n.room > m.room ? n : m));
  }
  async function cough(a) {
    const { x, dir, p } = clearFloor(a);
    await a.walk(x, p.y - 4);
    a.face(dir);
    $("#cafeHint").classList.add("hidden");  // nothing in the way
    a.pose("walk", "heaving"); say(a, "Hck…"); await wait(1500, a);
    say(a, "Hck… hck…"); await wait(1800, a);
    a.pose("walk", "heaving", "retching"); say(a, "HUUURK!"); await wait(650, a);
    let out;
    try { out = await post("/api/cafe/hairball", { id: a.cat.id, area: S.area, x: p.x, y: p.y }); } catch { return; }  // seen on another device already
    st = out;
    const s = depthScale(p.y), side = dir;
    fx(`<g transform="scale(${(s * 1.6).toFixed(2)})">${CafeArt.hairball(a.cat.coat)}</g>`, p.x, p.y,
      [{ x: -side * 32 * s * a.k, y: -36 * s * a.k }, { x: -side * 8, y: -40 * s * a.k }, { x: 0, y: 0 }], 420);
    try { await wait(400, a); } finally { if (S.svg && S.open) { news(false); bar(); tabs(); } }  // it's on the floor, whatever the cat does now
    a.pose("walk", "crouch"); await wait(1100, a);
    a.pose("sit"); say(a, pick(["…", "Mrrp?", "Much better.", "Wasn't me."])); await wait(2500, a);
    a.pose("sit", "grooming"); await wait(3000, a);
  }

  async function rescue(a) {
    let out;
    try { out = await post("/api/cafe/rescue", {}); } catch (e) { oops(e); return; }
    st = out; updateCats(); bar();
    a.mode = "home";
    const top = { x: a.x, y: a.y };
    a.queue = [async (a) => {  // into her arms and down: a big jump, then very grateful
      await a.move(clampX(top.x - 40), 760, { jump: true });
      a.face(1); a.pose("sit", "happy"); hearts(a); say(a, "Purrrr ♥"); await wait(3500, a);
    }];
    a.interrupt();
    toast(`You helped ${a.cat.name} down. ${a.cat.name} loves you a little more ♥`);
    setTimeout(() => loveUps(out.levels), 2500);
  }

  // ♥3: a trick when she pets it. A high five, or rolling over.
  async function trick(a) {
    a.face(1);
    if (Math.random() < 0.5) {
      a.pose("sit", "highfive"); say(a, "✋"); await wait(900, a);
    } else {
      a.pose("loaf", "happy");
      const r = a.art.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(-180deg)", offset: 0.5 }, { transform: "rotate(-360deg)" }],
        { duration: 1300, easing: "ease-in-out" });
      await r.finished.catch(() => {});
    }
    a.pose("sit", "happy"); hearts(a);
    await wait(rand(2500, 4000), a);
  }

  function loveUps(levels) {
    for (const u of levels || []) {
      toast(`💖 ${u.name} is now ${"♥".repeat(u.level)}${u.unlock ? ": " + u.unlock : ""}`);
      const a = S.actors.get(u.id);
      if (a) hearts(a);
    }
  }
  function updateCats() {  // after anything she does: fresh needs and love, any new visitor walks in, new mischief shows
    syncCats(true);
    if (itemsKey() !== S.itemsKey) drawItems();
    bar();
  }
  // What the drawn things depend on: redraw only when it changes (redrawing restarts every animation in them).
  const itemsKey = () => JSON.stringify([S.area, st.wings, st.catnip, st.wish, st.placed, st.damage, st.wear, st.mess, st.wallpaper, st.floor, !!st.owned.goldbowl, bowlKey(), st.gift]);

  // ---------------------------------------------------------------- the room and what's in it
  function build() {
    const svg = S.svg = $("#cafeRoom");
    svg.innerHTML = `<defs>${CafeArt.DEFS}${CatArt.DEFS.replace(/^<defs>|<\/defs>$/g, "")}
      <linearGradient id="sky-grad" x1="0" y1="0" x2="0" y2="1"><stop class="sky-top" offset="0"/><stop class="sky-bottom" offset="1"/></linearGradient></defs>
      <g id="lyRoom"></g><g id="lyWallItems"></g><g id="lyRug"></g><g id="lyScene"></g><g id="lyLight" pointer-events="none"></g><g id="lyFx" pointer-events="none"></g><g id="lySlots"></g>`;
    S.ly = { room: svg.querySelector("#lyRoom"), wall: svg.querySelector("#lyWallItems"), rug: svg.querySelector("#lyRug"),
      scene: svg.querySelector("#lyScene"), light: svg.querySelector("#lyLight"), fx: svg.querySelector("#lyFx"), slots: svg.querySelector("#lySlots") };
  }

  const roomW = () => { const g = span(); return g.x1 - g.x0; };
  function drawRoom() {
    if (!st.areas.includes(S.area)) S.area = "main";
    const g = span(), W = g.x1 - g.x0;
    FLOOR.x0 = g.x0 + 70; FLOOR.x1 = g.x1 - 70;
    S.svg.setAttribute("viewBox", `${g.x0} 0 ${W} 1000`);
    S.svg.style.width = `${(W / 800) * 100}%`;  // wider than the stage: she swipes to see the rest
    $("#cafeSwipe").classList.toggle("hidden", W <= 800);
    const own = S.trying && !S.trying.id;  // trying a wallpaper or a floor, on top of any makeover
    let th = (!own && S.trying) || CAT.themes.find((t) => t.id === st.themes.on[S.area]);
    if (th && S.area === "main" && (own || !S.trying)) {
      const over = [...st.themes.over, ...(own ? Object.keys(S.trying) : [])];
      th = { ...th, wall: over.includes("wallpaper") ? null : th.wall, floor: over.includes("floor") ? null : th.floor };
    }
    if (S.area === "main") {
      S.ly.room.innerHTML = CafeArt.room(own ? { ...st, ...S.trying } : st, g, th);
      S.ly.room.querySelector(".sign-text").textContent = st.name || "My café";
    } else S.ly.room.innerHTML = CafeArt.areaRoom(S.area, esc(areaInfo(S.area).name), g, th);
    sky(); tabs();
  }

  // The room tabs, once she has more than one room: each with how many cats are in it now.
  function tabs() {
    const box = $("#cafeRooms");
    localStorage.setItem("cafe-where", JSON.stringify(S.where));  // cats stay in the room they went to
    if (st && $("#cafeCats").dataset.ids !== undefined) cats();
    if (!st || st.areas.length < 2) { box.classList.add("hidden"); return; }
    box.classList.remove("hidden");
    box.innerHTML = "";
    for (const id of st.areas) {
      const a = areaInfo(id);
      const n = st.cats.filter((c) => (S.where[c.id] || "main") === id).length + (id === "main" ? st.visitors.length : 0);
      const fix = Object.keys(st.damage).filter((s) => areaOf(s) === id).length + st.mess.filter((m) => m.area === id).length;
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip" + (id === S.area ? " on" : "");
      b.textContent = `${a.emoji} ${id === "main" ? "Café" : a.name.replace(/^The /, "")} · ${n}${fix ? " 🔧" : ""}`;
      b.onclick = () => switchArea(id);
      box.appendChild(b);
    }
  }
  function switchArea(id) {
    if (id === S.area || !st.areas.includes(id)) return;
    endTry(false);
    S.area = id;
    for (const a of [...S.actors.values()]) removeActor(a);
    drawRoom(); drawItems(); syncCats(); bar();
    showSpot(400, false);  // the room itself, with a wing to the left out of sight
    if (S.arranging) drawSlots();
  }

  function sky() {
    if (!S.svg) return;
    const tod = CafeArt.timeOfDay(), [top, bottom] = CafeArt.SKY[tod];
    S.svg.querySelector(".sky-top").setAttribute("stop-color", top);
    S.svg.querySelector(".sky-bottom").setAttribute("stop-color", bottom);
    S.svg.querySelectorAll(".sky").forEach((r) => r.setAttribute("fill", "url(#sky-grad)"));  // every window
    S.svg.dataset.time = tod;
    const sun = S.svg.querySelector(".window .sun"), moon = S.svg.querySelector(".window .moon");
    S.svg.querySelectorAll(".moon-cut").forEach((m) => m.setAttribute("fill", CafeArt.SKY.night[0]));
    if (sun && moon) {
      const p = { dawn: [320, 318], day: [470, 205], dusk: [480, 312], night: [0, -100] }[tod];
      sun.setAttribute("cx", p[0]); sun.setAttribute("cy", p[1]);
      sun.setAttribute("fill", tod === "dusk" ? "#ff9a52" : tod === "dawn" ? "#ffc27a" : "#ffd25e");
      moon.setAttribute("transform", tod === "night" ? "translate(460 205)" : "translate(0 -200)");
      moon.querySelector(".moon-cut").setAttribute("fill", CafeArt.SKY.night[0]);
    }
    for (const a of S.actors.values()) a.art.classList.toggle("night", tod === "night");
    light();
    clock();
  }

  function light() {
    const tod = CafeArt.timeOfDay();
    const tint = { night: ["#3a2a5a", 0.16], dusk: ["#7a3a6a", 0.08], dawn: ["#f6a08a", 0.06], day: ["#fff", 0] }[tod];
    let s = `<rect x="${span().x0}" width="${roomW()}" height="1000" fill="${tint[0]}" opacity="${tint[1]}"/>`;
    if (tod === "night" || tod === "dusk") {
      for (const [slot, id] of Object.entries(st.placed)) {
        if (!inView(slot)) continue;
        const art = CafeArt.ITEMS[id], p = CAT.slots[slot];
        if (art && art.glow) s += `<circle cx="${p.x + art.glow[0] * 1.15}" cy="${p.y + art.glow[1] * 1.15}" r="${art.glow[2] * 1.15}" fill="url(#lamp-glow)"/>`;
      }
    }
    S.ly.light.innerHTML = s;
  }

  function clock() {
    const d = new Date();
    S.svg.querySelectorAll(".hand-h").forEach((h) => h.setAttribute("transform", `rotate(${(d.getHours() % 12) * 30 + d.getMinutes() / 2})`));
    S.svg.querySelectorAll(".hand-m").forEach((h) => h.setAttribute("transform", `rotate(${d.getMinutes() * 6})`));
  }

  // Furniture, toys, the bowl and the gift box; and the spots they give the cats.
  function drawItems() {
    S.itemsKey = itemsKey();
    const owners = new Map(S.spots.filter((s) => s.owner).map((s) => [s.key, s.owner]));
    S.ly.wall.innerHTML = ""; S.ly.rug.innerHTML = "";
    S.ly.scene.querySelectorAll(".thing").forEach((n) => n.remove());
    S.spots = []; S.tops = {};
    const addScene = (html, x, y, s, depth, cls = "") => {
      const g = node("g", { class: "thing " + cls, transform: `translate(${x} ${y}) scale(${s.toFixed(3)})` }, html);
      g.dataset.d = depth;
      S.ly.scene.append(g);
      return g;
    };
    const fixable = (g, slot) => { g.classList.add("fixable"); g.addEventListener("click", (e) => { if (S.arranging) return; e.stopPropagation(); openFix(slot); }); };
    for (const [slot, id] of Object.entries(st.placed)) {
      const art = CafeArt.ITEMS[id], p = CAT.slots[slot];
      if (!art || !inView(slot)) continue;
      const kind = p.kind, hurt = st.damage[slot], wear = st.wear[slot] || 0;
      if (kind === "rug") {
        S.ly.rug.insertAdjacentHTML("beforeend", `<g data-slot="${slot}" transform="translate(${p.x} ${p.y}) scale(${(depthScale(p.y) * 1.2).toFixed(3)})">${art.draw()}${hurt ? CafeArt.scratches(60, 0, 1.4) : ""}</g>`);
        if (hurt) fixable(S.ly.rug.lastElementChild, slot);
        continue;
      }
      if (["wall", "sill", "ceiling", "climb"].includes(kind)) {
        const k = kind === "ceiling" ? 1.15 : WALL_K;
        const tilt = hurt && hurt.kind === "crooked" ? " rotate(13)" : hurt && hurt.kind === "knock" ? " rotate(70) translate(10 10)" : "";
        S.ly.wall.insertAdjacentHTML("beforeend", `<g class="wall-thing" transform="translate(${p.x} ${p.y}) scale(${k})${tilt}">${art.draw()}${art.front ? art.front() : ""}</g>`);
        if (hurt) fixable(S.ly.wall.lastElementChild, slot);
        const steps = [];
        art.spots.forEach((sp, i) => {
          const spot = { key: `${slot}:${i}`, kind: sp.kind, pose: sp.pose, x: p.x + sp.x * k, y: p.y + sp.y * k, s: 0.72, depth: WALL + 1,
            elevated: true, base: { x: clampX(p.x + sp.x * k), y: 660 } };
          if (art.climb) {  // the climbing wall: up from the bottom step, one at a time
            spot.chain = steps.filter((c) => c.y > spot.y + 4);
            if (!S.tops[slot] || spot.y < S.tops[slot].y) S.tops[slot] = spot;
            spot.base = { x: clampX(p.x + art.spots[0].x * k), y: 660 };
            if (sp.kind === "perch") steps.push(spot);
          }
          S.spots.push(spot);
        });
        continue;
      }
      const s = depthScale(p.y) * ITEM_K;
      if (hurt && hurt.kind === "lost") {  // zoomies: batted under something, just peeking out
        const g = addScene(`<g transform="translate(70 6) scale(.55) rotate(-25)" opacity=".85">${art.draw()}</g><text x="70" y="-30" font-size="34" text-anchor="middle">❓</text>`,
          p.x, p.y, s, p.y, id + " lost");
        fixable(g, slot);
        continue;
      }
      if (hurt && hurt.kind === "knock") {  // knocked over: lying on its side (a plant: soil everywhere)
        const soil = /plant|catmint/.test(id) ? `<ellipse cx="40" cy="-4" rx="80" ry="12" fill="#6e4a2e" opacity=".75"/>` : "";
        const g = addScene(`${soil}<g transform="rotate(${soil ? -78 : -90}) translate(0 ${soil ? 0 : 20})">${art.draw()}${art.front && !soil ? art.front() : ""}</g>`, p.x, p.y, s, p.y, id + " knocked");
        fixable(g, slot);
        continue;
      }
      const g = addScene(art.draw(wear), p.x, p.y, s, p.y - 1, id);
      if (art.front) addScene(art.front(wear), p.x, p.y, s, p.y + 1);
      if (hurt) fixable(addScene(CafeArt.scratches(0, -40, 1.4), p.x, p.y, s, p.y + 1.2, "hurt"), slot);
      const spots = ["post", "tree", "box"].includes(id) ? art.spots.concat([{ x: id === "box" ? 92 : 62, y: 0, kind: "scratch" }]) : art.spots;
      spots.forEach((sp, i) => {
        const spot = { key: `${slot}:${i}`, item: id, kind: sp.kind, pose: sp.pose || ["sit"], x: p.x + sp.x * s, y: p.y + sp.y * s, s: depthScale(p.y) * (sp.inside ? 0.92 : 1),
          depth: p.y + (sp.inside ? 0 : 0.5), elevated: sp.y < -40, inside: !!sp.inside, el: g,
          base: { x: clampX(p.x + sp.x * s), y: clampY(p.y + 28 * s) } };
        if (spot.kind === "play") spot.y = p.y;
        S.spots.push(spot);
      });
    }
    for (const [slot, d] of Object.entries(st.damage)) {  // the shreds of a box
      if (d.kind !== "shreds" || !inView(slot)) continue;
      const p = CAT.slots[slot];
      fixable(addScene(CafeArt.shreds(), p.x, p.y, depthScale(p.y) * ITEM_K, p.y - 1, "shreds"), slot);
    }
    for (const m of st.mess) {
      if (m.area !== S.area) continue;
      const g = addScene(CafeArt.hairball(st.cats.find((c) => c.id === m.cat)?.coat), m.x, m.y, depthScale(m.y) * 1.6, m.y - 2, "mess");
      g.classList.add("fixable");
      g.addEventListener("click", (e) => { if (S.arranging) return; e.stopPropagation(); openFix(null, m); });
    }
    if (S.area === "main") {
      S.spots.push({ key: "sun", kind: "sun", pose: ["sleep", "loaf"], x: 455, y: 421, s: 0.66, depth: WALL + 1, elevated: true,
        base: { x: 455, y: 660 } });
      addScene(CafeArt.bowl(bowlLevel(), !!st.owned.goldbowl, st.bowl?.food, bowlCrumbs()), BOWL.x, BOWL.y, depthScale(BOWL.y) * 1.3, BOWL.y, "bowl");
    }
    if (S.area === "loft" && st.wings.includes("balcony")) {  // a patch of sun on the little balcony
      addScene(`<ellipse rx="90" ry="22" fill="#fff3b0" opacity=".45"/>`, 1110, 690, 1, 0, "sunpatch");  // clear of the wing's furniture
      S.spots.push({ key: "sun-balcony", kind: "sun", pose: ["sleep", "loaf"], x: 1110, y: 690, s: depthScale(690), depth: 690, base: { x: 1110, y: 690 } });
    }
    if (S.area === "spa" && st.wings.includes("sauna")) {  // warm benches in the sauna
      for (const [i, [x, y]] of [[-190, 700], [-320, 880]].entries())  // clear of the wing's furniture
        S.spots.push({ key: `sauna:${i}`, kind: "sleep", pose: ["sleep", "loaf"], x, y, s: depthScale(y), depth: y, base: { x, y }, sauna: true });
    }
    if (st.catnip && S.area === "terrace" && st.wings.includes("greenhouse")) {  // today's catnip, in the greenhouse
      const g = addScene(`<g class="perk"><circle r="34" fill="url(#lamp-glow)"/><text y="12" font-size="40" text-anchor="middle">🌿</text></g>`, -230, 660, 1.6, 660, "perk-thing");
      g.addEventListener("click", (e) => { e.stopPropagation(); pickCatnip(); });
    }
    if (st.wish && S.area === "attic" && st.wings.includes("moon")) {  // a shooting star in the moon window
      const g = addScene(`<g class="perk"><path d="M-70 -40 L0 0" stroke="#fff6c8" stroke-width="4" stroke-linecap="round" opacity=".7"/>
        <circle r="30" fill="url(#moon-glow)"/><text y="10" font-size="30" text-anchor="middle" class="twinkle room-anim">⭐</text></g>`, 1120, 440, 1, 0, "perk-thing");
      g.addEventListener("click", (e) => { e.stopPropagation(); makeWish(); });
    }
    if (!st.gift && S.area === "main") {
      const g = addScene(CafeArt.giftBox(), GIFT.x, GIFT.y, depthScale(GIFT.y) * 1.4, GIFT.y, "gift-thing");
      g.addEventListener("click", (e) => { e.stopPropagation(); openGift(g); });
    }
    for (const sp of S.spots) if (owners.has(sp.key)) sp.owner = owners.get(sp.key);
    for (const a of S.actors.values()) {  // a cat whose spot went away lands on the floor
      if (a.spot && !S.spots.includes(a.spot)) {
        const same = S.spots.find((s) => s.key === a.spot.key && s.owner === a);
        if (same) { a.spot = same; continue; }
        a.spot = null; a.interrupt(); a.put(clampX(a.x), clampY(a.y + 40)); a.pose("sit");
      }
    }
    if (S.arranging) drawSlots();
    light(); clock(); sortScene();
  }

  function sortScene() {
    const items = [...S.ly.scene.children];
    const depth = (n) => (n._actor ? n._actor.liveDepth() : parseFloat(n.dataset.d || 0));
    const sorted = [...items].sort((a, b) => depth(a) - depth(b));
    for (let i = 0; i < sorted.length; i++) if (S.ly.scene.children[i] !== sorted[i]) S.ly.scene.insertBefore(sorted[i], S.ly.scene.children[i]);
  }

  function addActor(cat, mode, x, y, first) {
    const a = new Actor(cat, mode);
    if (first) a.queue.push(first);
    a.g._actor = a;
    a.put(x, y);
    a.art.classList.toggle("night", CafeArt.timeOfDay() === "night");
    S.ly.scene.append(a.g);
    S.actors.set(cat.id, a);
    a.live();
    return a;
  }
  function removeActor(a) {
    a.alive = false; a.interrupt();
    if (a.spot) a.spot.owner = null;
    a.g.remove();
    if (S.actors.get(a.cat.id) === a) S.actors.delete(a.cat.id);
  }

  // Cats as the server has them: new ones appear, adopted ones change from waiting to living here.
  function syncCats(walkIn = false) {
    const home = new Set(st.cats.map((c) => c.id)), waiting = new Set(st.gift ? st.starters.map((c) => c.id) : []);
    const visiting = new Set(st.visitors.map((c) => c.id));
    for (const a of [...S.actors.values()]) {
      if (home.has(a.cat.id)) {
        const c = st.cats.find((x) => x.id === a.cat.id), restyle = JSON.stringify(c.wear || {}) !== JSON.stringify(a.cat.wear || {}) || (c.plump || 0) !== (a.cat.plump || 0) || c.build !== a.cat.build;
        a.cat = c; if (a.mode !== "stuck") a.mode = "home"; a.tagOff();
        if (restyle) redraw(a);  // dressed on another device
        continue;
      }
      if (waiting.has(a.cat.id) || visiting.has(a.cat.id) || a.mode === "leaving") continue;
      if (a.mode === "waiting" || a.mode === "visitor") leave(a); else removeActor(a);
    }
    for (const c of st.cats) if (!S.where[c.id] || !st.areas.includes(S.where[c.id])) S.where[c.id] = st.areas.length > 1 ? pickArea(c, st.areas) : "main";
    if (st.areas.length > 1) {  // a room she isn't looking at that's too full (from before, or after dinner): some wander off
      for (const c of st.cats) {
        const id = S.where[c.id] || "main";
        if (id === S.area || roomCount(id) <= roomCats(id) || st.stuck?.cat === c.id) continue;
        const open = st.areas.filter((x) => x !== id && x !== S.area && roomFree(x));  // (not popping up in front of her)
        if (open.length) S.where[c.id] = pickArea(c, open);
      }
    }
    st.cats.forEach((c, i) => {
      if (S.where[c.id] !== S.area) { const a = S.actors.get(c.id); if (a && a.mode === "home") removeActor(a); return; }
      if (!S.actors.has(c.id)) addActor(c, "home", 180 + ((i * 170) % 480), 760 + (i % 2) * 110).pose("sit");
    });
    stuckCat();
    tabs();
    if (S.area !== "main") return;  // visitors and the cats on her first visit are in the café itself
    if (st.gift) st.starters.forEach((c, i) => { if (!S.actors.has(c.id)) arrive(c, i, walkIn); });
    for (const c of st.visitors) {
      if (S.actors.has(c.id)) continue;
      if (walkIn) {  // a new visitor while she watches: in through the door
        const a = addActor(c, "visitor", DOOR.x, DOOR.y, async (a) => { await a.walk(rand(250, 600), rand(700, 900)); a.pose("sit"); say(a, "Mew?"); await wait(2500, a); });
        a.g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600 });
      } else addActor(c, "visitor", rand(200, 650), rand(690, 930)).pose(pick(["sit", "loaf"]));
    }
  }
  function stuckCat() {  // up on the top of the climbing wall, and can't get down
    const k = st.stuck, top = k && S.tops[k.slot];
    for (const a of S.actors.values()) if (a.mode === "stuck" && (!k || a.cat.id !== k.cat)) { a.mode = "home"; a.interrupt(); }
    if (k) S.where[k.cat] = areaOf(k.slot);
    if (!k || !top || areaOf(k.slot) !== S.area) return;
    let a = S.actors.get(k.cat);
    const c = st.cats.find((x) => x.id === k.cat);
    if (!c) return;
    if (!a) a = addActor(c, "home", top.x, top.y);
    if (a.mode === "stuck") return;
    a.mode = "stuck"; a.queue = []; a.interrupt();
    if (a.spot) { a.spot.owner = null; a.spot = null; }
    a.put(top.x, top.y, top.s, top.depth);
    a.pose("sit");
  }

  async function arrive(cat, i, walkIn) {
    if (!walkIn) { addActor(cat, "waiting", WAIT[i].x, WAIT[i].y).pose("sit"); return; }
    const a = addActor(cat, "waiting", DOOR.x, DOOR.y, async (a) => {
      a.pose("sit"); await wait(i * 900, a); await a.move(WAIT[i].x, WAIT[i].y); a.face(i === 2 ? -1 : 1); a.pose("sit"); await wait(1000, a);
    });
    a.g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600 });
  }
  function leave(a) {
    const first = a.mode !== "leaving";
    a.mode = "leaving"; a.tagOff();
    if (first) a.interrupt();
    a.queue = [async () => {
      await a.move(DOOR.x + 20, DOOR.y + 10);
      const f = a.g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: "forwards" });
      await f.finished;
      if (a.alive) removeActor(a);
    }];
  }

  // ---------------------------------------------------------------- the first visit
  async function openGift(g) {
    if (g.dataset.opening) return;
    g.dataset.opening = "1";
    const lid = g.querySelector(".gift-lid"), box = g.querySelector(".gift");
    box.animate([{ transform: "rotate(0)" }, { transform: "rotate(-6deg)" }, { transform: "rotate(6deg)" }, { transform: "rotate(-4deg)" }, { transform: "rotate(0)" }],
      { duration: 700, iterations: 1 });
    await wait(700);
    let out;
    try { out = await post("/api/cafe/gift"); } catch (e) { oops(e); delete g.dataset.opening; return; }
    lid.animate([{ transform: "translate(0,0) rotate(0)" }, { transform: "translate(40px,-120px) rotate(40deg)", opacity: 1 }, { transform: "translate(70px,-60px) rotate(80deg)", opacity: 0 }],
      { duration: 900, fill: "forwards", easing: "ease-out" });
    for (let i = 0; i < 14; i++) {
      fx(`<text font-size="26" text-anchor="middle">⚡</text>`, GIFT.x + rand(-20, 20), GIFT.y - 90,
        [{ o: 0 }, { x: rand(-180, 180), y: rand(-260, -120), o: 1 }, { x: rand(150, 330), y: -GIFT.y + 30, o: 0 }], 1400 + rand(0, 500));
    }
    toast(`🎁 +${out.gift} ⚡ — a welcome gift!`);
    refreshEnergy();
    await wait(1300);
    g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: "forwards" });
    await wait(500);
    st = out; drawItems(); syncCats(true);
    hint("Three cats are waiting by the door. Tap one to meet them.");
  }

  function openAdopt(a) {
    const c = a.cat, dlg = $("#adoptDlg"), visitor = a.mode === "visitor";
    const price = visitor ? c.price : CAT.first_cat_price, rare = CAT.rarity.find((r) => r.id === c.rarity);
    const full = st.cats.length >= st.capacity;
    $("#adoptCat").innerHTML = CatArt.standalone(c, "sit", 150);
    $("#adoptAbout").innerHTML = (visitor ? `<span class="rarity rarity-${esc(c.rarity)}">${"✦".repeat(rare.stars)} ${esc(rare.name)}</span> `
      + `${breedOf(c.breed) ? `<b>A special breed!</b> ` : ""}${c.legend ? "A legendary visitor, here for the most famous café in town! " : ""}${c.walk ? "Came because you walked 10,000 steps today! " : ""}${c.lure ? "Followed the scent of your catnip bouquet! " : ""}${c.wish ? "Came on your wish upon a shooting star! " : ""}${c.hat && !c.breed ? "A seasonal visitor! " : ""}${c.regular ? `👋 Back again: visited ${c.visits} times! ` : ""}Visiting until midnight.<br>` : "")
      + `<b>${esc(cap(c.personality))}</b>: ${esc(CAT.personalities[c.personality])}<br>`
      + `Loves ${esc(c.food)} and ${esc(c.toy)}. ${esc(describe(c))}`;
    $("#adoptName").value = "";
    $("#adoptName").disabled = full;
    $("#adoptBtn").disabled = full;
    $("#adoptBtn").textContent = full ? `The café is full (${st.capacity} cats)` : `🐾 Adopt for ${price} ⚡${visitor && c.stars ? ` + ${c.stars} 🌟` : ""}`;
    $("#adoptBtn").onclick = async () => {
      const name = $("#adoptName").value.trim();
      if (!name) { $("#adoptName").focus(); toast("Give them a name first."); return; }
      try {
        const out = await post("/api/cafe/adopt", { id: c.id, name });
        st = out;
        S.where[out.cat] = "main";
        if (out.visitor && S.actors.has(out.visitor)) {  // the visitor stays, now as one of hers
          S.actors.delete(out.visitor); a.cat = st.cats.find((x) => x.id === out.cat); a.mode = "home"; a.tagOff(); S.actors.set(out.cat, a);
        }
        dlg.close(); refreshEnergy();
        syncCats(); drawItems(); bar();
        const me = S.actors.get(out.cat);
        if (me) { me.queue = [async () => { me.pose("sit", "happy"); hearts(me); say(me, "Mrrp!"); await wait(3000, me); }]; me.interrupt(); }
        hint(st.cats.length === 1 ? `Welcome home, ${name}! Fill the bowl now and then, and find ${name} a cushion in the 🛒 Shop.`
          : `Welcome home, ${name}! 🐾`, 9000);
      } catch (e) { oops(e); }
    };
    $("#adoptDice").onclick = () => { $("#adoptName").value = pick(CAT.names); };
    dlg.showModal();
  }
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const breedOf = (id) => id && (CAT.breeds || []).find((b) => b.id === id);
  function describe(c) {
    const b = breedOf(c.breed);
    if (b) return `${b.name.startsWith("The ") ? "" : "A "}${b.name}. ${b.about}`;
    const coat = { point: "colour-point", tortie: "tortoiseshell", bicolour: "bicolour" }[c.pattern] || c.pattern;
    const bits = [c.build === "kitten" ? "A kitten" : c.build === "chubby" ? "A round" : "A", c.fur === "long" ? "long-haired" : "",
      c.pattern === "solid" ? c.coat : c.pattern === "calico" || c.pattern === "tortie" ? coat : `${c.coat} ${coat}`, "cat",
      c.eyes === "odd" ? "with one blue and one gold eye" : `with ${c.eyes} eyes`, c.ears === "folded" ? "and folded ears" : "", c.tail === "bob" ? "and a bobtail" : ""];
    return bits.filter(Boolean).join(" ").replace(" A ", " a ") + ".";
  }

  function openCard(id) {
    const c = st.cats.find((x) => x.id === id);
    if (!c) return;
    const d = new Date((c.adopted || 0) * 1000);
    const where = S.where[id] && S.where[id] !== S.area ? areaInfo(S.where[id]) : null;
    $("#catCardCat").innerHTML = CatArt.standalone(c, "sit", 150);
    $("#catCardName").value = c.name;
    $("#catCardAbout").innerHTML = `<b>${esc(cap(c.personality))}</b>: ${esc(CAT.personalities[c.personality])}<br>${esc(describe(c))}`
      + `<br>Favourite food: <b>${esc(c.food)}</b> · loves <b>${esc(c.toy)}</b>`;
    const full = Math.round((c.full ?? 1) * 100), fun = Math.round((c.fun ?? 1) * 100);
    const lv = c.level || 1, steps = CAT.love_levels, love = c.love || 0;
    const into = lv >= 5 ? 1 : (love - steps[lv - 1]) / (steps[lv] - steps[lv - 1]);
    const hearts = [1, 2, 3, 4, 5].map((i) => `<span class="${i <= lv ? "on" : ""}${lv >= 5 ? " gold" : ""}">${i <= lv ? "♥" : "♡"}</span>`).join("");
    const next = lv < 5 ? `Next ♥: ${esc(CAT.love_unlocks[lv])}` : "Loves you to bits. 💛";
    const has = CAT.love_unlocks.slice(1, lv).filter(Boolean);
    $("#catCardNeeds").innerHTML = `<div class="love-hearts" title="Affection">${hearts}</div>`
      + `<div class="need"><span>💖 Love</span><i><b class="love" style="width:${Math.round(into * 100)}%"></b></i><span>♥${lv}</span></div>`
      + `<p class="hint love-next">${next}${has.length ? `<br>Already: ${has.map(esc).join(" ")}` : ""}`
      + `<br>Warming today: 👋 ${petsToday(c)} of ${CAT.pets.a_day} pets${petWait(c)}${st.level >= CAT.snack.level ? ` · 🍪 ${snacksToday(c)} of ${CAT.snack.a_day} snacks` : ""} · 🧶 ${c.game_day === st.today ? "had today's game" : "a game would warm them"}</p>`
      + `<div class="need"><span>🍗 Food</span><i><b style="width:${full}%"></b></i><span>${full < CAT.hungry * 100 ? "Hungry!" : full < CAT.peckish * 100 ? "Peckish" : "Full"}</span></div>`
      + `<p class="hint">${esc(c.name)} ${appetiteText(c)}</p>`
      + (c.plump ? `<p class="hint">${c.plump > 1 ? "🍰" : "😸"} ${esc(c.name)} is ${c.plump > 1 ? "very" : "nicely"} well fed from all those treats. A game or the exercise wheel would do them good, and they'd love you a little more for it.</p>` : "")
      + (c.build === "kitten" && c.kitten_since ? `<p class="hint">🍼 Still a kitten: all grown up in about ${Math.max(1, Math.ceil((c.kitten_since + CAT.grow_days * 86400 - st.now) / 86400))} days.</p>` : "")
      + (c.grew && st.now - c.grew < 14 * 86400 ? `<p class="hint">🎂 All grown up now!</p>` : "")
      + (st.cats.find((x) => x.id === c.friend) ? `<p class="hint">💞 Best friends with ${esc(st.cats.find((x) => x.id === c.friend).name)}. They nap together, and love playtime for everyone (+1 ♥ each).</p>` : "")
      + `<div class="need"><span>🧶 Fun</span><i><b class="fun" style="width:${fun}%"></b></i><span>${fun < 35 ? "Bored!" : fun < 70 ? "Restless" : "Happy"}</span></div>`
      + `<p class="hint">With you since ${esc(d.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }))} · petted ${num(c.pets || 0)} times.`
      + ` Petting is free any time, and up to 3 pets a day, half an hour apart, warm ${esc(c.name)} to you.</p>`
      + (where ? `<p class="hint">Right now in ${esc(where.id === "main" ? "the café" : where.name.toLowerCase())} ${where.emoji}. <button type="button" class="linkish" id="catCardGo">Go there</button></p>` : "");
    if (where) $("#catCardGo").onclick = () => { $("#catCardDlg").close(); switchArea(where.id); };
    drawWear(c);
    const short = (c.trimmed || 0) > st.now, tt = st.trim;
    $("#catCardTrim").textContent = short ? `✂ Nails short · ${Math.max(1, Math.ceil((c.trimmed - st.now) / 86400))} more days` : `✂ Trim nails · ${tt.cost} ⚡`;
    $("#catCardTrim").disabled = short;
    $("#catCardTrim").title = `Short nails: ${c.name} leaves the furniture alone for ${tt.days} days (boxes are still fair game).`;
    $("#catCardTrim").onclick = () => trimNails(c.id);
    const fav = CAT.menu.find((f) => f.id === c.food) || CAT.menu.find((f) => f.love);
    const treated = c.treat_day === st.today;
    $("#catCardTreat").textContent = treated ? `${fav.emoji} Had a treat today` : `${fav.emoji} ${fav.name} · ${fav.per_cat} ⚡`;
    $("#catCardTreat").disabled = treated;
    $("#catCardTreat").title = treated ? `${c.name} can have another treat tomorrow.`
      : `A treat from your hand, just for ${c.name} (one a day): ${c.name}'s favourite. Fills ${c.name} up, and warms ${c.name} to you.`;
    $("#catCardTreat").onclick = () => treatOne(c.id);
    const sn = CAT.snack, why = snackWait(c);
    $("#catCardSnack").textContent = why ? `${sn.emoji} ${snacksToday(c) >= sn.a_day ? "Snacks done today" : "Snack later"}` : `${sn.emoji} Snack · ${sn.cost} ⚡`;
    $("#catCardSnack").disabled = !!why;
    $("#catCardSnack").title = why || `A little crunchy snack: +${sn.love} ♥. ${sn.a_day} a day, a couple of hours apart.`;
    $("#catCardSnack").onclick = () => snackFor([c.id]);
    $("#catCardSnack").classList.toggle("hidden", st.level < sn.level);  // snacks open at level 2
    $("#catCardPlay").textContent = `🧶 Play with ${c.name} · ${CAT.play_cost} ⚡`;
    $("#catCardPlay").onclick = () => playWith(c.id);
    $("#catCardSave").onclick = async () => {
      const name = $("#catCardName").value.trim();
      if (name && name !== c.name) { try { st = await post("/api/cafe/rename", { id: c.id, name }); syncCats(); } catch (e) { oops(e); } }
      $("#catCardDlg").close();
    };
    $("#catCardDlg").showModal();
  }

  // Outfits: bought for one cat, worn or taken off from its card.
  function drawWear(c) {
    const box = $("#catCardWear"), mine = c.outfits || [], wear = c.wear || {};
    box.innerHTML = `<div class="step">🎀 Outfits</div>`;
    const row = document.createElement("div");
    row.className = "chips";
    for (const o of CAT.outfits.filter((o) => o.level <= st.level + 1 || mine.includes(o.id))) {
      const b = document.createElement("button");
      const has = mine.includes(o.id), on = wear[o.on] === o.id, lock = o.level > st.level;
      b.type = "button"; b.className = "chip" + (on ? " on" : "") + (lock ? " locked" : "");
      b.textContent = has ? `${on ? "✓ " : ""}${o.name}` : lock ? `🔒 ${o.name} · level ${o.level}` : `${o.name} · ${price(o.price, o.stars)}`;
      b.disabled = lock;
      b.onclick = async () => {
        try {
          st = await post("/api/cafe/dress", { id: c.id, outfit: o.id });
          if (!has) refreshEnergy();
          const fresh = st.cats.find((x) => x.id === c.id), a = S.actors.get(c.id);
          if (a) { a.cat = fresh; redraw(a); }
          drawWear(fresh); cats();
          $("#catCardCat").innerHTML = CatArt.standalone(fresh, "sit", 150);
          if (!has) toast(`🎀 ${fresh.name} looks wonderful!`);
        } catch (e) { oops(e); }
      };
      row.appendChild(b);
    }
    box.appendChild(row);
  }
  function redraw(a) {  // new clothes: draw the cat again, in the same pose
    const pose = a.art.dataset.pose, cls = [...a.art.classList].filter((k) => k !== "cat");
    a.inner.innerHTML = CatArt.svg(a.cat, `a${++S.uid}`);
    a.art = a.inner.querySelector(".cat");
    a.art.classList.add(...cls);
    a.k = (a.cat.build === "kitten" ? 0.8 : a.cat.build === "big" ? 1.12 : 1) * 1.5;  // a kitten that just grew up
    a.put(a.x, a.y, a.s, a.depth);
    a.pose(pose || "sit");
  }

  // ✂ Nails: a squirm, a hiss, a treat and a sulk.
  // From the card: the cat comes over (from another room, through the door) for what happens next.
  function fetchCat(id) {
    let a = S.actors.get(id);
    if (!a) { comeIn(st.cats.find((c) => c.id === id)); a = S.actors.get(id); }
    return a;
  }
  async function trimNails(id) {
    let out;
    try { out = await post("/api/cafe/trim", { id }); } catch (e) { oops(e); return; }
    st = out; $("#catCardDlg").close(); refreshEnergy(); updateCats();
    const a = fetchCat(id);
    if (!a) return;
    toast(`✂ ${a.cat.name}'s nails are short: no scratching the furniture for ${out.days} days.`);
    a.queue = [async (a) => {
      if (a.spot && (a.spot.elevated || a.spot.chain)) await a.leaveSpot();
      a.pose("sit"); a.face(1); think(a, "✂");
      const w = a.art.animate([{ transform: "rotate(0)" }, { transform: "rotate(-9deg)" }, { transform: "rotate(9deg)" }, { transform: "rotate(-7deg)" }, { transform: "rotate(0)" }],
        { duration: 600, iterations: 3 });
      await w.finished.catch(() => {});
      say(a, "Hiss!"); await wait(1600, a);
      say(a, pick(["…a treat?", "Mrrrp.", "Hmph."])); hearts(a); a.pose("sit", "eating"); await wait(1800, a);
      a.pose("loaf"); a.face(-1); think(a, "😾"); await wait(rand(6000, 9000), a);
    }];
    a.interrupt();
  }

  // Pets that warm a cat: up to 3 a day, half an hour apart.
  const petsToday = (c) => (c.pet_day === st.today ? Math.min(CAT.pets.a_day, c.pets_today || 0) : 0);
  function petWait(c) {
    if (petsToday(c) >= CAT.pets.a_day) return "";
    const left = Math.ceil(((c.pet_warm_at || 0) + CAT.pets.gap_minutes * 60 - st.now) / 60);
    return left > 0 ? ` (next in ${left} min)` : "";
  }
  async function petAll() {
    let out;
    try { out = await post("/api/cafe/pet_all"); } catch (e) { oops(e); return; }
    st = out; updateCats();
    for (const a of S.actors.values()) {
      if (a.mode !== "home") continue;
      a.queue = [async (a) => { await wait(rand(0, 1200), a); a.pose(a.art.dataset.pose === "sleep" ? "loaf" : a.art.dataset.pose, "happy"); hearts(a); await wait(2500, a); }];
      a.interrupt();
    }
    toast(out.petted ? "👋 A stroke for everyone. Purrr…" : st.cats.every((c) => petsToday(c) >= CAT.pets.a_day)
      ? "They've all had plenty of cuddles today. Still purring!" : "Purrr… They loved that. Pets warm them again in a little while.");
    setTimeout(() => loveUps(out.levels), 2500);
  }

  async function playAll() {
    let out;
    const played = st.cats.every((c) => c.game_day === st.today);
    try { out = await post("/api/cafe/playtime"); } catch (e) { oops(e); return; }
    st = out; refreshEnergy(); updateCats();
    toast(played ? "🧶 Playtime! Everyone's having fun. They've had today's game, so more love tomorrow." : "🧶 Playtime! Everyone's having fun.");
    setTimeout(() => loveUps(out.levels), 2500);
    for (const a of S.actors.values()) {
      if (a.mode !== "home") continue;
      a.queue = [async (a) => {
        await wait(rand(0, 900), a);
        if (S.spots.some((s) => s.kind === "play") && Math.random() < 0.6) await ACTS.play(a);
        else { await a.leaveSpot(); a.pose("walk", "crouch"); await wait(rand(400, 800), a); await a.move(a.x + pick([-1, 1]) * rand(30, 70), a.y, { jump: true }); a.pose("sit", "happy"); }
        hearts(a); await wait(1500, a);
      }];
      a.interrupt();
    }
  }

  // In words, from the cat's own hunger curve.
  function appetiteText(c) {
    const big = CAT.appetite.big.includes(c.personality) || CAT.appetite.big.includes(c.build);
    const k = c.curve ?? 1, h = Math.round(c.hours ?? 24);
    const shape = k < 0.8 ? "gets peckish soon after a meal, then holds out" : k > 1.25 ? "stays full for ages, then gets hungry all at once" : "gets hungry little by little";
    return `${shape}: hungry about ${h} hours after a meal${big ? ", and eats a double portion" : ""}.`;
  }

  // 🍪 Snacks: 2 a day for each cat, a couple of hours apart (the server says the same).
  const snacksToday = (c) => (c.snack_day === st.today ? c.snacks_today || 0 : 0);
  function snackWait(c) {
    if (snacksToday(c) >= CAT.snack.a_day) return `${c.name} has had today's snacks. More tomorrow!`;
    const left = Math.ceil(((c.snack_at || 0) + CAT.snack.gap_minutes * 60 - st.now) / 60);
    return left > 0 ? `${c.name} had a snack not long ago. Another in ${left} min.` : "";
  }
  async function snackFor(ids) {
    let out;
    try { out = await post("/api/cafe/snack", ids ? { id: ids[0] } : { all: true }); } catch (e) { oops(e); return; }
    st = out; $("#catCardDlg").open && $("#catCardDlg").close(); refreshEnergy(); updateCats();
    const fed = out.snacked.map((id) => (ids ? fetchCat(id) : S.actors.get(id))).filter(Boolean);
    toast(ids ? `${CAT.snack.emoji} ${st.cats.find((c) => c.id === ids[0])?.name || "They"} crunched it up! (+${CAT.snack.love} ♥)`
      : `${CAT.snack.emoji} Snacks for ${out.snacked.length} ${out.snacked.length === 1 ? "cat" : "cats"}! Crunch crunch. (+${CAT.snack.love} ♥ each)`);
    setTimeout(() => loveUps(out.levels), 2000);
    for (const a of fed) {
      a.queue = [async (a) => {
        await wait(rand(0, 900), a);
        if (a.spot && (a.spot.elevated || a.spot.chain)) await a.leaveSpot();
        a.pose("sit"); think(a, CAT.snack.emoji); await wait(900, a);
        a.pose("walk", "eating"); await wait(rand(1500, 2500), a);
        a.pose("sit", "happy"); if (Math.random() < 0.5) say(a, pick(["Crunch!", "Nom!", "Mrrp!"])); await wait(2000, a);
      }];
      a.interrupt();
    }
  }
  async function treatOne(id) {
    let out;
    try { out = await post("/api/cafe/treat", { id }); } catch (e) { oops(e); return; }
    st = out; $("#catCardDlg").close(); refreshEnergy(); updateCats();
    const a = fetchCat(id), f = CAT.menu.find((x) => x.id === out.food);
    if (!a) return;
    toast(`${f.emoji} ${a.cat.name} loves it!`);
    setTimeout(() => loveUps(out.levels), 2000);
    a.queue = [async (a) => {
      if (a.spot && (a.spot.elevated || a.spot.chain)) await a.leaveSpot();
      a.pose("sit"); a.face(1); think(a, f.emoji); await wait(1200, a);
      a.pose("walk", "eating"); await wait(rand(3000, 4500), a);
      a.pose("sit", "happy"); hearts(a); await wait(2500, a);
    }];
    a.interrupt();
  }

  async function playWith(id) {
    let out;
    try { out = await post("/api/cafe/play", { id }); } catch (e) { oops(e); return; }
    st = out; $("#catCardDlg").close(); refreshEnergy(); updateCats();
    const a = fetchCat(id);
    if (!a) return;
    if (out.favourite) toast(`${a.cat.name} loves that game! 💖`);
    else if (out.fit) toast(`${a.cat.name} needed that run around! 💪 (+1 ♥)`);
    else if (!out.warmed) toast(`${a.cat.name} had fun! The first game of the day warms them to you: more love tomorrow.`);
    a.queue = [async (a) => {
      if (S.spots.some((s) => s.kind === "play")) await ACTS.play(a);
      else {  // no toys yet: she plays with a ribbon; the cat bats at it
        await a.leaveSpot();
        for (let i = 0; i < 4; i++) {
          a.pose("walk", "crouch"); await wait(rand(400, 700), a);
          await a.move(a.x + pick([-1, 1]) * rand(20, 50), a.y, { jump: true });
          a.pose("sit", "happy"); await wait(rand(400, 800), a);
        }
      }
      hearts(a);
      await wait(2000, a);
    }];
    a.interrupt();
    loveUps(out.levels);
  }

  async function askName(first) {
    const dlg = $("#cafeNameDlg");
    $("#cafeNameInput").value = st.name || "";
    $("#cafeNameIdeas").innerHTML = "";
    for (const n of CAT.cafe_names) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip"; b.textContent = n;
      b.onclick = () => { $("#cafeNameInput").value = n; };
      $("#cafeNameIdeas").appendChild(b);
    }
    $("#cafeNameTitle").textContent = first ? "Welcome to your café! What's it called?" : "Rename your café";
    $("#cafeNameSave").onclick = async () => {
      const name = $("#cafeNameInput").value.trim();
      if (!name) { toast("Give your café a name."); return; }
      try { st = await post("/api/cafe/name", { name }); } catch (e) { oops(e); return; }
      dlg.close(); drawRoom(); bar();
      if (!st.gift) hint("Someone left a present in the middle of the room… tap the gift 🎁");
    };
    dlg.showModal();
  }

  // ---------------------------------------------------------------- shop, arranging, feeding
  const SHOP_TABS = [["floor", "🛋 Furniture"], ["toy", "🧶 Toys"], ["wall", "🖼 Walls"], ["sill", "🪟 Window & ceiling"], ["style", "🎨 Wallpaper & floor"],
    ["special", "🌟 Special"], ["build", "🏗 Build"]];
  const price = (n, stars) => [n ? `${n} ⚡` : "", stars ? `${stars} 🌟` : ""].filter(Boolean).join(" + ");
  const stars = () => (energy.v && energy.v.on ? energy.v.stars || 0 : Infinity);
  let shopTab = "floor";
  function openShop() {
    endTry(true);  // a look she was trying goes back first
    drawShop();
    $("#shopDlg").showModal();
  }
  function drawShop() {
    const tabs = $("#shopTabs");
    tabs.innerHTML = "";
    for (const [k, name] of SHOP_TABS) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip" + (shopTab === k ? " on" : ""); b.textContent = name;
      b.onclick = () => { shopTab = k; drawShop(); };
      tabs.appendChild(b);
    }
    const kinds = { floor: ["floor", "rug"], toy: ["toy"], wall: ["wall", "climb"], sill: ["sill", "ceiling"], style: ["wallpaper", "floorstyle"], special: [], build: [] }[shopTab];
    const list = $("#shopList"), total = myEnergy();
    list.innerHTML = "";
    if (shopTab === "build") { buildList(list, total); return; }
    if (shopTab === "style" && S.area !== "main") list.insertAdjacentHTML("beforeend", `<h4 class="shop-head">🎨 Wallpaper & floor (for the café)</h4>`);
    if (shopTab === "special") list.appendChild(bouquetCard());
    const near = (i) => (i.level || 1) <= st.level + 1;  // what she can buy now, and a peek at the next level
    const all = CAT.items.filter((i) => (shopTab === "special" ? i.stars : kinds.includes(i.kind)) && i.price >= 0);
    const later = all.filter((i) => !near(i)).length;
    const shown = all.filter(near)
      .sort((a, b) => (st.locks[a.id] ? 1 : 0) - (st.locks[b.id] ? 1 : 0) || (a.level || 1) - (b.level || 1));
    for (const it of shown) {
      const owned = st.owned[it.id] || 0, style = ["wallpaper", "floorstyle"].includes(it.kind);
      const using = style && (st.wallpaper === it.id || st.floor === it.id)
        && (!st.themes.on.main || st.themes.over.includes(it.kind === "wallpaper" ? "wallpaper" : "floor"));  // not hidden by a makeover
      const have = style && (owned || it.price === 0);
      const card = document.createElement("div");
      const lock = st.locks[it.id], once = it.kind === "bowl" && owned;
      card.className = "shop-item" + (lock ? " locked" : "");
      card.innerHTML = `${CafeArt.thumb(it.id)}<div><b>${esc(it.name)}</b><span class="hint">${esc(it.about)}</span>`
        + (lock ? `<small class="lock">🔒 ${esc(lock)}</small>`
          : `<small>${"★".repeat(it.cozy)}${it.cozy ? " cosy" : ""}${owned && !style ? ` · you have ${owned}` : ""}</small>`) + `</div>`;
      const btn = document.createElement("button");
      btn.type = "button";
      if (style && using) { btn.className = "ghost small"; btn.textContent = "In use"; btn.disabled = true; }
      else if (once) { btn.className = "ghost small"; btn.textContent = "Yours ✓"; btn.disabled = true; }
      else if (have) { btn.className = "ghost small"; btn.textContent = "Use"; btn.onclick = () => use(it); }
      else if (lock) { btn.className = "ghost small"; btn.textContent = `🔒 ${price(it.price, it.stars)}`; btn.disabled = true; }
      else {
        btn.className = "primary small"; btn.textContent = price(it.price, it.stars);
        btn.disabled = it.price > total || (it.stars || 0) > stars(); btn.onclick = () => buy(it);
      }
      if (style && !using) {
        const act = { text: btn.textContent, off: btn.disabled, primary: btn.className.startsWith("primary"), go: btn.onclick };
        if (act.primary) act.text = `Buy · ${act.text}`;
        shopButtons(card, [{ text: "👀 Try it", go: () => tryOn(it.kind === "wallpaper" ? { wallpaper: it.id } : { floor: it.id }, it.name, act) }, act]);
      } else card.appendChild(btn);
      list.appendChild(card);
    }
    if (later) list.insertAdjacentHTML("beforeend", `<p class="hint shop-later">✨ ${later} more ${later === 1 ? "thing opens" : "things open"} as your café grows.</p>`);
    if (shopTab === "style") looksList(list);
  }
  async function buy(it) {
    try {
      const out = await post("/api/cafe/buy", { item: it.id, area: S.area });
      st = out; drawRoom(); drawItems(); bar(); await refreshEnergy(); drawShop();
      const there = out.slot && areaOf(out.slot) !== S.area ? areaInfo(areaOf(out.slot)) : null;
      toast(out.slot === null && !["wallpaper", "floorstyle", "bowl"].includes(it.kind) ? `${it.name}: no room for it, so it's in storage. Use ✎ Arrange.`
        : it.cheers && st.cats.length ? `📦 A new ${it.name.toLowerCase()}! Everyone's cheered up.`
        : there ? `🛒 ${it.name} went in ${there.id === "main" ? "the café" : there.name.toLowerCase()} ${there.emoji}` : `🛒 ${it.name} is in your café!`);
      if (out.slot && !there) showSpot(CAT.slots[out.slot].x);
    } catch (e) { oops(e); }
  }
  // Buttons side by side under a shop card's text: [{ text, go, primary, off, title }].
  function shopButtons(card, btns) {
    const row = document.createElement("div");
    row.className = "shop-btns";
    for (const x of btns) {
      const b = document.createElement("button");
      b.type = "button"; b.className = x.primary ? "primary small" : "ghost small"; b.textContent = x.text; b.disabled = !!x.off;
      if (x.title) b.title = x.title;
      if (x.go) b.onclick = x.go;
      row.appendChild(b);
    }
    card.appendChild(row);
  }
  // Makeovers for the room on screen, bought once with 🌟 and switched for free, below the wallpapers and floors.
  function looksList(list) {
    const mine = CAT.themes.filter((t) => t.area === S.area), on = st.themes.on[S.area];
    if (!mine.length) return;
    const here = S.area === "main" ? "the café" : areaInfo(S.area).name.toLowerCase();
    list.insertAdjacentHTML("beforeend", `<h4 class="shop-head">🌟 Makeovers for ${esc(here)}</h4>`
      + `<p class="hint">The whole room changes at once: walls, floor and decorations. Bought once with 🌟, then switch any time for free.${S.area === "main" ? " Your things stay, and you can put another wallpaper or floor on top." : " Your things stay."}</p>`);
    const card = (emoji, name, about, lock, btns) => {
      const c = document.createElement("div");
      c.className = "shop-item" + (lock ? " locked" : "");
      c.innerHTML = `<span class="food-emoji">${emoji}</span><div><b>${esc(name)}</b><span class="hint">${esc(about)}</span>${lock ? `<small class="lock">🔒 ${esc(lock)}</small>` : ""}</div>`;
      shopButtons(c, btns);
      list.appendChild(c);
    };
    card("🏠", "As it came", S.area === "main" ? "Your own wallpaper and floor from the shop." : "The room's own look.", "",
      [on ? { text: "Use", go: () => setLook(null) } : { text: "In use", off: true }]);
    for (const t of mine) {
      const lock = t.level > st.level, tryIt = { text: "👀 Try it", go: () => tryLook(t) };
      if (on === t.id && S.area === "main" && st.themes.over.length) card(t.emoji, t.name, t.about, "", [tryIt, { text: "Its own walls & floor", go: () => setLook(t) }]);
      else if (on === t.id) card(t.emoji, t.name, t.about, "", [{ text: "In use", off: true }]);
      else if (st.themes.owned.includes(t.id)) card(t.emoji, t.name, t.about, "", [tryIt, { text: "Use", go: () => setLook(t) }]);
      else if (lock) card(t.emoji, t.name, t.about, `Opens at level ${t.level}: ${CAT.levels[t.level - 1].name}`, [tryIt, { text: `🔒 ${price(0, t.stars)}`, off: true }]);
      else card(t.emoji, t.name, t.about, "", [tryIt, { text: `Buy · ${price(0, t.stars)}`, primary: true, off: t.stars > stars(),
        title: t.stars > stars() ? "Not enough 🌟 yet" : "", go: () => setLook(t) }]);
    }
  }
  // Try a makeover on before buying it.
  function tryLook(t) {
    const lock = t.level > st.level, poor = t.stars > stars(), owned = st.themes.owned.includes(t.id);
    tryOn(t, `${t.emoji} ${t.name}`, owned ? { text: "Use", go: () => setLook(t) }
      : { text: lock ? `🔒 Level ${t.level}` : `Buy · ${price(0, t.stars)}`, off: lock || poor, go: () => setLook(t),
        title: lock ? `Opens at level ${t.level}: ${CAT.levels[t.level - 1].name}` : poor ? "Not enough 🌟 yet" : "" });
  }
  // Try a room on: only the drawing changes, nothing is saved. what: a makeover, or { wallpaper } or { floor } from the shop,
  // which are the café's, so she is taken there for the peek. btn: the button that buys or uses it.
  function tryOn(what, name, btn) {
    const from = S.area;
    $("#shopDlg").close();
    if (S.arranging) arrange(false);
    if (!what.id && S.area !== "main") switchArea("main");
    S.trying = what;
    drawRoom();
    showSpot(400, false);
    $(".cafe-bar:not(.cafe-try)").classList.add("hidden");
    $("#cafeTry").classList.remove("hidden");
    $("#cafeTryName").textContent = name;
    const go = $("#cafeTryBuy");
    go.textContent = btn.text; go.disabled = !!btn.off; go.title = btn.title || "";
    go.onclick = async () => { endTry(false); await btn.go(); };
    const back = $("#cafeTryBack");
    const done = () => { endTry(true); if (S.area !== from) switchArea(from); openShop(); };
    back.onclick = done;
    hint(`👀 This is how ${S.area === "main" ? "the café" : areaInfo(S.area).name.toLowerCase()} would look.`, 3000);
    let left = 3;  // a 3-second peek, then the room goes back by itself and the shop opens again
    back.textContent = `Back · ${left}`;
    clearInterval(S.tryTimer);
    S.tryTimer = setInterval(() => {
      if (S.trying !== what) { clearInterval(S.tryTimer); return; }
      left -= 1;
      if (left > 0) { back.textContent = `Back · ${left}`; return; }
      done();
      S.ly.room.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 500, easing: "ease-out" });
    }, 1000);
  }
  function endTry(redraw) {
    if (!S.trying) return;
    S.trying = null;
    clearInterval(S.tryTimer);
    $("#cafeTry").classList.add("hidden");
    $(".cafe-bar:not(.cafe-try)").classList.remove("hidden");
    if (redraw) drawRoom();
  }
  async function setLook(t) {
    const bought = t && !st.themes.owned.includes(t.id);
    try { st = await post("/api/cafe/theme", { area: S.area, theme: t ? t.id : "classic" }); } catch (e) { oops(e); drawRoom(); return; }
    drawRoom(); drawItems(); bar(); drawShop();
    if (bought) { refreshEnergy(); toast(`${t.emoji} ${t.name}: a new look!`); }
    S.ly.room.animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: 700, easing: "ease-out" });
  }
  // Kittens that grew up and new best friends: told once, when she opens the café.
  function catNews() {
    let seen;
    try { seen = JSON.parse(localStorage.getItem("cafeNews") || "[]"); } catch { seen = []; }
    const out = [];
    for (const c of st.cats) {
      if (c.grew && st.now - c.grew < 7 * 86400 && !seen.includes(`grew:${c.id}`)) {
        out.push(`🎂 ${c.name} is all grown up!`); seen.push(`grew:${c.id}`);
      }
      const f = st.cats.find((x) => x.id === c.friend), key = `friend:${[c.id, c.friend].sort().join()}`;
      if (f && !seen.includes(key)) { out.push(`💞 ${c.name} and ${f.name} are best friends now!`); seen.push(key); }
    }
    try { localStorage.setItem("cafeNews", JSON.stringify(seen.slice(-300))); } catch { /* private mode */ }
    out.forEach((t, i) => setTimeout(() => toast(t), 1500 + i * 3500));
  }
  async function pickCatnip() {
    let out;
    try { out = await post("/api/cafe/catnip"); } catch (e) { oops(e); return; }
    st = out; drawItems(); bar();
    for (const a of S.actors.values()) if (a.mode === "home") { hearts(a); if (Math.random() < 0.5) say(a, pick(["Prrr!", "Mrrp~", "😻"])); }
    toast(`🌿 Fresh catnip! Every cat loves you a little more (+${CAT.wings.find((w) => w.id === "greenhouse").catnip} ♥)`);
  }
  async function makeWish() {
    try { st = await post("/api/cafe/wish"); } catch (e) { oops(e); return; }
    for (let i = 0; i < 12; i++) fx(`<text font-size="${rand(18, 30).toFixed(0)}" text-anchor="middle">${pick(["✨", "⭐", "🌟"])}</text>`, 1120 + rand(-120, 120), rand(200, 500),
      [{ o: 0 }, { y: -rand(40, 120), o: 1 }, { y: -rand(160, 260), o: 0 }], 1600 + rand(0, 700));
    setTimeout(() => { switchArea("main"); showSpot(0); hint("🌠 Your wish came true… someone rare is at the door!", 7000); }, 1400);
  }
  // Wings for her rooms: what's built, what she can build now, and the next one or two to come.
  function buildList(list, total) {
    list.insertAdjacentHTML("beforeend", `<p class="hint">A wing makes a room 400 wider: ★${CAT.wing_cozy} cosy, new places for things, and room for ${CAT.wing_cats} more cats in that room.</p>`);
    const near = CAT.wings.filter((w) => w.level <= st.level + 1);
    for (const w of near) {
      const lock = st.wing_locks[w.id], built = lock === "Built", room = areaInfo(w.area);
      const card = document.createElement("div");
      card.className = "shop-item" + (lock && !built ? " locked" : "");
      card.innerHTML = `<span class="food-emoji">${w.emoji}</span><div><b>${esc(w.name)}</b><span class="hint">${esc(w.about)}${w.does ? ` <b>${esc(w.does)}</b>` : ""}</span>`
        + `<small${lock && !built ? ' class="lock"' : ""}>${lock && !built ? `🔒 ${esc(lock)}` : `${room.emoji} ${w.area === "main" ? "The café" : esc(room.name)}, to the ${w.side}`}</small></div>`;
      const btn = document.createElement("button");
      btn.type = "button";
      if (built) { btn.className = "ghost small"; btn.textContent = "Built ✓"; btn.onclick = () => { $("#shopDlg").close(); goSee(w); }; }
      else if (lock) { btn.className = "ghost small"; btn.textContent = `🔒 ${price(w.price, w.stars)}`; btn.disabled = true; }
      else { btn.className = "primary small"; btn.textContent = `🏗 ${price(w.price, w.stars)}`; btn.disabled = w.price > total || (w.stars || 0) > stars(); btn.onclick = () => buildWing(w); }
      card.appendChild(btn);
      list.appendChild(card);
    }
    const later = CAT.wings.length - near.length;
    if (later) list.insertAdjacentHTML("beforeend", `<p class="hint shop-later">✨ ${later} more ${later === 1 ? "wing opens" : "wings open"} as your café grows.</p>`);
  }
  const wingMid = (w) => (w.side === "left" ? -200 : 1000 + 400 * CAT.wings.filter((x) => x.area === w.area && x.side === "right").indexOf(w));
  function goSee(w) {  // to the wing's room, scrolled to the wing
    if (S.area !== w.area) switchArea(w.area);
    setTimeout(() => showSpot(wingMid(w)), 200);
  }
  async function buildWing(w) {
    let out;
    try { out = await post("/api/cafe/build", { wing: w.id }); } catch (e) { oops(e); return; }
    st = out; $("#shopDlg").close(); refreshEnergy();
    if (S.area !== w.area) switchArea(w.area); else { drawRoom(); drawItems(); syncCats(true); bar(); }
    const part = S.ly.room.querySelector(`.wing-${w.id}, .${w.id}`);
    if (part) part.animate([{ opacity: 0, transform: "translateY(-30px)" }, { opacity: 1, transform: "none" }], { duration: 1200, easing: "ease-out" });
    goSee(w);
    const mid = wingMid(w);
    for (let i = 0; i < 14; i++) {
      fx(`<text font-size="${rand(22, 34).toFixed(0)}" text-anchor="middle">${pick(["✨", "⭐", "🎉"])}</text>`, mid + rand(-160, 160), rand(150, 500),
        [{ o: 0 }, { y: -rand(60, 160), o: 1 }, { y: -rand(200, 320), o: 0 }], 1600 + rand(0, 900));
    }
    toast(`🏗 ${w.name} is built!`);
    hint(`${w.emoji} ${w.name}: ★${CAT.wing_cozy} cosier, room for ${CAT.wing_cats} more cats here, and new places for things. ✎ Arrange to fill it.`, 9000);
  }
  function bouquetCard() {
    const b = CAT.bouquet, card = document.createElement("div"), lock = st.level < b.level;
    card.className = "shop-item" + (lock ? " locked" : "");
    card.innerHTML = `<span class="food-emoji">🌿</span><div><b>${esc(b.name)}</b><span class="hint">${esc(b.about)}</span>`
      + (lock ? `<small class="lock">🔒 Opens at level ${b.level}: ${esc(CAT.levels[b.level - 1].name)}</small>` : `<small>Once a day</small>`) + `</div>`;
    const btn = document.createElement("button");
    btn.type = "button";
    if (lock) { btn.className = "ghost small"; btn.textContent = `🔒 ${price(0, b.stars)}`; btn.disabled = true; }
    else if (!st.bouquet) { btn.className = "ghost small"; btn.textContent = "Tomorrow"; btn.disabled = true; }
    else {
      btn.className = "primary small"; btn.textContent = price(0, b.stars); btn.disabled = b.stars > stars() || !st.cats.length;
      btn.onclick = async () => {
        try {
          st = await post("/api/cafe/bouquet"); $("#shopDlg").close(); refreshEnergy();
          if (S.area !== "main") switchArea("main"); else { syncCats(true); bar(); }
          showSpot(0); hint("🌿 Something rare caught the scent… someone's at the door!", 7000);
        } catch (e) { oops(e); }
      };
    }
    card.appendChild(btn);
    return card;
  }
  // Scroll a wide café so x is in view.
  function showSpot(x, smooth = true) {
    const box = $("#cafeScroll"), g = span(), W = g.x1 - g.x0;
    if (W <= 800) { box.scrollLeft = 0; return; }
    const px = ((x - g.x0) / W) * box.scrollWidth - box.clientWidth / 2;
    box.scrollTo({ left: Math.max(0, px), behavior: smooth ? "smooth" : "auto" });
  }

  // ---------------------------------------------------------------- the café's level
  async function openLevel() {
    endTry(true);
    await refreshEnergy();  // fresh totals for the button
    const lv = CAT.levels[st.level - 1], nx = st.next;
    $("#levelTitle").textContent = `Level ${lv.n} · ${lv.name}`;
    $("#levelNow").innerHTML = esc(`Room for ${st.capacity} cats · ★${st.cozy} cosy · 🌟 ${energy.v && energy.v.on ? energy.v.stars || 0 : "—"} ${energy.v && energy.v.stars === 1 ? "star" : "stars"} `
      + "(one for every 10,000-step day)") + (lv.n > 1 ? `<br>This level brought: ${esc(lv.opens)}` : "");
    const btn = $("#levelBtn");
    if (!nx) {
      $("#levelNext").innerHTML = `<p class="level-done">🏆 The most famous cat café in town. Nothing left to build, everything left to enjoy.</p>`;
      btn.classList.add("hidden");
    } else {
      const ready = nx.checklist.every((x) => x.done);
      $("#levelNext").innerHTML = `<h4>Next: level ${nx.n} · ${esc(nx.name)}</h4>`
        + `<ul class="checklist">${nx.checklist.map((x) => `<li class="${x.done ? "done" : ""}">${x.done ? "✓" : "○"} ${esc(x.text)}</li>`).join("")}</ul>`
        + (nx.checklist.some((x) => x.wing && !x.done) ? `<p><button type="button" class="ghost small" id="levelBuild">🏗 Wings are built in the shop</button></p>` : "")
        + `<p class="level-opens">✨ ${esc(CAT.levels[nx.n - 1].teaser || "A surprise…")} <span class="hint">(You'll see what's new when you get there.)</span></p>`;
      const lb = $("#levelBuild");
      if (lb) lb.onclick = () => { $("#levelDlg").close(); shopTab = "build"; openShop(); };
      btn.classList.remove("hidden");
      btn.textContent = ready ? `⬆ Level up · ${price(nx.price, nx.stars)}` : `${price(nx.price, nx.stars)} once it's all ticked`;
      const total = myEnergy();
      const short = [nx.price > total && `${num(nx.price - total)} more ⚡`, (nx.stars || 0) > stars() && `${(nx.stars || 0) - stars()} more 🌟 (a 10,000-step day each)`].filter(Boolean);
      if (ready && short.length) $("#levelNext").insertAdjacentHTML("beforeend", `<p class="hint">Almost! You need ${short.join(" and ")}.</p>`);
      btn.disabled = !ready || short.length > 0;
      btn.onclick = levelUp;
    }
    $("#levelDlg").showModal();
  }
  async function levelUp() {
    const areasBefore = st.areas.length;
    let out;
    try { out = await post("/api/cafe/level"); } catch (e) { oops(e); return; }
    st = out; $("#levelDlg").close(); refreshEnergy();
    const lv = CAT.levels[st.level - 1];
    if (st.areas.length > areasBefore) {  // a new room: go and see it, and some cats come along
      const id = st.areas[st.areas.length - 1];
      S.area = "";
      for (const c of st.cats) if (Math.random() < 0.4 && roomFree(id)) S.where[c.id] = id;
      switchArea(id);
      S.ly.room.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1200, easing: "ease-out" });
    } else { drawRoom(); drawItems(); bar(); }
    const g = span();
    for (let i = 0; i < 26; i++) {
      fx(`<text font-size="${rand(22, 36).toFixed(0)}" text-anchor="middle">${pick(["✨", "⭐", "🎉", "💖", "🌟"])}</text>`, rand(g.x0 + 60, g.x1 - 60), rand(150, 500),
        [{ o: 0 }, { y: -rand(60, 160), o: 1 }, { y: -rand(200, 320), o: 0 }], 1600 + rand(0, 900));
    }
    for (const a of S.actors.values()) if (a.mode === "home") { a.queue = [async (a) => { await ACTS.front(a); hearts(a); }]; a.interrupt(); }
    toast(`⬆ Level ${lv.n}: ${lv.name}!`);
    $("#cafeHint").classList.add("hidden");  // "ready to grow" is done
    setTimeout(() => {  // the surprise: what this level brings, only now
      $("#levelUpTitle").textContent = `🎉 Level ${lv.n} · ${lv.name}`;
      $("#levelUpOpens").textContent = `✨ ${lv.opens}`;
      $("#levelUpDlg").showModal();
    }, 1800);
  }
  async function use(it) {
    try { st = await post("/api/cafe/place", { item: it.id }); drawRoom(); drawItems(); bar(); drawShop(); } catch (e) { oops(e); }
  }

  // ---------------------------------------------------------------- the album
  const GROUPS = { solid: "Solid", tabby: "Tabby", spotted: "Spotted", tuxedo: "Tuxedo", bicolour: "Bicolour", calico: "Calico",
    tortie: "Tortoiseshell", point: "Colour-point", smoke: "Smoke", special: "Special", breeds: "✨ Special breeds" };
  const SPECIAL = { "eyes:odd": "Odd eyes", "ears:folded": "Folded ears", "tail:bob": "Bobtail", "fur:long": "Long-haired",
    "hat:santa": "Santa hat", "hat:witch": "Witch hat" };
  let pages = null;
  async function openAlbum() {
    try { if (!pages) pages = (await api("/api/cafe/album")).pages; } catch (e) { oops(e); return; }
    const seen = new Set(st.seen), had = new Set(st.had);
    const found = pages.filter((p) => seen.has(p.key)).length, kept = pages.filter((p) => had.has(p.key)).length;
    $("#albumCount").textContent = `Seen ${found} of ${pages.length} kinds of cat · adopted ${kept}`;
    const box = $("#albumPages");
    let html = "";
    if (st.cats.length) {
      html += `<h4>My cats</h4><div class="album-grid mine">` + st.cats.map((c) =>
        `<div class="album-cell had${c.level >= 5 ? " gold" : ""}">${CatArt.standalone(c, c.level >= 5 ? "sit" : "loaf", 70).replace('class="cat', `class="cat${c.level >= 5 ? " happy" : ""}`)}`
        + `<span>${esc(c.name)}</span><small>${"♥".repeat(c.level || 1)}</small></div>`).join("") + `</div>`;
    }
    for (const [g, title] of Object.entries(GROUPS)) {
      const mine = pages.filter((p) => p.group === g);
      html += `<h4>${title} <span class="opt">${mine.filter((p) => seen.has(p.key)).length}/${mine.length}</span></h4><div class="album-grid">`;
      for (const p of mine) {
        const state = had.has(p.key) ? "had" : seen.has(p.key) ? "seen" : "unseen";
        const label = p.name || SPECIAL[p.key] || cap(p.key.split(":")[1].replace("warm", "classic").replace("dilute", "soft"));
        const tip = (state === "unseen" ? "Not met yet" : state === "seen" ? "Seen, not adopted yet" : "Adopted!") + (p.hint ? `. ${p.hint}.` : "");
        html += `<div class="album-cell ${state}${p.hint ? " breed" : ""}" title="${esc(tip)}">`
          + CatArt.standalone(p.cat, "sit", 56) + `<span>${state === "unseen" && !p.hint ? "?" : esc(label)}</span>`
          + (p.hint && state !== "had" ? `<em>${esc(p.hint.replace("Comes to a café with the ", "needs the ").replace(/ in it$/, "").replace("Comes once the café reaches level ", "level ").replace(/:.*/, ""))}</em>` : "")
          + `${state === "had" ? "<small>♥</small>" : ""}</div>`;
      }
      html += `</div>`;
    }
    box.innerHTML = html;
    $("#albumDlg").showModal();
  }

  function arrange(on) {
    S.arranging = on;
    $("#cafeArrange").textContent = on ? "✓ Done arranging" : "✎ Arrange";
    S.svg.classList.toggle("arranging", on);
    if (on) { drawSlots(); hint("Tap a + to put something there, or a thing to move it away.", 6000); } else S.ly.slots.innerHTML = "";
  }
  function drawSlots() {
    S.ly.slots.innerHTML = "";
    for (const [slot, p] of Object.entries(CAT.slots)) {
      if (!inView(slot) || st.damage[slot]) continue;
      const has = st.placed[slot];
      const y = p.kind === "ceiling" ? 60 : p.kind === "floor" ? p.y - 40 : p.kind === "toy" ? p.y - 16 : p.y;
      const g = node("g", { class: "slot" + (has ? " full" : ""), transform: `translate(${p.x} ${y})` },
        `<circle r="24"/><text y="8" text-anchor="middle">${has ? "✎" : "+"}</text>`);
      g.addEventListener("click", (e) => { e.stopPropagation(); openSlot(slot); });
      S.ly.slots.append(g);
    }
  }
  function openSlot(slot) {
    const kind = CAT.slots[slot].kind, here = st.placed[slot];
    const box = $("#slotList");
    box.innerHTML = "";
    $("#slotTitle").textContent = CAT.kinds[kind];
    const inUse = (id) => Object.entries(st.placed).filter(([s, i]) => i === id && s !== slot).length;
    const back = !!CAT.slots[slot].back;
    const mine = CAT.items.filter((i) => i.kind === kind && (!i.back || back) && (st.owned[i.id] || 0) > inUse(i.id));
    const choose = async (item) => {
      try { st = await post("/api/cafe/place", { slot, item }); drawItems(); bar(); $("#slotDlg").close(); } catch (e) { oops(e); }
    };
    for (const it of mine) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "shop-item pickable" + (it.id === here ? " on" : "");
      b.innerHTML = `${CafeArt.thumb(it.id)}<div><b>${esc(it.name)}</b><span class="hint">${it.id === here ? "Here now" : `${st.owned[it.id] - inUse(it.id)} free`}</span></div>`;
      b.onclick = () => choose(it.id);
      box.appendChild(b);
    }
    if (!mine.length) box.innerHTML = `<p class="hint">You have nothing for this place yet. Find something in the 🛒 Shop.</p>`;
    else if (!back && kind === "floor" && CAT.items.some((i) => i.back && st.owned[i.id])) box.insertAdjacentHTML("beforeend", `<p class="hint">Big things like the fireplace go in a place against the wall.</p>`);
    $("#slotEmpty").classList.toggle("hidden", !here);
    $("#slotEmpty").onclick = () => choose(null);
    $("#slotShop").onclick = () => { $("#slotDlg").close(); shopTab = { floor: "floor", rug: "floor", toy: "toy", wall: "wall", climb: "wall", sill: "sill", ceiling: "sill" }[kind]; openShop(); };
    $("#slotDlg").showModal();
  }

  function openMenu() {
    const n = st.cats.length, shut = st.bowl_shut, list = $("#menuList");
    list.innerHTML = "";
    $("#menuNote").textContent = (n > CAT.bowl_feeds ? `One bowl feeds everyone: you pay for ${CAT.bowl_feeds} cats, the rest share. ` : "")
      + (shut ? `${shut} ` : "One bowl at a time: kibble, or something nicer that warms them to you, their favourite most of all "
        + "(one special dinner a day). Whoever isn't hungry yet leaves their share for later.")
      + (!shut && st.fancy_shut ? ` ${st.fancy_shut}` : "");
    const total = myEnergy();
    for (const f of CAT.menu) {
      const fans = st.cats.filter((c) => c.food === f.id).map((c) => c.name);
      const fancy = f.love > 0 && !!st.fancy_shut;
      const cost = f.per_cat * Math.min(n, CAT.bowl_feeds), off = !!shut || fancy;
      const b = document.createElement("button");
      b.type = "button"; b.className = "shop-item pickable food-item"; b.disabled = off || cost > total;
      b.innerHTML = `<span class="food-emoji">${f.emoji}</span><div><b>${esc(f.name)}</b><span class="hint">${esc(f.about)}`
        + `${fans.length ? ` <b class="fav">${esc(fans.join(" and "))}'s favourite!</b>` : ""}</span>`
        + `<small>${f.love ? `💖 +${f.love} love` : "Just dinner"}${shut ? (st.bowl?.left > 0 ? " · the bowl isn't empty yet" : " · nobody's peckish yet") : fancy ? " · one special dinner a day" : ""}</small></div><b class="price">${cost} ⚡</b>`;
      b.onclick = () => { $("#menuDlg").close(); feed(f.id); };
      list.appendChild(b);
    }
    $("#menuDlg").showModal();
  }

  async function feed(food) {
    try {
      const out = await post("/api/cafe/feed", { food });
      st = out;
      const ate = new Set(out.ate), end = bowlLevel();
      S.bowlShow = 1;  // a full bowl, going down as each cat finishes
      const away = st.cats.filter((c) => ate.has(c.id) && (S.where[c.id] || "main") !== "main");
      const home = Object.fromEntries(st.cats.map((c) => [c.id, S.where[c.id] || "main"]));
      for (const c of st.cats) if (ate.has(c.id)) S.where[c.id] = "main";  // dinner: whoever's hungry comes down to the bowl
      if (S.area !== "main") switchArea("main"); else { away.forEach(comeIn); drawItems(); }
      refreshEnergy(); bar();
      const f = CAT.menu.find((x) => x.id === food);
      toast(`${f.emoji} ${f.name} in the bowl!`);
      setTimeout(() => loveUps(out.levels), 2500);
      let i = 0, done = 0;
      const eaters = [...S.actors.values()].filter((a) => a.mode === "home" && ate.has(a.cat.id));
      const ateOne = () => { S.bowlShow = ++done >= eaters.length ? null : 1 - (1 - end) * done / eaters.length; if (S.itemsKey !== itemsKey()) drawItems(); };
      if (!eaters.length) { S.bowlShow = null; drawItems(); }
      const sick = queasy() ? pickSick(eaters.slice(0, 6)) : null;  // ate too fast
      // Six places round the bowl; more cats than that take turns (the next ones wait a little further off).
      const PLACES = [[-100, -6, 1], [100, -6, -1], [0, -34, 1], [-70, 30, 1], [70, 30, -1], [-150, 14, 1]];
      // After dinner, cats that came down from another room go back up: to their own room, or another one with space if
      // that's full by now. Cats who were in the café already stay (it held no more than CAT.room_cats of them).
      const goBack = (a) => {
        const was = home[a.cat.id];
        if (was === "main") return null;
        if (st.areas.includes(was) && roomFree(was)) return was;
        const others = otherRooms();
        return others.length ? pickArea(a.cat, others) : null;
      };
      for (const a of eaters) {
        const k = i++, [dx, dy, face] = PLACES[k % PLACES.length], turn = Math.floor(k / PLACES.length);
        a.queue = [async () => {
          await wait((k % PLACES.length) * 350, a);
          if (turn) { await a.walk(BOWL.x + rand(-220, 220), BOWL.y + rand(70, 130)); a.pose("sit"); think(a, "🍽"); await wait(turn * 8500, a); }
          await a.walk(BOWL.x + dx, BOWL.y + dy); a.face(dx ? -Math.sign(dx) : face);
          a.pose("walk", "eating"); await wait(rand(5000, 7500), a);
          ateOne();
          a.pose("sit", "happy"); hearts(a); await wait(2500, a);
          if (a === sick) { S.sickAt = performance.now(); await cough(a); }
          if (S.area === "main" && st.areas.length > 1) {
            const to = goBack(a);
            if (to) await walkOut(a, to, rand(1500, 8000));
          }
        }];
        a.interrupt();
      }
    } catch (e) { oops(e); }
  }

  function bar() {
    $("#cafeTitle").textContent = st.name || "Cat café";
    const n = st.cats.length;
    const hungry = !(st.bowl?.left > 0) && st.cats.some((c) => c.full < CAT.hungry);
    $("#cafeFeed").disabled = !n;
    $("#cafeFeed").textContent = hungry ? "🍽 Feed •" : "🍽 Feed";
    $("#cafeFeed").classList.toggle("needed", hungry);
    const lv = CAT.levels[st.level - 1];
    $("#cafeLvBadge").textContent = st.level;
    const fix = Object.keys(st.damage).length + st.mess.length;
    $("#cafeCozy").textContent = `${lv.name} · ★ ${st.cozy} cosy · ${n} of ${st.capacity} cats${fix ? ` · 🔧 ${fix} to fix` : ""}`;
    $("#cafeLvUp").classList.toggle("hidden", !(st.next && st.next.checklist.every((x) => x.done)));
    cats();
  }

  // Her cats in a row under the café: face, name, hearts, food and fun. Tap one for its card.
  const catFaces = {};
  function cats() {
    const box = $("#cafeCats");
    box.classList.toggle("hidden", !st.cats.length);
    const ids = st.cats.map((c) => c.id).join();
    if (box.dataset.ids !== ids) { box.innerHTML = ""; box.dataset.ids = ids; }
    const pt = CAT.playtime;
    if (st.cats.length >= pt.from_cats) {  // 🧶 one game for the whole café
      let b = box.querySelector(".play-all");
      if (!b) {
        b = document.createElement("button");
        b.type = "button"; b.className = "cat-chip play-all";
        b.innerHTML = `<span class="cc-face">🧶</span><span class="cc-name">Playtime</span><span class="hint">everyone · ${pt.cost} ⚡</span>`;
        b.onclick = playAll;
        box.prepend(b);
      }
      b.classList.toggle("needy", st.cats.some((c) => (c.fun ?? 1) < 0.35));
      b.title = `A game with every cat: they all cheer up and like you a little more. ${pt.cost} ⚡`;
    }
    if (st.cats.length >= 2 && st.cats.some((c) => (c.level || 1) >= 2)) {  // 👋 a cuddle for everyone, free
      let b = box.querySelector(".pet-all");
      if (!b) {
        b = document.createElement("button");
        b.type = "button"; b.className = "cat-chip play-all pet-all";
        b.innerHTML = `<span class="cc-face">👋</span><span class="cc-name">Pet everyone</span><span class="hint">free</span>`;
        b.title = "A stroke for every cat in the café. Free.";
        b.onclick = petAll;
        const play = box.querySelector(".play-all:not(.pet-all)");
        if (play) play.after(b); else box.prepend(b);
      }
    }
    box.querySelector(".snack-all")?.classList.toggle("hidden", st.level < CAT.snack.level);
    if (st.cats.length >= 2 && st.level >= CAT.snack.level) {  // 🍪 a snack for everyone who's ready for one (from level 2)
      let b = box.querySelector(".snack-all");
      if (!b) {
        b = document.createElement("button");
        b.type = "button"; b.className = "cat-chip play-all snack-all";
        b.onclick = () => snackFor(null);
        const prev = box.querySelector(".pet-all") || box.querySelector(".play-all");
        if (prev) prev.after(b); else box.prepend(b);
      }
      const ready = st.cats.filter((c) => !snackWait(c)).length, cost = CAT.snack.cost * Math.min(ready, CAT.bowl_feeds);
      b.innerHTML = `<span class="cc-face">${CAT.snack.emoji}</span><span class="cc-name">Snacks</span><span class="hint">${ready ? `everyone · ${cost} ⚡` : "later"}</span>`;
      b.disabled = !ready;
      b.title = ready ? `A little crunchy snack for every cat who's ready for one (${ready}): +${CAT.snack.love} ♥ each. ${cost} ⚡`
        : "They've all had a snack not long ago. More in a little while!";
    }
    for (const c of st.cats) {
      let b = box.querySelector(`[data-id="${c.id}"]`);
      if (!b) {
        b = document.createElement("button");
        b.type = "button"; b.className = "cat-chip"; b.dataset.id = c.id;
        b.innerHTML = `<span class="cc-face"></span><span class="cc-name"></span><span class="cc-bars"><i><b class="cc-full"></b></i><i><b class="cc-fun fun"></b></i></span><span class="cc-flags"></span>`;
        b.onclick = () => openCard(c.id);
        box.appendChild(b);
      }
      const look = JSON.stringify([c.coat, c.pattern, c.eyes, c.fur, c.build, c.ears, c.wear]);
      if (catFaces[c.id] !== look || !b.querySelector(".cc-face svg")) { b.querySelector(".cc-face").innerHTML = CatArt.standalone(c, "sit", 44); catFaces[c.id] = look; }
      const full = c.full ?? 1, fun = c.fun ?? 1, lv = c.level || 1, room = S.where[c.id] && S.where[c.id] !== S.area ? areaInfo(S.where[c.id]) : null;
      b.querySelector(".cc-name").textContent = `${c.name} ${lv >= 5 ? "💛" : "♥" + lv}`;
      b.querySelector(".cc-full").style.width = `${Math.round(full * 100)}%`;
      b.querySelector(".cc-fun").style.width = `${Math.round(fun * 100)}%`;
      const flags = (full < CAT.hungry ? "🍗" : "") + (fun < 0.35 ? "🧶" : "") + ((c.trimmed || 0) > st.now ? "✂" : "") + (room ? room.emoji : "");
      b.querySelector(".cc-flags").textContent = flags;
      b.classList.toggle("needy", full < CAT.hungry || fun < 0.35);
      b.title = `${c.name}: ${full < CAT.hungry ? "hungry" : full < CAT.peckish ? "peckish" : "fed"}, ${fun < 0.35 ? "bored" : "happy"}${room ? `, in ${room.name.toLowerCase()}` : ""}`;
    }
  }

  // ---------------------------------------------------------------- mischief: what happened, and putting it right
  const SEEN = "cafe-mischief-seen";
  function news(live) {
    const seen = Number(localStorage.getItem(SEEN) || 0), fresh = st.events.filter((e) => e.t > seen);
    if (!fresh.length) return false;
    localStorage.setItem(SEEN, String(Math.max(...fresh.map((e) => e.t))));
    const last = fresh[fresh.length - 1];
    const tip = { box: "", stuck: "Tap them to help them down.", lost: "Tap the ❓ to fish it out.", hairball: "Tap it to clean it up." }[last.kind] ?? "Tap it to put it right.";
    hint(`Uh-oh… ${last.text}${fresh.length > 1 ? ` (and ${fresh.length - 1} more)` : ""}. ${tip}`, 9000);
    if (last.kind === "stuck") { stuckCat(); return true; }
    if (live) {  // she's watching: the culprit goes and does it
      const a = S.actors.get(last.cat), slot = last.slot;
      if (a && slot && inView(slot) && a.mode === "home") {
        const p = CAT.slots[slot];
        a.queue = [async (a) => {
          if (["wall", "climb", "sill", "ceiling"].includes(p.kind)) { a.pose("sit"); say(a, "Mrrp?"); await wait(1500, a); return; }
          await a.walk(p.x + 80 * depthScale(p.y), p.y + 6); a.face(-1);
          a.pose("sit", "scratching"); await wait(2200, a); drawItems();
          a.pose("sit"); say(a, pick(["…", "Wasn't me.", "Mrrp?"])); await wait(2500, a);
        }];
        a.interrupt();
        return true;
      }
    }
    drawItems();
    return true;
  }
  function openFix(slot, mess) {
    const d = slot ? st.damage[slot] : null, item = slot && st.placed[slot] ? CAT.items.find((i) => i.id === st.placed[slot]) : null;
    if (!d && !mess) { drawItems(); return; }  // already put right (on another device, say)
    const total = myEnergy();
    const act = async (path, body) => {
      try { st = await post(path, body); $("#fixDlg").close(); refreshEnergy(); drawItems(); bar(); tabs(); sparkle(slot, mess); return true; }
      catch (e) { oops(e); return false; }
    };
    if (d && d.kind === "crooked") { act("/api/cafe/repair", { slot }).then((ok) => ok && toast("Straight again. Thanks!")); return; }
    if (d && d.kind === "lost") {  // free: just fish it out, and a cat pounces on it straight away
      act("/api/cafe/repair", { slot }).then((ok) => {
        if (!ok) return;
        toast(`Found the ${item.name.toLowerCase()}! ${d.name} pounces on it.`);
        const a = S.actors.get(d.cat), p = CAT.slots[slot];
        if (a && a.mode === "home") { a.queue = [async (a) => { await a.walk(p.x + 50, p.y + 10); a.face(-1); a.pose("sit", "crouch"); await wait(700, a); a.pose("sit", "happy"); hearts(a); await wait(2000, a); }]; a.interrupt(); }
      });
      return;
    }
    const btn = $("#fixBtn"), other = $("#fixOther");
    other.classList.add("hidden");
    if (mess) {
      $("#fixTitle").textContent = "🤢 A hairball";
      $("#fixText").textContent = `${mess.name} coughed it up. It happens every few days, to long-haired cats most of all.`;
      btn.textContent = `🧹 Clean it up · ${CAT.mischief.hairball} ⚡`; btn.disabled = CAT.mischief.hairball > total;
      btn.onclick = () => act("/api/cafe/clean", { id: mess.id });
    } else if (d.kind === "shreds") {
      $("#fixTitle").textContent = "📦 A shredded box";
      $("#fixText").textContent = `${d.name} had a wonderful time with it. A box can't be mended, but a new one cheers everybody up.`;
      btn.textContent = `📦 A new box · ${d.cost} ⚡`; btn.disabled = d.cost > total;
      btn.onclick = async () => {
        if (!(await act("/api/cafe/replace", { slot }))) return;
        toast("📦 A new box! Everyone's cheered up, and nobody will be bored for a while.");
        for (const a of S.actors.values()) if (a.mode === "home" && Math.random() < 0.6) {  // everyone comes to inspect it
          const p = CAT.slots[slot];
          a.queue = [async (a) => { await a.walk(p.x + rand(-120, 120), p.y + rand(20, 70)); a.face(a.x < p.x ? 1 : -1); a.pose("sit", "happy"); await wait(rand(3000, 6000), a); }];
          a.interrupt();
        }
      };
      other.classList.remove("hidden"); other.textContent = "Clear it away";
      other.onclick = () => act("/api/cafe/place", { slot, item: null });
    } else {
      const knock = d.kind === "knock", plant = /plant|catmint/.test(item.id);
      $("#fixTitle").textContent = knock ? `${plant ? "🪴" : "🙀"} The ${item.name.toLowerCase()} fell over` : `🙀 The ${item.name.toLowerCase()} is scratched`;
      $("#fixText").textContent = knock ? `${d.name} knocked it over, and looks very innocent about it.`
        : `${d.name} sharpened their claws on it. Until it's mended it counts for less ★ cosy. A scratching post, playtime and ✂ trimmed nails help.`;
      btn.textContent = knock ? `${plant ? "🧹 Sweep up and stand it back" : "💪 Stand it back up"} · ${d.cost} ⚡` : `🔧 Mend it · ${d.cost} ⚡`; btn.disabled = d.cost > total;
      btn.onclick = () => act("/api/cafe/repair", { slot });
    }
    $("#fixDlg").showModal();
  }
  function sparkle(slot, mess) {
    const p = slot ? CAT.slots[slot] : mess;
    if (!p) return;
    for (let i = 0; i < 8; i++) fx(`<text font-size="22" text-anchor="middle">✨</text>`, p.x + rand(-40, 40), p.y - rand(20, 120), [{ o: 0 }, { y: -40, o: 1 }, { y: -90, o: 0 }], 1200 + rand(0, 400));
  }

  let hintTimer = null;
  function hint(text, ms = 0) {
    const h = $("#cafeHint");
    h.textContent = text; h.classList.remove("hidden");
    clearTimeout(hintTimer);
    if (ms) hintTimer = setTimeout(() => h.classList.add("hidden"), ms);
  }

  // ---------------------------------------------------------------- open and close
  async function open() {
    stopWatching();
    state.story = null;
    applyTheme("romance");
    show("cafe");
    history.replaceState(null, "", "#cafe");
    S.open = true;
    try {
      if (!CAT) CAT = await (await fetch("/cafe-catalog.json")).json();
      st = await api("/api/cafe");
    } catch (e) { oops(e); hint("The café didn't load. Go back and try again in a moment.", 8000); st = null; return; }
    if (!S.svg) build();
    drawRoom(); drawItems(); syncCats(); bar();
    requestAnimationFrame(() => showSpot(400, false));
    $("#cafeHint").classList.add("hidden");
    setPaused(document.hidden);
    clearInterval(S.ticker);
    let n = 0;
    S.ticker = setInterval(() => {
      if (S.paused) return;
      sortScene();
      if (++n % 240 === 0) refresh();  // every minute: the sky, the clock, hunger, mischief
      if (n % 120 === 60 && Math.random() < 0.5) roam();  // now and then a cat goes to another room, or comes in
    }, 250);
    catNews();
    setTimeout(() => S.open && hairballSoon(), 7000);  // once she's had a look round
    if (!st.name) askName(true);
    else if (!st.gift) hint("Someone left a present in the middle of the room… tap the gift 🎁");
    else if (st.starters.length) hint("Three cats are waiting by the door. Tap one to meet them.");
    else {
      const hungry = st.bowl?.left > 0 ? [] : st.cats.filter((c) => c.full < CAT.hungry), bored = st.cats.filter((c) => c.fun < 0.35);
      const names = (l) => l.map((c) => c.name).join(" and ") + (l.length > 1 ? " are" : " is");
      if (news(false)) { /* mischief first */ } else if (st.next && st.next.checklist.every((x) => x.done)) hint(`Your café is ready to grow into ${st.next.name}! Tap ⬆ below.`, 8000);
      else if (hungry.length) hint(`${names(hungry)} hungry. Feed them? 🍽`, 8000);
      else if (st.catnip) hint("🌿 Fresh catnip is growing in the greenhouse on the terrace. Pick it for your cats!", 8000);
      else if (st.wish) hint("🌠 A shooting star is passing the moon balcony in the attic. Make a wish!", 8000);
      else if (bored.length) hint(`${names(bored)} bored. ${st.cats.length >= CAT.playtime.from_cats ? "Tap 🧶 Playtime in the row below the café!" : "Tap them in the row below the café, and play! 🧶"}`, 8000);
      else if (st.visitors.length) hint(st.visitors.length > 1 ? `${st.visitors.length} cats are visiting today. Tap one to meet them.`
        : "A cat is visiting today. Tap it to meet them.", 7000);
      for (const a of S.actors.values()) {  // ♥2 and up: they come to say hello
        if (a.mode === "home" && (a.cat.level || 1) >= 2) { a.queue = [ACTS.front]; a.interrupt(); }
      }
    }
  }
  async function refresh() {
    try { st = await api("/api/cafe"); } catch { return; }
    syncCats(true);
    sky(); bar();
    if (!news(true) && itemsKey() !== S.itemsKey) drawItems();  // news draws it (after the culprit's done, if she's watching)
    hairballSoon();
  }
  function close() {
    if (!S.open) return;
    S.open = false;
    setPaused(true);
    clearInterval(S.ticker);
    if (S.arranging) arrange(false);
    endTry(false);
  }

  function init() {
    const ready = (f) => () => st && S.svg && f();  // nothing to do until the café has loaded
    $("#cafeShop").onclick = ready(openShop);
    $("#cafeFeed").onclick = ready(openMenu);
    $("#cafeAlbum").onclick = ready(openAlbum);
    $("#cafeArrange").onclick = ready(() => arrange(!S.arranging));
    $("#cafeLevel").onclick = ready(openLevel);
    for (const [input, button] of [["#adoptName", "#adoptBtn"], ["#catCardName", "#catCardSave"], ["#cafeNameInput", "#cafeNameSave"]]) {
      $(input).addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $(button).click(); } });  // Enter saves
    }
    $("#fixCancel").onclick = () => $("#fixDlg").close();
    const box = $("#cafeScroll");  // a mouse wheel scrolls a wide café sideways
    box.addEventListener("wheel", (e) => {
      if (box.scrollWidth <= box.clientWidth + 2 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      box.scrollLeft += e.deltaY; e.preventDefault();
    }, { passive: false });
    box.addEventListener("scroll", () => $("#cafeSwipe").classList.add("hidden"), { passive: true });
    $("#cafeTitle").onclick = () => st && st.name && askName(false);
    document.addEventListener("visibilitychange", () => { if (S.open) setPaused(document.hidden); });
  }

  return { open, close, init };
})();
