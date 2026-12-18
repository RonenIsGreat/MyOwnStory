// The cat café 🐾: her cats living their lives in a cosy room she furnishes with spare energy.
// The room is one SVG (cafe-art.js draws it, cats.js draws the cats). Each cat is an Actor that keeps choosing what to
// do next from its personality and what's in the room: nap on a cushion, climb the cat tree, hide in the box, watch
// the window, pounce on a toy, come to say hello. Everything stops while the café isn't on screen.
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
  const S = { svg: null, ly: {}, actors: new Map(), spots: [], paused: true, open: false, arranging: false, ticker: null, uid: 0 };

  // ---------------------------------------------------------------- pausing (battery)
  function setPaused(p) {
    S.paused = p;
    if (!S.svg) return;
    S.svg.classList.toggle("paused", p);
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
        const t = setTimeout(tick, Math.min(200, left));
        if (actor) { actor.timer = t; actor.wake = () => { clearTimeout(t); rej(STOP); }; }
      };
      tick();
    });
  }

  // ---------------------------------------------------------------- a cat in the room
  class Actor {
    constructor(cat, mode = "home") {
      this.cat = cat; this.mode = mode;  // home: lives here; waiting: at the door on her first visit; visitor; leaving
      this.k = (cat.build === "kitten" ? 0.8 : 1) * 1.5;  // cats are drawn about 70 high; the room is 1000
      this.facing = 1; this.spot = null; this.queue = []; this.lastTap = 0; this.alive = true;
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
      const text = (this.cat.lure ? "🌿 " : this.cat.walk ? "🚶‍♀️ " : this.cat.hat ? "🎄 " : "") + "visiting " + stars;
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
      this.art.classList.remove("walking", "running", "grooming", "yawning", "eating", "crouch", "happy", "highfive");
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
      if (sp.elevated || sp.inside) await this.move(sp.base.x, sp.base.y, { jump: true });
    }
    async gotoSpot(sp) {
      await this.leaveSpot();
      sp.owner = this; this.spot = sp;
      await this.move(sp.base.x, sp.base.y);
      await this.move(sp.x, sp.y, { jump: sp.elevated || sp.inside, s: sp.s, depth: sp.depth });
    }
    async walk(x, y, o) { await this.leaveSpot(); await this.move(clampX(x), clampY(y), o); }
    async live() {
      while (this.alive) {
        try {
          if (S.paused) { await wait(400); continue; }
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
    lazy: { nap: 6, loaf: 3, sit: 2, groom: 2, wander: 1, perch: 1, play: 0.5, window: 1, hide: 1, front: 1 },
    playful: { play: 6, wander: 3, perch: 3, sit: 1, nap: 1, groom: 1, zoom: 1.5, window: 1, hide: 1, front: 1 },
    shy: { hide: 6, nap: 2, loaf: 2, groom: 2, wander: 1, perch: 1, window: 1, sit: 1 },
    curious: { window: 5, perch: 5, wander: 3, follow: 2, sit: 1, nap: 1, play: 1, groom: 1 },
    cuddly: { front: 5, loaf: 2, nap: 2, groom: 2, wander: 1, sit: 2, follow: 1.5, play: 1 },
    greedy: { bowl: 4, nap: 2, loaf: 2, wander: 2, sit: 1, groom: 1, play: 1 },
  };
  const freeSpot = (kind, a) => S.spots.filter((s) => s.kind === kind && (!s.owner || s.owner === a));
  function choices(a) {
    const acts = { ...(LIKES[a.cat.personality] || LIKES.lazy) };
    const night = CafeArt.timeOfDay() === "night";
    if (a.full() < 0.35) acts.bowl = (acts.bowl || 0) + 8;
    if (!freeSpot("perch", a).length) delete acts.perch;
    if (!freeSpot("window", a).length) delete acts.window;
    if (!freeSpot("hide", a).length) delete acts.hide;
    if (!S.spots.some((s) => s.kind === "play")) delete acts.play;
    if (S.actors.size < 2) delete acts.follow;
    if (!night) delete acts.zoom; else if (acts.nap) acts.nap *= 1.5;
    if (a.mode === "home" && (a.cat.fun ?? 1) < 0.35) { acts.loaf = (acts.loaf || 0) + 5; if (acts.play) acts.play /= 3; }
    if (a.mode === "home" && (a.cat.level || 1) >= 4 && freeSpot("sun", a).length) acts.sun = 4;
    return acts;
  }
  const ACTS = {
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
    },
    async perch(a) { await spotStay(a, "perch", 9000, 22000); },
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
      if (bowlFull()) { a.pose("walk", "eating"); await wait(rand(4000, 7000), a); a.pose("sit", "happy"); await wait(2000, a); return; }
      if (a.full() < 0.35) think(a, "🐟");
      await wait(rand(6000, 12000), a);
    },
  };
  async function spotStay(a, kind, lo, hi) {
    const sp = pick(freeSpot(kind, a));
    if (!sp) return ACTS.sit(a);
    if (a.spot !== sp) await a.gotoSpot(sp);
    a.pose(pick(sp.pose)); a.face(pick([1, -1]));
    await wait(rand(lo, hi), a);
    if (a.art.dataset.pose === "sleep") { a.pose("loaf", "yawning"); await wait(1500, a); }
  }
  const bowlFull = () => (st?.cats || []).some((c) => c.full > 0.8);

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
    if (a.mode !== "home" || a.jumping) return;
    const now = Date.now();
    if (now - a.lastTap < 2500) { a.lastTap = 0; return openCard(a); }
    a.lastTap = now;
    a.queue = [async () => {
      if (a.spot && a.spot.elevated) {} else if (a.spot) await a.leaveSpot();
      if ((a.cat.level || 1) >= 3 && !a.spot && Math.random() < 0.5) return trick(a);
      a.pose(a.art.dataset.pose === "sleep" ? "loaf" : a.spot ? a.art.dataset.pose : "sit", "happy");
      hearts(a);
      if (Math.random() < 0.6) setTimeout(() => say(a, pick(["Prrr…", "Mrrp!", "Meow!", "Purr purr", "♥"])), 400);
      await wait(rand(3000, 5000), a);
    }];
    a.interrupt();
    hint(`${a.cat.name} loves that. Tap again for ${a.cat.name}'s card.`, 2500);
    try { const out = await post("/api/cafe/pet", { id: a.cat.id }); st = out; updateCats(); loveUps(out.levels); } catch {}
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
  function updateCats() {  // after anything she does: fresh needs and love, and any new visitor walks in
    syncCats(true);
    bar();
  }

  // ---------------------------------------------------------------- the room and what's in it
  function build() {
    const svg = S.svg = $("#cafeRoom");
    svg.innerHTML = `<defs>${CafeArt.DEFS}${CatArt.DEFS.replace(/^<defs>|<\/defs>$/g, "")}
      <linearGradient id="sky-grad" x1="0" y1="0" x2="0" y2="1"><stop class="sky-top" offset="0"/><stop class="sky-bottom" offset="1"/></linearGradient></defs>
      <g id="lyRoom"></g><g id="lyWallItems"></g><g id="lyRug"></g><g id="lyScene"></g><g id="lyLight" pointer-events="none"></g><g id="lyFx" pointer-events="none"></g><g id="lySlots"></g>`;
    S.ly = { room: svg.querySelector("#lyRoom"), wall: svg.querySelector("#lyWallItems"), rug: svg.querySelector("#lyRug"),
      scene: svg.querySelector("#lyScene"), light: svg.querySelector("#lyLight"), fx: svg.querySelector("#lyFx"), slots: svg.querySelector("#lySlots") };
  }

  function drawRoom() {
    const W = st.width || 800;
    FLOOR.x1 = W - 70;
    S.svg.setAttribute("viewBox", `0 0 ${W} 1000`);
    S.svg.style.width = `${(W / 800) * 100}%`;  // wider than the stage: she swipes to see the rest
    $("#cafeSwipe").classList.toggle("hidden", W <= 800);
    S.ly.room.innerHTML = CafeArt.room(st);
    S.ly.room.querySelector(".sign-text").textContent = st.name || "My café";
    sky();
  }

  function sky() {
    if (!S.svg) return;
    const tod = CafeArt.timeOfDay(), [top, bottom] = CafeArt.SKY[tod];
    S.svg.querySelector(".sky-top").setAttribute("stop-color", top);
    S.svg.querySelector(".sky-bottom").setAttribute("stop-color", bottom);
    S.svg.querySelectorAll(".sky").forEach((r) => r.setAttribute("fill", "url(#sky-grad)"));  // every window
    S.svg.dataset.time = tod;
    const sun = S.svg.querySelector(".sun"), moon = S.svg.querySelector(".moon");
    if (sun) {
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
    let s = `<rect width="${st.width || 800}" height="1000" fill="${tint[0]}" opacity="${tint[1]}"/>`;
    if (tod === "night" || tod === "dusk") {
      for (const [slot, id] of Object.entries(st.placed)) {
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
    const owners = new Map(S.spots.filter((s) => s.owner).map((s) => [s.key, s.owner]));
    S.ly.wall.innerHTML = ""; S.ly.rug.innerHTML = "";
    S.ly.scene.querySelectorAll(".thing").forEach((n) => n.remove());
    S.spots = [];
    const addScene = (html, x, y, s, depth, cls = "") => {
      const g = node("g", { class: "thing " + cls, transform: `translate(${x} ${y}) scale(${s.toFixed(3)})` }, html);
      g.dataset.d = depth;
      S.ly.scene.append(g);
      return g;
    };
    for (const [slot, id] of Object.entries(st.placed)) {
      const art = CafeArt.ITEMS[id], p = CAT.slots[slot];
      if (!art) continue;
      const kind = p.kind;
      if (kind === "rug") { S.ly.rug.insertAdjacentHTML("beforeend", `<g transform="translate(${p.x} ${p.y}) scale(${(depthScale(p.y) * 1.2).toFixed(3)})">${art.draw()}</g>`); continue; }
      if (["wall", "sill", "ceiling"].includes(kind)) {
        const k = kind === "ceiling" ? 1.15 : WALL_K;
        S.ly.wall.insertAdjacentHTML("beforeend", `<g class="wall-thing" transform="translate(${p.x} ${p.y}) scale(${k})">${art.draw()}</g>`);
        art.spots.forEach((sp, i) => S.spots.push({ key: `${slot}:${i}`, kind: sp.kind, pose: sp.pose, x: p.x + sp.x * k, y: p.y + sp.y * k, s: 0.72, depth: WALL + 1,
          elevated: true, base: { x: clampX(p.x + sp.x * k), y: 660 } }));
        continue;
      }
      const s = depthScale(p.y) * ITEM_K;
      const g = addScene(art.draw(), p.x, p.y, s, p.y - 1, id);
      if (art.front) addScene(art.front(), p.x, p.y, s, p.y + 1);
      art.spots.forEach((sp, i) => {
        const spot = { key: `${slot}:${i}`, kind: sp.kind, pose: sp.pose || ["sit"], x: p.x + sp.x * s, y: p.y + sp.y * s, s: depthScale(p.y) * (sp.inside ? 0.92 : 1),
          depth: p.y + (sp.inside ? 0 : 0.5), elevated: sp.y < -40, inside: !!sp.inside, el: g,
          base: { x: clampX(p.x + sp.x * s + (sp.y < -40 ? 0 : 0)), y: clampY(p.y + 28 * s) } };
        if (spot.kind === "play") spot.y = p.y;
        S.spots.push(spot);
      });
    }
    S.spots.push({ key: "sun", kind: "sun", pose: ["sleep", "loaf"], x: 455, y: 421, s: 0.66, depth: WALL + 1, elevated: true,
      base: { x: 455, y: 660 } });
    addScene(CafeArt.bowl(bowlFull(), !!st.owned.goldbowl), BOWL.x, BOWL.y, depthScale(BOWL.y) * 1.3, BOWL.y, "bowl");
    if (!st.gift) {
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
    S.actors.delete(a.cat.id);
  }

  // Cats as the server has them: new ones appear, adopted ones change from waiting to living here.
  function syncCats(walkIn = false) {
    const home = new Set(st.cats.map((c) => c.id)), waiting = new Set(st.gift ? st.starters.map((c) => c.id) : []);
    const visiting = new Set(st.visitors.map((c) => c.id));
    for (const a of [...S.actors.values()]) {
      if (home.has(a.cat.id)) {
        const c = st.cats.find((x) => x.id === a.cat.id), restyle = JSON.stringify(c.wear || {}) !== JSON.stringify(a.cat.wear || {});
        a.cat = c; a.mode = "home"; a.tagOff();
        if (restyle) redraw(a);  // dressed on another device
        continue;
      }
      if (waiting.has(a.cat.id) || visiting.has(a.cat.id) || a.mode === "leaving") continue;
      if (a.mode === "waiting" || a.mode === "visitor") leave(a); else removeActor(a);
    }
    st.cats.forEach((c, i) => {
      if (!S.actors.has(c.id)) addActor(c, "home", 180 + ((i * 170) % 480), 760 + (i % 2) * 110).pose("sit");
    });
    if (st.gift) st.starters.forEach((c, i) => { if (!S.actors.has(c.id)) arrive(c, i, walkIn); });
    for (const c of st.visitors) {
      if (S.actors.has(c.id)) continue;
      if (walkIn) {  // a new visitor while she watches: in through the door
        const a = addActor(c, "visitor", DOOR.x, DOOR.y, async (a) => { await a.walk(rand(250, 600), rand(700, 900)); a.pose("sit"); say(a, "Mew?"); await wait(2500, a); });
        a.g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600 });
      } else addActor(c, "visitor", rand(200, 650), rand(690, 930)).pose(pick(["sit", "loaf"]));
    }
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
      await f.finished; removeActor(a);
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
      + `${c.walk ? "Came because you walked 10,000 steps today! " : ""}${c.lure ? "Followed the scent of your catnip bouquet! " : ""}${c.hat ? "A seasonal visitor! " : ""}Visiting until midnight.<br>` : "")
      + `<b>${esc(cap(c.personality))}</b>: ${esc(CAT.personalities[c.personality])}<br>`
      + `Loves ${esc(c.food)} and ${esc(c.toy)}. ${esc(describe(c))}`;
    $("#adoptName").value = "";
    $("#adoptName").disabled = full;
    $("#adoptBtn").disabled = full;
    $("#adoptBtn").textContent = full ? `The café is full (${st.capacity} cats)` : `🐾 Adopt for ${price} ⚡`;
    $("#adoptBtn").onclick = async () => {
      const name = $("#adoptName").value.trim();
      if (!name) { $("#adoptName").focus(); toast("Give them a name first."); return; }
      try {
        const out = await post("/api/cafe/adopt", { id: c.id, name });
        st = out;
        if (out.visitor && S.actors.has(out.visitor)) {  // the visitor stays, now as one of hers
          S.actors.delete(out.visitor); a.cat = st.cats.find((x) => x.id === out.cat); a.mode = "home"; a.tagOff(); S.actors.set(out.cat, a);
        }
        dlg.close(); refreshEnergy();
        syncCats(); drawItems(); bar();
        const me = S.actors.get(out.cat);
        if (me) { me.queue = [async () => { me.pose("sit", "happy"); hearts(me); say(me, "Mrrp!"); await wait(3000, me); }]; me.interrupt(); }
        hint(st.cats.length === 1 ? `Welcome home, ${name}! Fill the bowl now and then, and find ${name} a cushion in the 🛒 Shop.`
          : `Welcome home, ${name}! 🐾`, 9000);
      } catch (e) { if (e.status !== 402) oops(e); }
    };
    $("#adoptDice").onclick = () => { $("#adoptName").value = pick(CAT.names); };
    dlg.showModal();
  }
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  function describe(c) {
    const coat = { point: "colour-point", tortie: "tortoiseshell", bicolour: "bicolour" }[c.pattern] || c.pattern;
    const bits = [c.build === "kitten" ? "A kitten" : c.build === "chubby" ? "A round" : "A", c.fur === "long" ? "long-haired" : "",
      c.pattern === "solid" ? c.coat : c.pattern === "calico" || c.pattern === "tortie" ? coat : `${c.coat} ${coat}`, "cat",
      c.eyes === "odd" ? "with one blue and one gold eye" : `with ${c.eyes} eyes`, c.ears === "folded" ? "and folded ears" : "", c.tail === "bob" ? "and a bobtail" : ""];
    return bits.filter(Boolean).join(" ").replace(" A ", " a ") + ".";
  }

  function openCard(a) {
    const c = a.cat, d = new Date((c.adopted || 0) * 1000);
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
      + `<p class="hint love-next">${next}${has.length ? `<br>Already: ${has.map(esc).join(" ")}` : ""}</p>`
      + `<div class="need"><span>🍗 Food</span><i><b style="width:${full}%"></b></i><span>${full < 35 ? "Hungry!" : full < 70 ? "Peckish" : "Full"}</span></div>`
      + `<div class="need"><span>🧶 Fun</span><i><b class="fun" style="width:${fun}%"></b></i><span>${fun < 35 ? "Bored!" : fun < 70 ? "Restless" : "Happy"}</span></div>`
      + `<p class="hint">With you since ${esc(d.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }))} · petted ${num(c.pets || 0)} times.`
      + ` Petting is free, and the first 3 pets a day warm ${esc(c.name)} to you.</p>`;
    drawWear(a);
    $("#catCardPlay").textContent = `🧶 Play with ${c.name} · ${CAT.play_cost} ⚡`;
    $("#catCardPlay").onclick = () => playWith(a);
    $("#catCardSave").onclick = async () => {
      const name = $("#catCardName").value.trim();
      if (name && name !== c.name) { try { st = await post("/api/cafe/rename", { id: c.id, name }); syncCats(); } catch (e) { oops(e); } }
      $("#catCardDlg").close();
    };
    $("#catCardDlg").showModal();
  }

  // Outfits: bought for one cat, worn or taken off from its card.
  function drawWear(a) {
    const c = a.cat, box = $("#catCardWear"), mine = c.outfits || [], wear = c.wear || {};
    box.innerHTML = `<div class="step">🎀 Outfits</div>`;
    const row = document.createElement("div");
    row.className = "chips";
    for (const o of CAT.outfits) {
      const b = document.createElement("button");
      const has = mine.includes(o.id), on = wear[o.on] === o.id, lock = o.level > st.level;
      b.type = "button"; b.className = "chip" + (on ? " on" : "") + (lock ? " locked" : "");
      b.textContent = has ? `${on ? "✓ " : ""}${o.name}` : lock ? `🔒 ${o.name} · level ${o.level}` : `${o.name} · ${price(o.price, o.stars)}`;
      b.disabled = lock;
      b.onclick = async () => {
        try {
          st = await post("/api/cafe/dress", { id: c.id, outfit: o.id });
          if (!has) refreshEnergy();
          const fresh = st.cats.find((x) => x.id === c.id);
          a.cat = fresh; redraw(a); drawWear(a);
          $("#catCardCat").innerHTML = CatArt.standalone(fresh, "sit", 150);
          if (!has) toast(`🎀 ${fresh.name} looks wonderful!`);
        } catch (e) { if (e.status !== 402) oops(e); }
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
    a.pose(pose || "sit");
  }

  async function playWith(a) {
    let out;
    try { out = await post("/api/cafe/play", { id: a.cat.id }); } catch (e) { if (e.status !== 402) oops(e); return; }
    st = out; $("#catCardDlg").close(); refreshEnergy(); updateCats();
    if (out.favourite) toast(`${a.cat.name} loves that game! 💖`);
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
    ["special", "🌟 Special"]];
  const price = (n, stars) => [n ? `${n} ⚡` : "", stars ? `${stars} 🌟` : ""].filter(Boolean).join(" + ");
  const stars = () => (energy.v && energy.v.on ? energy.v.stars || 0 : Infinity);
  let shopTab = "floor";
  function openShop() {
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
    const kinds = { floor: ["floor", "rug"], toy: ["toy"], wall: ["wall"], sill: ["sill", "ceiling"], style: ["wallpaper", "floorstyle"], special: [] }[shopTab];
    const list = $("#shopList");
    list.innerHTML = "";
    const total = energy.v && energy.v.on ? energy.v.total : Infinity;
    if (shopTab === "special") list.appendChild(bouquetCard(total));
    const shown = CAT.items.filter((i) => (shopTab === "special" ? i.stars : kinds.includes(i.kind)) && i.price >= 0)
      .sort((a, b) => (st.locks[a.id] ? 1 : 0) - (st.locks[b.id] ? 1 : 0) || (a.level || 1) - (b.level || 1));
    for (const it of shown) {
      const owned = st.owned[it.id] || 0, style = ["wallpaper", "floorstyle"].includes(it.kind);
      const using = style && (st.wallpaper === it.id || st.floor === it.id);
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
      card.appendChild(btn);
      list.appendChild(card);
    }
  }
  async function buy(it) {
    try {
      const out = await post("/api/cafe/buy", { item: it.id });
      st = out; drawRoom(); drawItems(); bar(); await refreshEnergy(); drawShop();
      toast(out.slot === null && !["wallpaper", "floorstyle", "bowl"].includes(it.kind) ? `${it.name}: no room for it, so it's in storage. Use ✎ Arrange.` : `🛒 ${it.name} is in your café!`);
      if (out.slot) showSpot(CAT.slots[out.slot].x);
    } catch (e) { if (e.status !== 402) oops(e); }
  }
  function bouquetCard(total) {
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
          st = await post("/api/cafe/bouquet"); $("#shopDlg").close(); refreshEnergy(); bar();
          showSpot(0); syncCats(true); hint("🌿 Something rare caught the scent… someone's at the door!", 7000);
        } catch (e) { if (e.status !== 402) oops(e); }
      };
    }
    card.appendChild(btn);
    void total;
    return card;
  }
  // Scroll a wide café so x is in view.
  function showSpot(x, smooth = true) {
    const box = $("#cafeScroll"), W = st.width || 800;
    if (W <= 800) return;
    const px = (x / W) * box.scrollWidth - box.clientWidth / 2;
    box.scrollTo({ left: Math.max(0, px), behavior: smooth ? "smooth" : "auto" });
  }

  // ---------------------------------------------------------------- the café's level
  async function openLevel() {
    await refreshEnergy();  // fresh totals for the button
    const lv = CAT.levels[st.level - 1], nx = st.next;
    $("#levelTitle").textContent = `Level ${lv.n} · ${lv.name}`;
    $("#levelNow").textContent = `Room for ${st.capacity} cats · ★${st.cozy} cosy · 🌟 ${energy.v && energy.v.on ? energy.v.stars || 0 : "—"} ${energy.v && energy.v.stars === 1 ? "star" : "stars"} `
      + "(one for every 10,000-step day)";
    const btn = $("#levelBtn");
    if (!nx) {
      $("#levelNext").innerHTML = `<p class="level-done">🏆 The most famous cat café in town. Nothing left to build, everything left to enjoy.</p>`;
      btn.classList.add("hidden");
    } else {
      const ready = nx.checklist.every((x) => x.done);
      $("#levelNext").innerHTML = `<h4>Next: level ${nx.n} · ${esc(nx.name)}</h4>`
        + `<ul class="checklist">${nx.checklist.map((x) => `<li class="${x.done ? "done" : ""}">${x.done ? "✓" : "○"} ${esc(x.text)}</li>`).join("")}</ul>`
        + `<p class="level-opens">✨ ${esc(nx.opens)}</p>`;
      btn.classList.remove("hidden");
      btn.textContent = ready ? `⬆ Level up · ${price(nx.price, nx.stars)}` : `${price(nx.price, nx.stars)} once it's all ticked`;
      const total = energy.v && energy.v.on ? energy.v.total : Infinity;
      const short = [nx.price > total && `${num(nx.price - total)} more ⚡`, (nx.stars || 0) > stars() && `${(nx.stars || 0) - stars()} more 🌟 (a 10,000-step day each)`].filter(Boolean);
      if (ready && short.length) $("#levelNext").insertAdjacentHTML("beforeend", `<p class="hint">Almost! You need ${short.join(" and ")}.</p>`);
      btn.disabled = !ready || short.length > 0;
      btn.onclick = levelUp;
    }
    $("#levelDlg").showModal();
  }
  async function levelUp() {
    const before = st.room;
    let out;
    try { out = await post("/api/cafe/level"); } catch (e) { if (e.status !== 402) oops(e); return; }
    st = out; $("#levelDlg").close(); refreshEnergy();
    const lv = CAT.levels[st.level - 1];
    drawRoom(); drawItems(); bar();
    if (st.room > before) {  // the new part of the room appears
      const part = S.ly.room.querySelector(st.room === 3 ? ".garden" : ".nook");
      if (part) part.animate([{ opacity: 0, transform: "translateY(-30px)" }, { opacity: 1, transform: "none" }], { duration: 1200, easing: "ease-out" });
      setTimeout(() => showSpot(st.room === 3 ? 1400 : 1000), 300);
    }
    const W = st.width || 800;
    for (let i = 0; i < 26; i++) {
      fx(`<text font-size="${rand(22, 36).toFixed(0)}" text-anchor="middle">${pick(["✨", "⭐", "🎉", "💖", "🌟"])}</text>`, rand(60, W - 60), rand(150, 500),
        [{ o: 0 }, { y: -rand(60, 160), o: 1 }, { y: -rand(200, 320), o: 0 }], 1600 + rand(0, 900));
    }
    for (const a of S.actors.values()) if (a.mode === "home") { a.queue = [async (a) => { await ACTS.front(a); hearts(a); }]; a.interrupt(); }
    toast(`⬆ Level ${lv.n}: ${lv.name}!`);
    hint(`🎉 ${lv.opens}`, 12000);
  }
  async function use(it) {
    try { st = await post("/api/cafe/place", { item: it.id }); drawRoom(); drawItems(); bar(); drawShop(); } catch (e) { oops(e); }
  }

  // ---------------------------------------------------------------- the album
  const GROUPS = { solid: "Solid", tabby: "Tabby", spotted: "Spotted", tuxedo: "Tuxedo", bicolour: "Bicolour", calico: "Calico",
    tortie: "Tortoiseshell", point: "Colour-point", smoke: "Smoke", special: "Special" };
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
        const label = SPECIAL[p.key] || cap(p.key.split(":")[1].replace("warm", "classic").replace("dilute", "soft"));
        html += `<div class="album-cell ${state}" title="${state === "unseen" ? "Not met yet" : state === "seen" ? "Seen, not adopted yet" : "Adopted!"}">`
          + CatArt.standalone(p.cat, "sit", 56) + `<span>${state === "unseen" ? "?" : esc(label)}</span>${state === "had" ? "<small>♥</small>" : ""}</div>`;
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
      if ((p.room || 1) > st.room) continue;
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
    $("#slotShop").onclick = () => { $("#slotDlg").close(); shopTab = { floor: "floor", rug: "floor", toy: "toy", wall: "wall", sill: "sill", ceiling: "sill" }[kind]; openShop(); };
    $("#slotDlg").showModal();
  }

  function openMenu() {
    const n = st.cats.length, hungry = st.cats.some((c) => c.full < 0.85), list = $("#menuList");
    list.innerHTML = "";
    $("#menuNote").textContent = hungry ? "Every cat eats from the bowl. Nicer food warms them to you, their favourite most of all."
      : "Nobody's hungry, but a treat is always welcome. Nicer food warms them to you, their favourite most of all.";
    const total = energy.v && energy.v.on ? energy.v.total : Infinity;
    for (const f of CAT.menu) {
      const fans = st.cats.filter((c) => c.food === f.id).map((c) => c.name);
      const cost = f.per_cat * n, off = f.love === 0 && !hungry;
      const b = document.createElement("button");
      b.type = "button"; b.className = "shop-item pickable food-item"; b.disabled = off || cost > total;
      b.innerHTML = `<span class="food-emoji">${f.emoji}</span><div><b>${esc(f.name)}</b><span class="hint">${esc(f.about)}`
        + `${fans.length ? ` <b class="fav">${esc(fans.join(" and "))}'s favourite!</b>` : ""}</span>`
        + `<small>${f.love ? `💖 +${f.love} love` : "Only when someone's hungry"}${off ? " · nobody's hungry" : ""}</small></div><b class="price">${cost} ⚡</b>`;
      b.onclick = () => { $("#menuDlg").close(); feed(f.id); };
      list.appendChild(b);
    }
    $("#menuDlg").showModal();
  }

  async function feed(food) {
    try {
      const out = await post("/api/cafe/feed", { food });
      st = out;
      refreshEnergy(); drawItems(); updateCats();
      const f = CAT.menu.find((x) => x.id === food);
      toast(`${f.emoji} ${f.name} in the bowl!`);
      setTimeout(() => loveUps(out.levels), 2500);
      let i = 0;
      for (const a of S.actors.values()) {
        if (a.mode !== "home") continue;
        const slot = i++ % 3, k = i;
        a.queue = [async () => {
          await wait(k * 350, a);
          const side = slot === 0 ? -1 : slot === 1 ? 1 : 0;
          if (side) { await a.walk(BOWL.x + side * 100, BOWL.y - 6); a.face(-side); } else { await a.walk(BOWL.x, BOWL.y - 34); a.face(1); }
          a.pose("walk", "eating"); await wait(rand(5000, 8000), a);
          a.pose("sit", "happy"); hearts(a); await wait(2500, a);
        }];
        a.interrupt();
      }
    } catch (e) { if (e.status !== 402) oops(e); }
  }

  function bar() {
    $("#cafeTitle").textContent = st.name || "Cat café";
    const n = st.cats.length;
    const hungry = st.cats.some((c) => c.full < 0.35);
    $("#cafeFeed").disabled = !n;
    $("#cafeFeed").textContent = hungry ? "🍽 Feed •" : "🍽 Feed";
    $("#cafeFeed").classList.toggle("needed", hungry);
    const lv = CAT.levels[st.level - 1];
    $("#cafeLvBadge").textContent = st.level;
    $("#cafeCozy").textContent = `${lv.name} · ★ ${st.cozy} cosy · ${n} of ${st.capacity} cats`;
    $("#cafeLvUp").classList.toggle("hidden", !(st.next && st.next.checklist.every((x) => x.done)));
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
    } catch (e) { oops(e); return; }
    if (!S.svg) build();
    drawRoom(); drawItems(); syncCats(); bar();
    $("#cafeHint").classList.add("hidden");
    setPaused(document.hidden);
    clearInterval(S.ticker);
    let n = 0;
    S.ticker = setInterval(() => {
      if (S.paused) return;
      sortScene();
      if (++n % 240 === 0) refresh();  // every minute: the sky, the clock, hunger
    }, 250);
    if (!st.name) askName(true);
    else if (!st.gift) hint("Someone left a present in the middle of the room… tap the gift 🎁");
    else if (st.starters.length) hint("Three cats are waiting by the door. Tap one to meet them.");
    else {
      const hungry = st.cats.filter((c) => c.full < 0.35), bored = st.cats.filter((c) => c.fun < 0.35);
      const names = (l) => l.map((c) => c.name).join(" and ") + (l.length > 1 ? " are" : " is");
      if (st.next && st.next.checklist.every((x) => x.done)) hint(`Your café is ready to grow into ${st.next.name}! Tap ⬆ below.`, 8000);
      else if (hungry.length) hint(`${names(hungry)} hungry. Feed them? 🍽`, 8000);
      else if (bored.length) hint(`${names(bored)} bored. Tap twice for a cat's card, and play! 🧶`, 8000);
      else if (st.visitors.length) hint(st.visitors.length > 1 ? `${st.visitors.length} cats are visiting today. Tap one to meet them.`
        : "A cat is visiting today. Tap it to meet them.", 7000);
      for (const a of S.actors.values()) {  // ♥2 and up: they come to say hello
        if (a.mode === "home" && (a.cat.level || 1) >= 2) { a.queue = [ACTS.front]; a.interrupt(); }
      }
    }
  }
  async function refresh() {
    try { st = await api("/api/cafe"); } catch { return; }
    updateCats();
    sky(); drawItems(); bar();
  }
  function close() {
    if (!S.open) return;
    S.open = false;
    setPaused(true);
    clearInterval(S.ticker);
    if (S.arranging) arrange(false);
  }

  function init() {
    $("#cafeShop").onclick = openShop;
    $("#cafeFeed").onclick = openMenu;
    $("#cafeAlbum").onclick = openAlbum;
    $("#cafeArrange").onclick = () => arrange(!S.arranging);
    $("#cafeLevel").onclick = () => st && openLevel();
    const box = $("#cafeScroll");  // a mouse wheel scrolls a wide café sideways
    box.addEventListener("wheel", (e) => {
      if (box.scrollWidth <= box.clientWidth + 2 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      box.scrollLeft += e.deltaY; e.preventDefault();
    }, { passive: false });
    box.addEventListener("scroll", () => $("#cafeSwipe").classList.add("hidden"), { once: false, passive: true });
    $("#cafeTitle").onclick = () => st && st.name && askName(false);
    document.addEventListener("visibilitychange", () => { if (S.open) setPaused(document.hidden); });
  }

  return { open, close, init, get state() { return st; }, debug: { S, ACTS } };
})();
