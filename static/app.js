"use strict";
const $ = (s) => document.querySelector(s);
// story: the story on screen. watcher: the live scene stream for it (only one at a time).
const state = { story: null, watcher: null, auth: false, models: [] };

// Genre = the story's look (colors, fonts, icon) and tone. Everything else comes from her own description.
const REAL_WORLD = "The present-day real world. Realistic: no magic, supernatural or sci-fi elements.";
const THEMES = {
  romance: { name: "Romance", icon: "🥀", tones: true, world: REAL_WORLD, ideas: [
    "Fake-dating my brother's infuriating best friend to survive a family wedding.",
    "Rival bakers on the same street, and a city baking contest only one of us can win.",
    "I'm a journalist who gets too close to the city's most dangerous crime boss.",
    "An arranged marriage to the cold, scarred heir of a rival family.",
    "My new boss is the man I had a one-night stand with last weekend.",
    "Snowed in at a mountain lodge with my ex and a stranger who knows too much."] },
  fantasy: { name: "Fantasy RPG", icon: "⚔️", world: "A medieval fantasy realm of rival kingdoms, magic, ancient ruins and monsters.", ideas: [
    "I'm a disgraced knight hired to escort a witch across a cursed forest.",
    "A thief who just stole a crown that whispers to me.",
    "The last apprentice of a murdered archmage, hunted by the king's inquisitors.",
    "A healer drafted into a mercenary company on the eve of war."] },
  scifi: { name: "Sci-fi", icon: "🚀", world: "The far future: starships, distant colonies, AI and corporations more powerful than governments.", ideas: [
    "I'm the engineer on a salvage ship that just found a derelict with one survivor.",
    "A detective in a neon megacity investigating a murder no camera recorded.",
    "I wake from cryosleep 200 years late, on a colony that worships my old crew.",
    "A smuggler carrying a cargo that three empires want."] },
  mystery: { name: "Mystery & thriller", icon: "🔍", world: REAL_WORLD, ideas: [
    "My twin sister vanished, and her husband is lying about the night she left.",
    "I'm a small-town detective; the new murder matches a case I closed ten years ago.",
    "I find a phone on the train full of photos of me.",
    "A guest at a remote island wedding dies, and the ferry won't return for three days."] },
  horror: { name: "Horror", icon: "🕯️", world: REAL_WORLD + " Until something isn't.", ideas: [
    "We bought the old farmhouse cheap. The previous owners left the cellar locked.",
    "I'm the night nurse on a ward where patients keep talking about 'the tall visitor'.",
    "A camping trip; on the second night, our friend comes back from the woods different.",
    "I inherit my grandmother's house and the rules taped to the fridge."] },
  fiction: { name: "General fiction", icon: "📖", world: REAL_WORLD, ideas: [
    "I move back to my hometown to run my late father's failing bookshop.",
    "A chef chasing a Michelin star while my personal life falls apart.",
    "I'm a nanny for a wealthy family with very strange rules.",
    "Road trip across the country with the estranged brother I haven't seen in ten years."] },
};
const WORLDS = [
  ["Present day", REAL_WORLD],
  ["1800s England", "England in the 1810s: the Regency era of balls, strict society, carriages and candlelight. No magic."],
  ["1920s America", "1920s America: Prohibition, speakeasies, jazz and gangsters. No magic."],
  ["Ancient Rome", "Ancient Rome at the height of the empire. Historical, no magic."],
  ["Fantasy realm", "A medieval fantasy realm of rival kingdoms, magic, ancient ruins and monsters."],
  ["Hidden magic today", "The present-day world, but magic and supernatural beings exist in secret."],
  ["Post-apocalypse", "Decades after civilization collapsed: ruined cities, scarce resources, dangerous factions."],
  ["Far future", "The far future: starships, distant colonies, AI and corporations more powerful than governments."],
];
const themeOf = (key) => THEMES[key] || THEMES.romance;
// How dark a story gets, only asked in the genres with tones (the server has the full instructions for each).
const TONES = {
  sweet: { name: "Sweet & funny", hint: "Feel-good, flirty and funny. Misunderstandings and jealousy, no real danger." },
  soft: { name: "Soft dark", hint: "Romance first, with lots of banter and humor, plus a touch of danger, mystery and angst." },
  dark: { name: "Dark & intense", hint: "High stakes, real danger, villains and heavy emotions." },
};
// How much she reads before it's her turn again.
const LENGTHS = {
  short: { name: "Short", hint: "A few lines, like a conversation. Under a minute to read." },
  medium: { name: "Medium", hint: "A few paragraphs." },
  long: { name: "Long", hint: "A full page each time." },
};
// How the pages look (colors, fonts and details are in style.css). Every genre has one of the same key.
const LOOKS = {
  romance: "Velvet & roses", fantasy: "Leather & gold", scifi: "Starship", mystery: "Film noir", horror: "Candlelight", fiction: "Paperback",
  blossom: "Cherry blossom", daylight: "Daylight", lavender: "Lavender dusk", ocean: "Moonlit sea", forest: "Deep forest", midnight: "Midnight",
};
// The look of a story: its own, else the one she picked for everything (on this device), else its genre's.
function lookFor(genre, own) {
  return [own, localStorage.getItem("mos.look"), genre].find((k) => k && LOOKS[k]) || "romance";
}
function applyTheme(genre, own) {
  document.body.dataset.theme = lookFor(genre, own);
  document.querySelector("meta[name=theme-color]").content = getComputedStyle(document.body).getPropertyValue("--bg").trim() || "#120a0d";
}

// Copy that also works over plain http on the local network (navigator.clipboard needs https).
async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return toast("Copied"); }
  } catch {}
  const ta = document.createElement("textarea");
  ta.value = text; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
  document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
  let ok = false; try { ok = document.execCommand("copy"); } catch {}
  ta.remove();
  toast(ok ? "Copied" : "Couldn't copy. Long-press the text to select it instead.");
}
let toastTimer = null;
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add("hidden"), 1800);
}
const plain = (text) => text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, "$1$2");

// ---------------------------------------------------------------- helpers
function esc(s) { return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function md(text) {
  return text.trim().split(/\n\s*\n/).map((p) => "<p>" + esc(p.trim())
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, "$1<em>$2</em>")
    .replace(/(^|\W)_(?!\s)(.+?)_(?!\w)/g, "$1<em>$2</em>")
    .replace(/\n/g, "<br>") + "</p>").join("");
}
// Hide the choices block while it is still streaming.
function visibleNarration(raw) {
  const m = raw.match(/\n[\s>#*_]*(choices|options|what (do|will) you do)\b/i);
  return m ? raw.slice(0, m.index) : raw.replace(/\n[\s>#*_]*[A-Z]{0,8}$/, "");
}
class LoginRequired extends Error {}
async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { "Content-Type": "application/json" }, ...opts });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== "/api/login") { showLogin(); throw new LoginRequired("login required"); }
  if (r.status === 402) outOfEnergy(data);
  if (r.status === 503 && data.off) showOff(data.off);
  if (!r.ok) { const e = new Error(data.error || r.statusText); e.status = r.status; throw e; }
  return data;
}
function show(id) {
  $("#loading").classList.add("hidden");
  if (id !== "cafe" && typeof Cafe !== "undefined") Cafe.close();
  document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("hidden", s.id !== id));
  $("#menu").classList.add("hidden");
  closeDrawer();
  window.scrollTo(0, 0);
}
function timeAgo(t) {
  const s = Date.now() / 1000 - t;
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " h ago";
  return new Date(t * 1000).toLocaleDateString();
}
// "seen" = how many turns of a story she has looked at, to flag stories with a new scene waiting.
const seen = (id) => parseInt(localStorage.getItem("mos.seen." + id) || "0", 10);
const markSeen = (s) => localStorage.setItem("mos.seen." + s.id, String(s.turns.length));
function badge(s) {
  if (s.job === "writing") return '<span class="badge writing">✎ writing…</span>';
  if (s.job === "queued") return '<span class="badge queued">⏳ waiting</span>';
  if (s.turns > seen(s.id) && s.turns > 0) return '<span class="badge new">new scene</span>';
  return "";
}

// ---------------------------------------------------------------- login
function showLogin() {
  stopWatching();
  show("login");
  $("#loginForm").password.focus();
}
function initLogin() {
  $("#loginForm").onsubmit = async (e) => {
    e.preventDefault();
    $("#loginErr").textContent = "";
    try {
      await post("/api/login", { password: e.target.password.value });
      e.target.password.value = "";
      boot();
    } catch (err) { $("#loginErr").textContent = err.message; }
  };
  $("#logoutBtn").onclick = async () => { await post("/api/logout"); showLogin(); };
}

// ---------------------------------------------------------------- status
const COSTLY = /\/(choices|scenepic|fillcard)$/;  // these cost energy: show what's left afterwards
const post = (path, body = {}) => {
  const r = api(path, { method: "POST", body: JSON.stringify(body) });
  if (COSTLY.test(path)) r.finally(refreshEnergy).catch(() => {});
  return r;
};
const changeStory = (changes) => post(`/api/stories/${state.story.id}/update`, changes);
const oops = (e) => { if (!(e instanceof LoginRequired) && e.status !== 402) toast(e.message); };
// The admin can switch the narrator off (to play a game): then she can still read and visit the café, and sees why.
function showOff(off) {
  state.off = off;
  document.body.classList.toggle("narrator-off", !!off);
  const why = off && off.text ? `: <b>${esc(off.text)}</b>` : "";
  document.querySelectorAll("[data-off-note]").forEach((el) => {
    el.classList.toggle("hidden", !off);
    if (off) el.innerHTML = `😴 The narrator is resting${why}.<br>You can still read your stories and visit the café 🐾`;
  });
  const btn = $("#narratorBtn");
  btn.classList.toggle("hidden", !state.admin);
  btn.textContent = off ? "⏻ Switch the narrator on" : "⏻ Switch the narrator off";
  if (off) {
    const el = $("#status");
    el.className = "status off";
    el.textContent = "○ narrator resting";
  }
}
function initNarratorSwitch() {
  const ideas = ["Playing a game", "Using the PC", "Back in an hour", "Back tomorrow"];
  $("#offIdeas").replaceChildren(...ideas.map((t) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.textContent = t;
    b.onclick = () => { $("#offText").value = t; };
    return b;
  }));
  $("#narratorBtn").onclick = async () => {
    if (!state.off) { $("#offText").value = ""; $("#narratorDlg").showModal(); return; }
    try { await post("/api/narrator", { on: true }); toast("The narrator is waking up…"); } catch (e) { oops(e); }
    pollStatus();
  };
  $("#offBtn").onclick = async () => {
    try {
      const r = await post("/api/narrator", { text: $("#offText").value.trim() });
      $("#narratorDlg").close();
      showOff(r.off);
      toast("The narrator is off. The GPU is yours.");
    } catch (e) { oops(e); }
  };
}

async function pollStatus() {
  try {
    const s = await api("/api/status");
    state.auth = s.auth;
    state.canDraw = !!s.draw;
    state.models = s.models || [];
    state.loadedModel = s.loaded;
    showModelChoices();
    $("#logoutBtn").classList.toggle("hidden", !s.auth);
    state.admin = !!s.admin;
    showOff(s.off || null);
    if (s.off) return;
    const el = $("#status");
    el.className = "status " + (s.state === "ready" ? "ready" : s.state === "error" ? "error" : "");
    el.textContent = (s.admin ? "👑 admin · " : "") + (s.state === "ready" ? "● narrator ready" : s.state === "asleep" ? "○ narrator asleep (wakes when you open a story)" : s.state === "error" ? "model failed to load: " + s.error : "◌ waking the narrator… (loading model)");
    clearTimeout(state.statusTimer);
    if (s.state === "loading") state.statusTimer = setTimeout(pollStatus, 2000);
  } catch (e) { if (!(e instanceof LoginRequired)) setTimeout(pollStatus, 4000); }
}

// ---------------------------------------------------------------- story lists (home + drawer)
function renderList(el, stories, compact) {
  const key = JSON.stringify([stories.map((s) => [s.id, s.title, s.turns, s.job, s.theme, s.look, seen(s.id)]), state.story && state.story.id, localStorage.getItem("mos.look")]);
  if (el.dataset.key === key) return;  // nothing changed: keep the DOM as is
  el.dataset.key = key;
  el.innerHTML = stories.length ? "" : '<div class="empty">No stories yet. Begin your first one ✦</div>';
  for (const s of stories) {
    const card = document.createElement("div");
    card.className = "story-card" + (state.story && state.story.id === s.id && compact ? " current" : "");
    card.dataset.theme = lookFor(s.theme, s.look);
    card.innerHTML = `<span class="genre-icon">${themeOf(s.theme).icon}</span><div class="info"><h3>${esc(s.title)} ${badge(s)}</h3><p>${esc(s.preview || "Not started yet")}</p>
      <div class="meta">${s.scenes ?? Math.ceil(s.turns / 2)} scenes · ${timeAgo(s.updated)}${s.branch_of ? ` · ⑂ from “${esc(s.branch_of)}”` : ""}</div></div>
      ${compact ? "" : '<button class="ghost del" title="Delete">✕</button>'}`;
    card.onclick = () => openStory(s.id);
    const del = card.querySelector(".del");
    if (del) del.onclick = async (e) => {
      e.stopPropagation();
      if (!confirm(`Delete "${s.title}" forever?`)) return;
      await api("/api/stories/" + s.id, { method: "DELETE" });
      refreshLists();
    };
    el.appendChild(card);
  }
}
async function refreshLists() {
  try {
    const stories = await api("/api/stories");
    if (!$("#home").classList.contains("hidden")) renderList($("#storyList"), stories, false);
    if ($("#drawer").classList.contains("open")) renderList($("#drawerList"), stories, true);
    // Dot on the ☰ button when another story has something new or is writing.
    const other = stories.some((s) => (!state.story || s.id !== state.story.id) && badge(s));
    $("#drawerDot").classList.toggle("hidden", !other);
  } catch (e) {
    if (!(e instanceof LoginRequired)) $("#storyList").innerHTML = `<div class="empty err">${esc(e.message)}</div>`;
  }
}
function openDrawer() { $("#drawer").classList.add("open"); $("#drawerShade").classList.remove("hidden"); refreshLists(); }
function closeDrawer() { $("#drawer").classList.remove("open"); $("#drawerShade").classList.add("hidden"); }

function goHome() {
  stopWatching();
  state.story = null;
  applyTheme("romance");
  show("home");
  history.replaceState(null, "", "/");
  refreshLists();
}

// ---------------------------------------------------------------- pictures
// meta = {v, auto} from the server; who = a character id.
function picUrl(sid, who, meta) { return `/api/stories/${sid}/pic/${who}?v=${meta.v}`; }
function initial(name) { return ((name || "?").trim()[0] || "?").toUpperCase(); }
// A round face: the picture if there is one, else the first letter of the name.
function face(src, name, cls = "") {
  const el = document.createElement("span");
  el.className = "face " + cls;
  if (src) { const img = new Image(); img.src = src; img.alt = name || ""; img.loading = "lazy"; el.appendChild(img); }
  else el.textContent = initial(name);
  return el;
}
function storyFace(s, who, name, cls = "") {
  const c = s.cast.find((x) => x.id === who) || {};
  const el = face(c.pic ? picUrl(s.id, who, c.pic) : "", name, cls + (c.died ? " dead" : ""));
  el.dataset.who = who;
  return el;
}
// Whom she plays: now, or in a turn from before she switched to someone else.
const player = (s) => s.cast.find((c) => c.id === s.me) || { id: s.me, name: "" };
const playedBy = (s, t) => (t && t.as) || player(s);

// ---------------------------------------------------------------- who is speaking
// The story is prose, so this guesses: a paragraph with dialogue gets the face of the one character it
// clearly belongs to (named in a "says" tag, or the only character named in it). Unsure -> no face.
const SAY = "says|said|asks|asked|whispers|whispered|murmurs|murmured|replies|replied|answers|answered|snaps|snapped|" +
  "growls|growled|breathes|breathed|calls|called|continues|continued|adds|added|mutters|muttered|purrs|purred|" +
  "laughs|laughed|sighs|sighed|hisses|hissed|demands|demanded|tells|told|insists|insisted|shouts|shouted|drawls|drawled";
function namePattern(c) {
  const parts = c.name.split(/\s+/).filter((w) => w.length > 2 && /^[A-Z]/.test(w));
  return parts.length ? parts.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") : null;
}
function speakerOf(text, people) {
  // Dialogue in "double" or 'single' quotes (an apostrophe inside a word like isn't doesn't count).
  const q = text.search(/["“”]|(^|[\s(—–-])['‘](?=\S)/);
  if (q < 0) return null;
  const one = (list) => (list.length === 1 ? list[0] : null);
  // 1. named in a speech tag: "Jamal growls", "says Eleni"
  const tagged = people.filter((p) => new RegExp(`\\b(${p.pat})\\b(?:'s)?\\s+(?:\\w+ly\\s+)?(?:${SAY})\\b|\\b(?:${SAY})\\s+(${p.pat})\\b`).test(text));
  if (tagged.length) return one(tagged);
  // 2. named right after a closing quote: "...?' Jamal interrupts"
  const after = people.filter((p) => new RegExp(`[,.!?…—-]['’"”]\\s+(${p.pat})\\b`).test(text));
  if (after.length) return one(after);
  // 3. the subject who opens the paragraph, before the dialogue: "Eleni shrinks back... 'I checked'"
  const opening = text.slice(0, q).match(/^\W*((?:\S+\s+){0,2}\S+)/);
  return opening ? one(people.filter((p) => p.re.test(opening[1]))) : null;
}
// i: the scene's place in the story; the dead speak only in scenes from before they died.
function markSpeakers(sceneEl, s, i = s.turns.length) {
  const me = playedBy(s, s.turns[i]).id;
  const people = s.cast.filter((c) => c.id !== me).filter((c) => !c.died || (c.died_at !== undefined && i < c.died_at)).map((c) => ({ c, pat: namePattern(c) })).filter((p) => p.pat)
    .map((p) => ({ ...p, re: new RegExp(`\\b(${p.pat})\\b`) }));
  if (!people.length) return;
  sceneEl.querySelectorAll(":scope > p").forEach((p, i) => {
    if (i === 0) return;  // the opening paragraph keeps its drop cap
    const who = speakerOf(p.textContent, people);
    if (!who) return;
    p.classList.add("speaks");
    p.prepend(storyFace(s, who.c.id, who.c.name, "say"));
  });
}
// Phone photos are huge: shrink to at most 768px as JPEG before sending.
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 768 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.86));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That picture couldn't be opened.")); };
    img.src = url;
  });
}
function pickImage() {
  return new Promise((resolve) => {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = "image/*";
    inp.onchange = async () => {
      if (!inp.files[0]) return resolve(null);
      try { resolve(await shrinkImage(inp.files[0])); } catch (e) { toast(e.message); resolve(null); }
    };
    inp.click();
  });
}
// A picture button: shows the face, tap to choose a picture, ✕ to remove it.
//   get() -> {src, auto}; set(dataUrl|null) -> Promise (upload now, or keep for later)
function picButton(name, get, set) {
  const wrap = document.createElement("span");
  wrap.className = "pic-btn";
  const draw = () => {
    const cur = get();
    wrap.innerHTML = "";
    const b = document.createElement("button");
    b.type = "button"; b.className = "pic-pick";
    b.setAttribute("aria-label", "Choose a picture");
    b.appendChild(face(cur.src, typeof name === "function" ? name() : name, "big"));
    if (!cur.src) b.insertAdjacentHTML("beforeend", `<i class="pic-plus">+</i>`);
    b.onclick = async () => { const d = await pickImage(); if (d) { await set(d); draw(); } };
    wrap.appendChild(b);
    if (cur.src) {
      const x = document.createElement("button");
      x.type = "button"; x.className = "pic-x";
      x.title = cur.auto ? "Remove (a new one is drawn later)" : "Remove picture";
      x.setAttribute("aria-label", x.title); x.textContent = "✕";
      x.onclick = async () => { await set(null); draw(); };
      wrap.appendChild(x);
    }
  };
  draw();
  wrap.redraw = draw;
  return wrap;
}
async function uploadPic(sid, who, data) {
  const s = await post(`/api/stories/${sid}/pic`, { who, data });
  if (state.story && state.story.id === sid) { state.story.cast = s.cast; renderFaces(); }
  return s;
}
// The little stack of faces in the story's top bar (opens the characters).
function renderFaces() {
  const s = state.story, btn = $("#facesBtn");
  if (!btn || !s) return;
  btn.innerHTML = "";
  const me = player(s);
  [me, ...s.cast.filter((c) => c.pic && c !== me)].slice(0, 3).forEach((c) => btn.appendChild(storyFace(s, c.id, c.name || "You", "tiny")));
  document.querySelectorAll("#log .action > .face").forEach((f) => f.replaceWith(
    storyFace(s, f.dataset.who, (s.cast.find((c) => c.id === f.dataset.who) || {}).name, "tiny")));
  document.querySelectorAll("#log .scene").forEach((el) => {
    el.querySelectorAll(".face.say").forEach((f) => f.remove());
    el.querySelectorAll("p.speaks").forEach((p) => p.classList.remove("speaks"));
    markSpeakers(el, s, el.dataset.i === undefined ? s.turns.length : +el.dataset.i);
  });
}
// Portraits are drawn in the background after a scene: look again a few times.
function refreshPicsSoon() {
  clearTimeout(state.picTimer);
  const sid = state.story && state.story.id;
  let n = 0;
  const tick = async () => {
    if (!state.story || state.story.id !== sid || state.watcher) return;
    try {
      const s = await api("/api/stories/" + sid);
      if (s.title !== state.story.title) { state.story.title = s.title; $("#storyTitle").textContent = s.title; }
      const sig = (x) => JSON.stringify([x.me, x.cast.map((c) => [c.id, c.name, c.pic, c.died])]);
      if (sig(s) !== sig(state.story)) { state.story.cast = s.cast; renderFaces(); }
    } catch (e) { return; }
    if (++n < 6) state.picTimer = setTimeout(tick, 20000);
  };
  state.picTimer = setTimeout(tick, 12000);
}

// ---------------------------------------------------------------- characters
// The characters of one story. One of them is hers: the one she plays (the row with class "mine").
// One editor for the new-story screen and the in-story dialog.
// sid: the story (pictures upload at once); without it they are kept on the row and sent after the story exists.
// opts.theme(): the story's genre key; opts.context(): what the narrator knows when writing a card from an idea.
function castEditor(box, list, inStory, sid, opts = {}) {
  box.innerHTML = "";
  // Enter in a name field must not submit the form (it would start the story or close the dialog unsaved).
  box.onkeydown = (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT") e.preventDefault(); };
  const rows = document.createElement("div");
  rows.className = "cast-rows";
  const add = (c = {}) => {
    const row = document.createElement("div");
    row.className = "cast-row";
    row.innerHTML = `<div class="cast-head"><input class="c-name" placeholder="Name" autocomplete="off" maxlength="60">
      <button type="button" class="ghost small c-del" aria-label="Remove character">✕</button></div>
      <div class="c-who"><span class="c-you">🎭 You play this character</span>
        <button type="button" class="ghost small c-play">🎭 Play as them</button></div>
      <label class="c-label"><span class="c-what"></span><textarea class="c-persona" rows="2"></textarea></label>
      <div class="c-tools"></div>` +
      (inStory ? `<label class="c-label c-death">† Died<input class="c-died" placeholder="Empty while they're alive" autocomplete="off" maxlength="200"></label>` : "");
    row.dataset.id = c.id || "";
    row.dataset.lib = c.lib || "";
    row.play = (on) => {
      row.classList.toggle("mine", on);
      row.querySelector(".c-what").textContent = on ? "About you (optional)" : "Personality";
      row.querySelector(".c-name").placeholder = on ? "Your name in the story" : "Name";
      row.querySelector(".c-persona").placeholder = on ? "e.g. 28, sharp-tongued, secretly lonely"
        : "How they behave: temperament, looks, past, how they treat you, how they react when crossed. Or just a one-line idea, then tap ✨";
    };
    row.play(false);
    row.querySelector(".c-play").onclick = () => playAs(row);
    row.querySelector(".c-name").value = c.name || "";
    row.querySelector(".c-persona").value = c.persona || "";
    const nameOf = () => row.querySelector(".c-name").value.trim();
    const pb = picButton(nameOf,
      () => row.pending !== undefined ? { src: row.pending || "", auto: false }
        : { src: c.pic && sid ? picUrl(sid, c.id, c.pic) : (c.libSrc || ""), auto: !!(c.pic && c.pic.auto) },
      async (d) => {
        if (sid && row.dataset.id) {
          try { const s = await uploadPic(sid, row.dataset.id, d); c.pic = (s.cast.find((x) => x.id === row.dataset.id) || {}).pic; row.pending = undefined; }
          catch (e) { oops(e); }
        } else row.pending = d;
      });
    row.querySelector(".cast-head").prepend(pb);
    row.querySelector(".c-name").addEventListener("input", () => { if (!row.querySelector(".pic-plus") ) return; pb.redraw(); });
    if (inStory) {
      row.querySelector(".c-died").value = c.died || "";
      const mark = () => row.classList.toggle("dead", !!row.querySelector(".c-died").value.trim());
      row.querySelector(".c-died").addEventListener("input", mark); mark();
    }
    const keep = document.createElement("button");
    keep.type = "button"; keep.className = "ghost small c-keep"; keep.textContent = "☆";
    keep.title = "Save to my characters (to use in other stories)"; keep.setAttribute("aria-label", keep.title);
    keep.onclick = () => {
      const cid = sid ? row.dataset.id : "";
      editCharacter({ name: nameOf(), persona: row.querySelector(".c-persona").value.trim(), theme: opts.theme ? opts.theme() : "romance",
        pending: row.pending, src: c.pic && sid ? picUrl(sid, c.id, c.pic) : c.libSrc || "" },
        { from: cid ? { sid, cid } : undefined, facts: cid ? factsAbout(state.story, c.name) : [], context: opts.context,
          onSaved: () => { keep.textContent = "★"; } });
    };
    row.querySelector(".c-del").before(keep);
    row.querySelector(".c-tools").appendChild(fillButton(row.querySelector(".c-name"), row.querySelector(".c-persona"),
      () => Object.assign(opts.context ? opts.context() : {}, row.classList.contains("mine") ? { player: true, me: "" } : {}), () => pb.redraw()));
    row.querySelector(".c-del").onclick = () => {
      const n = row.querySelector(".c-name").value.trim();
      if (!n || confirm(`Remove ${n} from the characters?`)) row.remove();
    };
    rows.appendChild(row);
    return row;
  };
  const mine = () => rows.querySelector(".cast-row.mine");
  const playAs = (row) => {
    const old = mine();
    if (old === row) return;
    if (old) old.play(false);
    // The "you" a new story starts with makes place, unless she wrote something there.
    if (old && old.filled !== undefined && old.filled === old.querySelector(".c-name").value + "|" + old.querySelector(".c-persona").value && !old.pending) old.remove();
    row.play(true);
    rows.prepend(row);
    row.scrollIntoView({ block: "nearest" });
  };
  (list || []).forEach((c) => {
    const row = add(c);
    if (c.id ? c.id === opts.me : c.me) row.play(true);
    if (c.me) row.filled = (c.name || "") + "|" + (c.persona || "");
  });
  if (mine()) rows.prepend(mine());
  const more = document.createElement("button");
  more.type = "button"; more.className = "ghost add-char"; more.textContent = "+ Add a character";
  more.onclick = () => add().querySelector(".c-name").focus();
  const tools = document.createElement("div");
  tools.className = "cast-add";
  tools.appendChild(more);
  const lib = document.createElement("button");
  lib.type = "button"; lib.className = "ghost add-char"; lib.textContent = "📚 Choose a character";
  lib.onclick = () => openLibrary(opts.theme ? opts.theme() : "romance",
    (name) => [...rows.querySelectorAll(".c-name")].some((x) => x.value.trim().toLowerCase() === name.toLowerCase()),
    (c, play) => { const r = add(c); if (play) playAs(r); else r.scrollIntoView({ block: "nearest" }); });
  tools.appendChild(lib);
  box.append(rows, tools);
  box.addCharacter = add;
  box.me = () => { const r = mine(); return { name: r.querySelector(".c-name").value.trim(), persona: r.querySelector(".c-persona").value.trim() }; };
  // Pictures chosen before the character had an id: [{name, me, data}] to upload after saving.
  box.pendingPics = () => [...rows.querySelectorAll(".cast-row")]
    .filter((r) => r.pending && (r.querySelector(".c-name").value.trim() || r === mine()))
    .map((r) => ({ name: r.querySelector(".c-name").value.trim(), me: r === mine(), data: r.pending }));
  box.readCast = () => [...rows.querySelectorAll(".cast-row")].map((r) => ({
    id: r.dataset.id || undefined,
    name: r.querySelector(".c-name").value.trim(),
    persona: r.querySelector(".c-persona").value.trim(),
    died: inStory ? r.querySelector(".c-died").value.trim() : undefined,
    lib: r.dataset.lib || undefined,
    me: r.classList.contains("mine") || undefined,
  })).filter((c) => c.name || c.me);
}

// Saved and ready-made characters, grouped by genre. acts(c) -> the buttons on each card.
const libSrc = (c) => (c.mine && c.pic ? `/api/library/${c.id}/pic?v=${Math.round((c.saved || 0) * 1000)}` : "");
function drawLibrary(chips, list, lib, view, acts) {
  const all = [...lib.mine.map((c) => ({ ...c, mine: true })), ...lib.ready];
  const genres = Object.keys(THEMES).filter((k) => all.some((c) => c.theme === k));
  if (!genres.includes(view.pick)) view.pick = "all";
  const draw = () => {
    chips.innerHTML = "";
    for (const k of ["all", ...genres]) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip" + (k === view.pick ? " on" : "");
      b.textContent = k === "all" ? `All (${all.length})` : `${THEMES[k].icon} ${THEMES[k].name} (${all.filter((c) => c.theme === k).length})`;
      b.onclick = () => { view.pick = k; draw(); };
      chips.appendChild(b);
    }
    list.innerHTML = "";
    const shown = all.filter((c) => view.pick === "all" || c.theme === view.pick);
    for (const [title, group] of [["Your characters", shown.filter((c) => c.mine)], ["Ready-made", shown.filter((c) => !c.mine)]]) {
      if (!group.length) continue;
      list.insertAdjacentHTML("beforeend", `<div class="step">${title}</div>`);
      for (const c of group) {
        const card = document.createElement("div");
        card.className = "lib-card";
        card.dataset.theme = lookFor(c.theme);
        card.appendChild(face(libSrc(c), c.name, "big"));
        const body = document.createElement("div");
        body.className = "lib-body";
        body.innerHTML = `<b>${esc(c.name)}</b>${c.role ? ` <small>${esc(c.role)}</small>` : ""}<p>${esc(c.persona)}</p>`;
        body.onclick = () => card.classList.toggle("open");
        const box = document.createElement("div");
        box.className = "lib-acts";
        box.append(...acts(c));
        card.append(body, box);
        list.appendChild(card);
      }
    }
  };
  draw();
}

// Pick characters for a story. inCast(name): already there. onAdd(c, play): play = to play as them.
async function openLibrary(theme, inCast, onAdd) {
  let lib;
  try { lib = await api("/api/library"); } catch (e) { oops(e); return; }
  drawLibrary($("#libGenres"), $("#libList"), lib, { pick: theme }, (c) => {
    const b = document.createElement("button"), p = document.createElement("button");
    b.type = p.type = "button";
    b.className = "primary small"; b.textContent = "+ Add";
    p.className = "ghost small"; p.textContent = "🎭 Play"; p.title = "Play as this character yourself";
    const added = () => { b.textContent = "✓"; b.disabled = true; p.remove(); };
    const pick = (play) => {
      onAdd({ name: c.name, persona: c.persona, lib: c.mine ? c.id : "", libSrc: libSrc(c) }, play);
      added(); toast(play ? `You play ${c.name}.` : `${c.name} added.`);
      if (play) $("#libDlg").close();
    };
    b.onclick = () => pick(false);
    p.onclick = () => pick(true);
    if (inCast(c.name)) { added(); return [b]; }
    return [b, p];
  });
  $("#libDlg").showModal();
}

// The "My characters" page: everyone she keeps between stories.
const peopleView = { pick: "all" };
async function openPeople() {
  stopWatching();
  state.story = null;
  applyTheme("romance");
  show("people");
  history.replaceState(null, "", "#characters");
  let lib;
  try { lib = await api("/api/library"); } catch (e) { oops(e); return; }
  drawPeople(lib);
}
function drawPeople(lib) {
  drawLibrary($("#peopleGenres"), $("#peopleList"), lib, peopleView, (c) => {
    const acts = [
      iconBtn("▶", `Start a story with ${c.name}`, () => newStory(c)),
      iconBtn("✎", c.mine ? "Edit" : "Make my own version", () => editCharacter({ ...c, id: c.mine ? c.id : undefined, src: libSrc(c) }, { onSaved: drawPeople }))];
    if (c.mine) acts.push(iconBtn("✕", "Delete", async () => {
      if (confirm(`Delete ${c.name} from your characters? Stories that use them keep them.`)) drawPeople(await api(`/api/library/${c.id}`, { method: "DELETE" }));
    }));
    return acts;
  });
  $("#peopleEmpty").classList.toggle("hidden", lib.mine.length > 0);
}

// Create or change a character in "My characters".
//   c: {id, name, persona, theme, role, src (picture shown), pending (picture not uploaded yet)}
//   from: {sid, cid} takes the picture from that story; facts: what the story revealed; context(): for ✨
function editCharacter(c, { from, facts = [], context, onSaved } = {}) {
  let theme = THEMES[c.theme] ? c.theme : "romance", pending = c.pending;
  const name = $("#charName"), persona = $("#charPersona"), reveal = $("#charReveal");
  name.value = c.name || ""; persona.value = c.persona || ""; persona.style.height = "";
  $("#charTitle").textContent = c.id ? "Edit character" : from ? "Save to my characters" : "New character";
  const pic = picButton(() => name.value, () => ({ src: pending !== undefined ? pending || "" : c.src || "", auto: false }), async (d) => { pending = d; });
  $("#charPic").replaceChildren(pic);
  name.oninput = () => pic.redraw();
  const drawGenres = () => {
    $("#charGenres").innerHTML = "";
    for (const [k, t] of Object.entries(THEMES)) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip" + (k === theme ? " on" : ""); b.textContent = `${t.icon} ${t.name}`;
      b.onclick = () => { theme = k; drawGenres(); };
      $("#charGenres").appendChild(b);
    }
  };
  drawGenres();
  $("#charFill").replaceChildren(fillButton(name, persona, () => Object.assign({ genre: THEMES[theme].name }, context ? context() : {}), () => pic.redraw()));
  reveal.classList.toggle("hidden", !facts.length);
  reveal.textContent = `+ Add what the story revealed (${facts.length})`;
  reveal.onclick = () => {
    let text = persona.value.trim() + (persona.value.trim() ? "\n" : "") + "What happened so far: ";
    for (const f of facts) if (text.length + f.length < 1490) text += f.replace(/[.\s]+$/, "") + "; ";
    persona.value = text.replace(/; $/, ".");
    reveal.classList.add("hidden");
  };
  $("#charSave").onclick = async () => {
    if (!name.value.trim()) return toast("Give them a name first.");
    $("#charSave").disabled = true;
    try {
      let lib = await post("/api/library", { id: c.id, name: name.value.trim(), persona: persona.value.trim(), role: c.role, theme,
        sid: from ? from.sid : "", cid: from ? from.cid : "" });
      if (pending !== undefined) lib = await post(`/api/library/${lib.id}/pic`, { data: pending });
      $("#charDlg").close();
      toast(`${name.value.trim()} is saved to your characters.`);
      if (onSaved) onSaved(lib);
    } catch (e) { oops(e); }
    finally { $("#charSave").disabled = false; }
  };
  $("#charDlg").showModal();
  document.activeElement.blur();
  if (!c.name && !matchMedia("(pointer: coarse)").matches) name.focus();
  $("#charDlg").scrollTop = 0;
}
// What a story knows about someone, without their name in front.
const factsAbout = (s, name) => (s.facts || []).filter((f) => f.text.startsWith(name + ":")).map((f) => f.text.slice(name.length + 1).trim());

// ✨ Turns the one-line idea in the personality field into a full card.
function fillButton(nameEl, personaEl, context, onName) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "ghost small c-fill"; b.textContent = "✨ Write the card from my idea";
  b.onclick = async () => {
    if (personaEl.value.trim().length > 220 && !confirm("Rewrite this personality as a full card, using what's written as the idea?")) return;
    b.disabled = true; b.textContent = "✨ Writing… (about 10 s)";
    try {
      const r = await post("/api/fillcard", Object.assign({ idea: personaEl.value.trim(), name: nameEl.value.trim() }, context()));
      if (!nameEl.value.trim() && r.name) { nameEl.value = r.name; onName(); }
      personaEl.value = r.persona;
      personaEl.style.height = "auto"; personaEl.style.height = personaEl.scrollHeight + "px";
    } catch (e) { oops(e); }
    finally { b.disabled = false; b.textContent = "✨ Write the card from my idea"; }
  };
  return b;
}

// A dialog's Save button. Uses the form's submit (fires reliably), not the dialog's close event.
function onDialogSave(sel, fn) {
  $(sel).querySelector("form").addEventListener("submit", (e) => {
    if (e.submitter && e.submitter.value === "save") setTimeout(fn, 0);
  });
}

// ---------------------------------------------------------------- setup
function initSetup() {
  const form = $("#setupForm");
  let theme = "romance", look = "", worldEdited = false;
  const pickTheme = (key) => {
    theme = key;
    applyTheme(key, look);
    $("#genres").querySelectorAll(".genre").forEach((g) => g.classList.toggle("on", g.dataset.key === key));
    $("#toneRow").classList.toggle("hidden", !THEMES[key].tones);
    if (!worldEdited) form.world.value = THEMES[key].world;
    const ideas = $("#ideas"); ideas.innerHTML = "";
    for (const idea of THEMES[key].ideas) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip"; b.textContent = idea.length > 48 ? idea.slice(0, 46) + "…" : idea; b.title = idea;
      b.onclick = () => { form.premise.value = idea; };
      ideas.appendChild(b);
    }
  };
  for (const [key, t] of Object.entries(THEMES)) {
    const g = document.createElement("button");
    g.type = "button"; g.className = "genre"; g.dataset.key = key; g.dataset.theme = key;
    g.innerHTML = `<span class="genre-icon">${t.icon}</span><span>${t.name}</span>`;
    g.onclick = () => pickTheme(key);
    $("#genres").appendChild(g);
  }
  for (const [label, text] of WORLDS) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.textContent = label; b.title = text;
    b.onclick = () => { form.world.value = text; worldEdited = true; };
    $("#worldChips").appendChild(b);
  }
  $("#setupLook").onclick = () => openLooks("Only for this new story.", autoLook(theme), () => look, (k) => { look = k; applyTheme(theme, look); });
  form.world.oninput = () => { worldEdited = true; };
  let tone = localStorage.getItem("mos.tone") || "soft";
  const drawTones = () => {
    const box = $("#toneChips"); box.innerHTML = "";
    for (const [key, t] of Object.entries(TONES)) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip" + (key === tone ? " on" : ""); b.textContent = t.name;
      b.onclick = () => { tone = key; drawTones(); };
      box.appendChild(b);
    }
    $("#toneHint").textContent = TONES[tone].hint;
  };
  let model = localStorage.getItem("mos.model") || "";
  const drawModel = () => {
    if (!state.models || !state.models.some((m) => m.key === model)) model = defaultModel() || "";
    const m = state.models.find((x) => x.key === model);
    $("#setupModel").textContent = m ? "🤖 " + m.name : "";
    $("#setupModelHint").textContent = m ? m.about : "";
  };
  state.drawSetupModel = drawModel;
  $("#setupModel").onclick = () => openModels("For this new story. You can change it later in the story's ⋯ menu.", () => model,
    (k) => { model = k; localStorage.setItem("mos.model", k); drawModel(); });
  let length = localStorage.getItem("mos.length") || "short";
  const drawLengths = () => {
    const box = $("#lengthChips"); box.innerHTML = "";
    for (const [key, t] of Object.entries(LENGTHS)) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip" + (key === length ? " on" : ""); b.textContent = t.name;
      b.onclick = () => { length = key; drawLengths(); };
      box.appendChild(b);
    }
    $("#lengthHint").textContent = LENGTHS[length].hint;
  };
  state.resetSetup = (genre) => {
    worldEdited = false;
    look = "";
    pickTheme(THEMES[genre] ? genre : localStorage.getItem("mos.theme") || "romance");
    form.options.checked = localStorage.getItem("mos.suggest") === "on";  // free text by default
    drawTones(); drawLengths(); drawModel();
    const you = { me: true, name: localStorage.getItem("mos.name") || "", persona: localStorage.getItem("mos.about") || "" };
    castEditor($("#setupCast"), [you], false, undefined, {
      theme: () => theme,
      context: () => ({ genre: THEMES[theme].name, world: form.world.value, premise: form.premise.value, model,
        me: Object.values($("#setupCast").me()).filter(Boolean).join(", ") }),
    });
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(form));
    body.theme = theme;
    body.genre = THEMES[theme].name;
    body.free_text = !form.options.checked;
    Object.assign(body, { tone, length, look });
    if (model) body.model = model;
    localStorage.setItem("mos.tone", tone);
    localStorage.setItem("mos.length", length);
    body.cast = $("#setupCast").readCast();
    const pics = $("#setupCast").pendingPics();
    delete body.options;
    localStorage.setItem("mos.suggest", form.options.checked ? "on" : "off");
    localStorage.setItem("mos.name", $("#setupCast").me().name);
    localStorage.setItem("mos.about", $("#setupCast").me().persona);
    localStorage.setItem("mos.theme", theme);
    try {
      const story = await post("/api/stories", body);
      await sendPendingPics(story, pics);
      form.premise.value = "";
      await openStory(story.id);
    } catch (err) { oops(err); }
  };
}
// After a story is created (or characters saved): upload pictures chosen for people who had no id yet.
async function sendPendingPics(story, pics) {
  try {
    for (const p of pics) {
      const c = p.me ? player(story) : story.cast.find((x) => x.name.toLowerCase() === p.name.toLowerCase());
      if (c) await post(`/api/stories/${story.id}/pic`, { who: c.id, data: p.data });
    }
  } catch (e) { oops(e); }
}
function newStory(c) {
  stopWatching();
  state.story = null;
  show("setup");
  state.resetSetup(c && c.theme);
  if (c) $("#setupCast").addCharacter({ name: c.name, persona: c.persona, lib: c.mine ? c.id : "", libSrc: libSrc(c) });
  history.replaceState(null, "", "#new");
  if (!matchMedia("(pointer: coarse)").matches) $("#setupForm").premise.focus();  // no surprise keyboard on phones
}

// ---------------------------------------------------------------- story
async function openStory(id) {
  stopWatching();
  let story;
  try { story = await api("/api/stories/" + id + "?open=1"); } catch (e) { if (!(e instanceof LoginRequired)) goHome(); return; }
  state.story = story;
  history.replaceState(null, "", "#" + id);
  setTimeout(pollStatus, 500);  // opening a story wakes the narrator: show it loading
  applyTheme(story.setup.theme, story.setup.look);
  show("story");
  renderStory();
  refreshPicsSoon();
  scrollToLatest();
  const t = story.turns;
  if (story.job) reattach();  // still being written
  else if (!t.length || t[t.length - 1].role === "user") runTurn("/turn", {}); // opening / unfinished scene
  refreshLists();
}

function renderStory() {
  const s = state.story;
  $("#storyTitle").textContent = s.title;
  const log = $("#log");
  log.innerHTML = "";
  s.turns.forEach((t, i) => log.appendChild(t.role === "user" ? herEl(t, i) : sceneEl(t, i)));
  renderFaces();
  markSeen(s);
  renderChoices();
}
function keepScroll(fn) { const y = window.scrollY; fn(); window.scrollTo(0, y); }

// What she wrote: an action, a piece of the story, or nothing (she let it go on).
function herEl(t, i) {
  const s = state.story, me = playedBy(s, t), d = document.createElement("div");
  d.className = "action" + (t.kind && t.kind !== "do" ? " " + t.kind : "");
  if (t.kind === "go") d.textContent = "The story goes on";
  else if (t.kind === "story") d.innerHTML = md(t.text);
  else { d.textContent = t.text; d.prepend(storyFace(s, me.id, me.name, "tiny")); }
  if (i && playedBy(s, s.turns[i - 1]).id !== me.id) d.dataset.now = `🎭 From here you are ${me.name}`;
  if (t.kind === "go") return d;
  const b = iconBtn("✎", "Edit what I wrote", () => editTurn(d, i));
  b.classList.add("edit-mine");
  if (t.kind === "story") d.prepend(b); else d.appendChild(b);
  return d;
}
function sceneEl(t, i) {
  const d = document.createElement("div");
  d.className = "scene";
  fillScene(d, t, i);
  return d;
}
function fillScene(d, t, i) {
  d.dataset.i = i;
  d.innerHTML = md(t.narration);
  markSpeakers(d, state.story, i);
  addTools(d, t, i);
}
// Under every scene: its picture and the ⋯ tools. Under the newest one also its versions and ↻ Rewrite.
function addTools(scene, t, i) {
  scene.querySelectorAll(".scene-tools, .scene-pic").forEach((x) => x.remove());
  if (t.pic) scene.appendChild(scenePicEl(i));
  const bar = document.createElement("div");
  bar.className = "scene-tools";
  const add = (label, title, fn, cls = "") => {
    const b = iconBtn(label, title, fn);
    if (cls) b.classList.add(cls);
    bar.appendChild(b);
    return b;
  };
  if (i === state.story.turns.length - 1) {
    const n = (t.versions || []).length;
    if (n > 1) {
      const go = (step) => async () => showVersion(t.version + step);
      add("‹", "Earlier version", go(-1)).disabled = t.version === 0;
      bar.insertAdjacentHTML("beforeend", `<span class="ver" title="${esc(t.hint || "")}">${t.version + 1}/${n}</span>`);
      add("›", "Later version", go(1)).disabled = t.version === n - 1;
    }
    add("↻ Rewrite", "Write this scene differently", openRewrite);
  }
  if (state.canDraw || t.pic) {
    const p = add(t.pic ? "🖼 New picture" : "🖼 Picture this", "Draw this moment", () => drawScene(i, p), "pic-scene");
  }
  const more = document.createElement("span");
  more.className = "more hidden";
  more.append(iconBtn("✎ Edit", "Change the text of this scene", () => editTurn(scene, i)),
    iconBtn("⑂ What if…", "Try another direction from here, in a copy of the story", () => branch(i)),
    iconBtn("📋 Copy", "Copy this scene", () => copyText(plain(t.narration))));
  add("⋯", "More", async () => more.classList.toggle("hidden"));
  bar.appendChild(more);
  scene.appendChild(bar);
}
async function showVersion(v) {
  if (state.watcher) return;
  Object.assign(state.story, await post(`/api/stories/${state.story.id}/version`, { v }));
  keepScroll(renderStory);
}
// Change the text of a scene, or of something she wrote, right where it is.
function editTurn(el, i) {
  if (state.watcher) return toast("Wait until the narrator is done.");
  const t = state.story.turns[i], key = t.role === "user" ? "text" : "narration";
  const box = document.createElement("div");
  box.className = "edit-turn";
  const ta = document.createElement("textarea");
  ta.value = t[key];
  const fit = () => { ta.style.height = "auto"; ta.style.height = ta.scrollHeight + 4 + "px"; };
  ta.oninput = fit;
  const acts = document.createElement("div"); acts.className = "dlg-actions";
  const save = iconBtn("Save", "Save", async () => {
    if (ta.value.trim() !== t[key].trim()) {
      Object.assign(state.story, await post(`/api/stories/${state.story.id}/edit`, { i, text: ta.value }));
      toast("Changed. The story goes on from this text.");
    }
    keepScroll(renderStory);
  });
  save.className = "primary";
  acts.append(iconBtn("Cancel", "Cancel", async () => keepScroll(renderStory)), save);
  box.append(ta, acts);
  el.replaceWith(box);
  fit(); ta.focus({ preventScroll: true }); ta.setSelectionRange(0, 0);
}
// "What if": a copy of the story up to this scene.
async function branch(i) {
  const s = state.story;
  const title = prompt("What if… it went differently from here? This makes a copy of the story up to this scene. The original stays as it is.\n\nName the copy:",
    `${s.title.slice(0, 68)} (what if)`);
  if (title === null) return;
  const copy = await post(`/api/stories/${s.id}/branch`, { i, title });
  await openStory(copy.id);
  toast("This is the copy. The original is in ☰ Stories.");
}
const HINTS = ["Funnier", "More romantic", "More tension", "More dialogue", "Shorter", "More detail", "More true to their personality"];
function openRewrite() {
  if (state.watcher || !state.story.turns.length) return;
  const box = $("#hintChips"), text = $("#hintText");
  box.innerHTML = ""; text.value = "";
  for (const h of HINTS) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.textContent = h;
    b.onclick = () => { text.value = text.value.trim() ? `${text.value.trim().replace(/[.,]$/, "")}, ${h.toLowerCase()}` : h; };
    box.appendChild(b);
  }
  $("#rewriteDlg").showModal(); text.blur();
}

// A drawn picture of a scene: tap to see it full size, ✕ to remove.
function scenePicEl(i) {
  const s = state.story, t = s.turns[i];
  const fig = document.createElement("figure");
  fig.className = "scene-pic";
  const src = picUrl(s.id, t.pic.key, t.pic);
  fig.innerHTML = `<a href="${src}" target="_blank" rel="noopener"><img alt="A picture of this scene" loading="lazy" src="${src}"></a>
    <button type="button" class="pic-x" aria-label="Remove picture" title="Remove picture">✕</button>`;
  fig.querySelector(".pic-x").onclick = async () => {
    if (!confirm("Remove this picture?")) return;
    try {
      await post(`/api/stories/${s.id}/scenepic`, { i, remove: true });
      delete t.pic; fig.remove();
      const p = document.querySelector(`#log .scene[data-i="${i}"] .pic-scene`);
      if (p) p.textContent = "🖼 Picture this";
    } catch (e) { oops(e); }
  };
  return fig;
}
async function drawScene(i, btn) {
  const sid = state.story.id;
  btn.disabled = true; btn.textContent = "🖼 Drawing… (about 20 s)";
  try {
    const r = await post(`/api/stories/${sid}/scenepic`, { i });
    if (!state.story || state.story.id !== sid || !state.story.turns[i]) return;
    state.story.turns[i].pic = r.pic;
    const el = document.querySelector(`#log .scene[data-i="${i}"]`);  // the page may have been redrawn meanwhile
    if (el) {
      const old = el.querySelector(".scene-pic"); if (old) old.remove();
      const fig = scenePicEl(i);
      el.querySelector(".scene-tools").before(fig);
      fig.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
    btn.textContent = "🖼 New picture";
  } catch (e) {
    oops(e);
    btn.textContent = state.story.turns[i] && state.story.turns[i].pic ? "🖼 New picture" : "🖼 Picture this";
  } finally { btn.disabled = false; }
}

// A scene of this story is being written: show it as it comes. When it replaces a scene, the old one makes room.
function reattach() {
  if (state.story.rewriting) hideLastScene();
  watch(fetch(`/api/stories/${state.story.id}/stream`), undefined, true);
}
function hideLastScene() {
  const last = $("#log").lastElementChild;
  if (last && last.classList.contains("scene")) last.remove();
}

// Bring the start of the newest scene (and the choice that led to it) to the top of the screen.
function scrollToLatest() {
  const items = $("#log").children;
  if (!items.length) return;
  let el = items[items.length - 1];
  if (el.previousElementSibling && el.previousElementSibling.classList.contains("action")) el = el.previousElementSibling;
  el.scrollIntoView({ block: "start" });
}

// Choices are plain text (long-press to select / copy / translate). Only the ➤ button picks one.
function renderChoices() {
  const box = $("#choices");
  box.innerHTML = "";
  const t = state.story.turns;
  const last = t[t.length - 1];
  const hasScene = last && last.role === "narrator";
  const free = !!state.story.free_text, opts = hasScene ? (last.choices || []) : [];
  $("#choiceTools").classList.toggle("hidden", !hasScene || !opts.length);
  $("#modeBtn").textContent = free ? "☷ Suggested actions: off" : "☷ Suggested actions: on";
  $("#toneBtn").classList.toggle("hidden", !themeOf(state.story.setup.theme).tones);
  $("#toneBtn").textContent = "🎭 Tone: " + (TONES[state.story.setup.tone] || TONES.soft).name;
  showModelChoices();
  $("#lengthBtn").textContent = "¶ Scenes: " + (LENGTHS[state.story.setup.length] || LENGTHS.short).name.toLowerCase();
  renderPlanned();
  $("#otherBtn").textContent = opts.length ? "↻ Other options" : "💡 Suggest options";
  drawMode();
  $("#moreChoices").classList.toggle("hidden", !hasScene);
  if (!hasScene) {
    // Scene missing (stopped or failed): offer to write it.
    box.appendChild(choiceCard("↻", "Continue the story", () => runTurn("/turn", {})));
    return;
  }
  (last.choices || []).forEach((c, i) => box.appendChild(choiceCard(String(i + 1), c, () => choose(c))));
}
function choiceCard(num, text, onPick) {
  const d = document.createElement("div");
  d.className = "choice";
  // Numbered options get class "n" so a genre can show its own numerals (I, II / 01, 02 / №1).
  d.innerHTML = `<b class="num${/^\d+$/.test(num) ? " n" : ""}">${esc(num)}</b><span class="ctext">${esc(text)}</span>`;
  const pick = document.createElement("button");
  pick.className = "pick"; pick.textContent = "➤"; pick.setAttribute("aria-label", "Choose: " + text);
  pick.onclick = onPick;
  d.appendChild(pick);
  return d;
}

function setBusy(busy) {
  document.querySelectorAll(".pick, #customForm button, #customInput, #retryBtn, #undoBtn, #moreChoices button, .scene-tools button, .edit-mine").forEach((el) => (el.disabled = busy));
  $("#stopBtn").classList.toggle("hidden", !busy);
  $("#controls").classList.toggle("busy", busy);
}

// Her turn. kind: "do" (what she does or says), "story" (she writes the story herself) or "go" (it just goes on).
function choose(text, kind = "do") {
  if (state.watcher) return;
  const turn = { role: "user", text, kind }, i = state.story.turns.length;
  state.story.turns.push(turn);
  $("#log").appendChild(herEl(turn, i));
  const last = document.querySelector(`#log .scene[data-i="${i - 1}"]`);  // no longer the newest: no versions or ↻
  if (last) addTools(last, state.story.turns[i - 1], i - 1);
  document.activeElement.blur();  // close the phone keyboard
  runTurn("/turn", { action: text, kind });
}

// The box she writes in: as her character, or as the author.
const MODES = {
  do: { other: "✒ Write the story", next: "story", title: "Write what happens in the story, instead of only what you do or say",
    hint: (me) => `${me ? me + ", what" : "What"} do you do or say?` },
  story: { other: "🗣 Write what I do", next: "do", title: "Go back to writing what you do or say",
    hint: () => "Write what happens next, to anyone. For example: That night a storm cuts the power, and someone knocks on my door." },
};
function drawMode() {
  const m = MODES[state.mode = state.mode || "do"];
  $("#kindBtn").textContent = m.other;
  $("#kindBtn").title = m.title;
  $("#customInput").placeholder = m.hint(player(state.story).name);
  $("#customForm").classList.toggle("author", state.mode === "story");
  fitInput();
}
function fitInput() {
  const ta = $("#customInput");
  ta.style.height = "auto";
  ta.style.height = Math.min(260, Math.max(state.mode === "story" ? 110 : 48, ta.value ? ta.scrollHeight + 2 : 0)) + "px";
}

function runTurn(endpoint, body) {
  state.sent = body.action || "";  // put back in the box if there isn't enough energy
  const ctrl = new AbortController();
  const req = fetch(`/api/stories/${state.story.id}${endpoint}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctrl.signal,
  });
  watch(req, ctrl);
}

// Disconnect from the live scene. The server keeps writing it in the background.
function stopWatching() {
  if (state.watcher) { state.watcher.ctrl.abort(); state.watcher = null; }
}

// resume: re-attaching to a scene already being written, so show what exists at once.
async function watch(request, ctrl = new AbortController(), resume = false) {
  stopWatching();
  const sid = state.story.id;
  const me = { sid, ctrl };
  state.watcher = me;
  const live = () => state.watcher === me && state.story && state.story.id === sid;
  setBusy(true);
  const scene = document.createElement("div");
  scene.className = "scene cursor";
  $("#log").appendChild(scene);
  // Show where the new scene starts; it then grows downward at her own reading pace.
  const anchor = scene.previousElementSibling && scene.previousElementSibling.classList.contains("action") ? scene.previousElementSibling : scene;
  if (anchor.getBoundingClientRect().top > window.innerHeight * 0.5) anchor.scrollIntoView({ block: "start", behavior: "smooth" });
  let raw = "", outcome = null, ended = false;
  // Typewriter: reveal the streamed text word by word at a steady pace, speeding up if far behind.
  let shown = 0, typed = null;
  const typer = setInterval(() => {
    const vis = visibleNarration(raw);
    if (shown < vis.length) {
      const rest = vis.slice(shown);
      const lead = rest.match(/^\s*/)[0].length;
      const words = rest.slice(lead).match(ended ? /\S+\s*/g : /\S+\s+/g) || [];  // only whole words while streaming
      const n = Math.min(words.length, Math.max(1, Math.ceil(words.length / 25)));
      if (n) {
        shown += lead + words.slice(0, n).join("").length;
        scene.innerHTML = md(vis.slice(0, shown));
      }
    }
    if (typed && (!live() || shown >= visibleNarration(raw).length)) typed();
  }, 55);
  try {
    const r = await request;
    if (r.status === 401) { showLogin(); return; }
    if (r.status === 402) {  // not enough energy: nothing was kept
      outOfEnergy(await r.json().catch(() => ({})));
      scene.remove();
      if (state.sent && !$("#customInput").value) { $("#customInput").value = state.sent; fitInput(); }
      return;
    }
    if (r.status === 409) { if (live()) { scene.remove(); watch(fetch(`/api/stories/${sid}/stream`), undefined, true); } return; }  // already being written
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      if (e.off) {  // switched off: what she wrote stays in the box
        showOff(e.off); scene.remove();
        if (state.sent && !$("#customInput").value) { $("#customInput").value = state.sent; fitInput(); }
      }
      throw new Error(e.error || r.statusText);
    }
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done || !live()) break;
      buf += dec.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        const line = buf.slice(0, idx); buf = buf.slice(idx + 2);
        if (!line.startsWith("data: ")) continue;
        const ev = JSON.parse(line.slice(6));
        if (ev.type === "token") {
          raw += ev.text;
        } else if (ev.type === "status") {
          scene.insertAdjacentHTML("beforeend", `<p class="note">${esc(ev.text)}</p>`);
        } else if (ev.type === "done") {
          if (ev.rewritten) state.story.turns.pop();
          state.story.turns.push(ev.turn); state.story.events = ev.events || []; outcome = "done"; refreshPicsSoon();
          if (ev.happened) toast("📅 " + ev.happened);
        } else if (ev.type === "stopped") {
          outcome = "stopped";
        } else if (ev.type === "error") {
          throw new Error(ev.text);
        }
      }
      if (resume) {  // the first burst replays what was already written: show it without typing
        resume = false;
        shown = visibleNarration(raw).length;
        if (shown) scene.innerHTML = md(visibleNarration(raw));
      }
    }
    ended = true;
    if (!live()) return;
    if (outcome === "done") {
      await new Promise((res) => { typed = res; });  // let the typewriter finish first
      if (!live()) return;
      // Finish in place (no re-render, so the page doesn't jump while she reads).
      scene.classList.remove("cursor");
      fillScene(scene, state.story.turns[state.story.turns.length - 1], state.story.turns.length - 1);
      markSeen(state.story);
      renderChoices();
      return;
    }
    if (outcome === "stopped") { scene.classList.remove("cursor"); scene.insertAdjacentHTML("beforeend", '<p class="note">Stopped.</p>'); }
    else { setTimeout(() => resumeIfNeeded(sid), 1500); throw new Error("Connection lost. Reconnecting…"); }
  } catch (e) {
    if (e.name === "AbortError" || !live()) return;
    scene.classList.remove("cursor");
    scene.insertAdjacentHTML("beforeend", `<p class="err">⚠ ${esc(e.message)}</p>`);
  } finally {
    clearInterval(typer);
    if (live()) {
      state.watcher = null;
      setBusy(false);
      if (outcome !== "done") {
        // Reload what the server saved so Retry / Continue work cleanly.
        try {
          state.story = await api("/api/stories/" + sid);
          const t = state.story.turns;
          if (!state.story.job && t.length && t[t.length - 1].role === "narrator") {  // a rewrite was stopped or failed: the old scene is back
            renderStory(); if (outcome === "stopped") toast("The scene is as it was.");
          }
          else renderChoices();
        } catch {}
      }
    }
    refreshLists();
    refreshEnergy();
  }
}

// ---------------------------------------------------------------- planned events
const TIMING = [
  ["next", 0, "Next scene", "It happens in the very next scene."],
  ["in", 3, "In about 3 scenes", "It happens by itself, about 3 scenes from now."],
  ["in", 8, "In about 8 scenes", "It happens by itself, about 8 scenes from now."],
  ["in", 20, "Much later", "It happens by itself, about 20 scenes from now."],
  ["when", 0, "When…", "Say when. It happens as soon as that is true in the story."],
];
const sceneCount = (s) => s.turns.filter((t) => t.role === "narrator").length;
const planned = (s) => (s.events || []).filter((e) => e.status === "planned");
function renderPlanned() {
  const n = planned(state.story).length;
  $("#planEventBtn").textContent = n ? `📅 Planned: ${n}` : "📅 Plan an event";
}
function whenText(e) {
  if (e.ready || e.timing === "next") return "in the next scene";
  if (e.timing === "when") return `when ${e.when.replace(/^when\s+/i, "")}`;
  const left = e.n - (sceneCount(state.story) - (e.base || 0));
  return left <= 0 ? "in the next scene" : left === 1 ? "in about 1 more scene" : `in about ${left} more scenes`;
}
async function storyOp(path, body) {
  const s = await post(`/api/stories/${state.story.id}/${path}`, body);
  if (state.story && state.story.id === s.id) Object.assign(state.story, { events: s.events, facts: s.facts, memories: s.memories, blocks: s.blocks });
  return s;
}
function iconBtn(label, title, fn) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "ghost small"; b.textContent = label; b.title = title; b.setAttribute("aria-label", title);
  b.onclick = async () => { try { await fn(b); } catch (e) { oops(e); } };
  return b;
}
function initEvents() {
  let pick = 0, editing = null;
  const drawWhen = () => {
    const box = $("#eventWhen"); box.innerHTML = "";
    TIMING.forEach(([, , label], i) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip" + (i === pick ? " on" : ""); b.textContent = label;
      b.onclick = () => { pick = i; drawWhen(); if (TIMING[i][0] === "when") $("#eventCond").focus(); };
      box.appendChild(b);
    });
    $("#eventCond").classList.toggle("hidden", TIMING[pick][0] !== "when");
    $("#eventHint").textContent = TIMING[pick][3];
    $("#eventAdd").textContent = editing ? "Save event" : "Add to the plan";
    $("#eventCancel").classList.toggle("hidden", !editing);
  };
  const reset = () => { editing = null; pick = 0; $("#eventText").value = ""; $("#eventCond").value = ""; drawWhen(); };
  const drawList = () => {
    const box = $("#eventList"); box.innerHTML = "";
    const all = state.story.events || [];
    for (const [title, list] of [["Coming up", planned(state.story)], ["Already happened", all.filter((e) => e.status === "done").reverse()]]) {
      if (!list.length) continue;
      box.insertAdjacentHTML("beforeend", `<div class="step">${title}</div>`);
      for (const e of list) {
        const row = document.createElement("div");
        row.className = "mem-item" + (e.status === "done" ? " done" : "");
        row.innerHTML = `<div class="mem-text">${esc(e.text)}${e.status === "done" ? "" : `<small>${esc(whenText(e))}</small>`}</div>`;
        const acts = document.createElement("div"); acts.className = "mem-acts";
        if (e.status === "planned") {
          if (whenText(e) !== "in the next scene") acts.appendChild(iconBtn("▶", "Make it happen in the next scene", async () => { await storyOp("events", { op: "now", id: e.id }); drawList(); }));
          acts.appendChild(iconBtn("✎", "Edit", async () => {
            editing = e.id; $("#eventText").value = e.text; $("#eventCond").value = e.when || "";
            pick = Math.max(0, TIMING.findIndex(([t, n]) => t === e.timing && (t !== "in" || n === e.n)));
            drawWhen(); $("#eventText").focus();
          }));
        }
        acts.appendChild(iconBtn("✕", "Remove", async () => { await storyOp("events", { op: "delete", id: e.id }); if (editing === e.id) reset(); drawList(); }));
        row.appendChild(acts); box.appendChild(row);
      }
    }
  };
  $("#eventCancel").onclick = reset;
  $("#eventCond").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); $("#eventAdd").click(); } };
  $("#eventAdd").onclick = async () => {
    const [timing, n] = TIMING[pick], when = $("#eventCond").value;
    try {
      await storyOp("events", { op: editing ? "edit" : "add", id: editing || undefined, text: $("#eventText").value, timing, n: n || 3, when });
      toast(editing ? "Saved." : "Planned ✓"); reset(); drawList();
    } catch (e) { oops(e); }
  };
  const open = async () => {
    try { state.story.events = (await api("/api/stories/" + state.story.id)).events; } catch (e) { oops(e); return; }
    reset(); drawList(); $("#eventsDlg").showModal(); $("#eventText").blur();
  };
  $("#eventsBtn").onclick = open;
  $("#planEventBtn").onclick = open;
  $("#eventsDlg").addEventListener("close", () => state.story && renderPlanned());
}

// ---------------------------------------------------------------- memory
function initMemory() {
  const item = (kind, m) => {
    const row = document.createElement("div");
    row.className = "mem-item" + (m.pin ? " pinned" : "");
    const text = document.createElement("div"); text.className = "mem-text"; text.textContent = m.text;
    const acts = document.createElement("div"); acts.className = "mem-acts";
    const op = async (body) => { await storyOp("memory", Object.assign({ kind, id: m.id }, body)); draw(); };
    if (kind !== "block") acts.appendChild(iconBtn("📌", m.pin ? "Unpin" : "Always keep in mind", () => op({ op: "pin" })));
    acts.appendChild(iconBtn("✎", "Correct", async () => {
      const ta = document.createElement("textarea"); ta.value = m.text; ta.rows = Math.max(2, Math.ceil(m.text.length / 45));
      text.replaceWith(ta); ta.focus(); acts.innerHTML = "";
      acts.append(iconBtn("✓", "Save", () => op({ op: "edit", text: ta.value })), iconBtn("↶", "Cancel", async () => draw()));
    }));
    acts.appendChild(iconBtn("✕", "Forget this", async () => { if (confirm("Forget this?")) await op({ op: "delete" }); }));
    row.append(text, acts);
    return row;
  };
  const draw = () => {
    const s = state.story, box = $("#memoryLists"), top = box.scrollTop; box.innerHTML = "";
    const upto = Math.max(0, ...(s.blocks || []).map((b) => b.to));
    const mems = (s.memories || []).filter((m) => m.text);
    const groups = [["True now", "fact", [...(s.facts || [])].sort((a, b) => !!b.pin - !!a.pin), true],
      ["The story so far", "block", s.blocks || [], true],
      ["Recent events", "memory", mems.filter((m) => m.from >= upto).reverse(), true],
      ["Older moments", "memory", mems.filter((m) => m.from < upto).reverse(), false]];
    for (const [title, kind, list, open] of groups) {
      if (!list.length) continue;
      const d = document.createElement("details"); d.open = open;
      d.innerHTML = `<summary>${title} (${list.length})</summary>`;
      list.forEach((m) => d.appendChild(item(kind, m)));
      box.appendChild(d);
    }
    if (!box.children.length) box.innerHTML = '<p class="hint">Nothing yet. It starts after the first few scenes.</p>';
    box.scrollTop = top;
  };
  $("#memoryBtn").onclick = async () => {
    try { Object.assign(state.story, await api("/api/stories/" + state.story.id)); } catch (e) { oops(e); return; }
    $("#factText").value = ""; $("#notesText").value = state.story.notes || "";
    draw(); $("#memoryDlg").showModal(); $("#factText").blur();
  };
  const add = async () => {
    if (!$("#factText").value.trim()) return;
    try { await storyOp("memory", { op: "add", kind: "fact", text: $("#factText").value }); $("#factText").value = ""; draw(); }
    catch (e) { oops(e); }
  };
  $("#factAdd").onclick = add;
  $("#factText").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } };
  onDialogSave("#memoryDlg", async () => {
    try {
      const s = await changeStory({ notes: $("#notesText").value });
      state.story.notes = s.notes; toast("Saved.");
    } catch (e) { oops(e); }
  });
}

// ---------------------------------------------------------------- looks
// Pick a look and see it at once. auto: {look, why}, what "Automatic" gives here. now() -> the choice, "" for automatic. pick(key) applies it.
function openLooks(hint, auto, now, pick) {
  $("#lookHint").textContent = hint;
  const draw = () => {
    $("#looks").innerHTML = "";
    for (const [key, name] of [["", "Automatic"], ...Object.entries(LOOKS)]) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "look" + (key === now() ? " on" : "");
      b.dataset.theme = key || auto.look;
      b.setAttribute("aria-pressed", key === now());
      b.innerHTML = `<b>${name}</b><span>${key ? "“Come in,” they say." : auto.why}</span>`;
      b.onclick = async () => { try { await pick(key); draw(); } catch (e) { oops(e); } };
      $("#looks").appendChild(b);
    }
  };
  draw();
  $("#lookDlg").showModal();
}
const autoLook = (genre) => ({ look: lookFor(genre), why: localStorage.getItem("mos.look") ? "Your look for everything" : "Follows the genre" });
// Which model narrates: chosen per story. Only one is on the GPU at a time, so changing takes a moment.
const modelName = (key) => (state.models.find((m) => m.key === key) || {}).name || key || "";
const defaultModel = () => (state.models.find((m) => m.default) || state.models[0] || {}).key;
function showModelChoices() {
  const many = (state.models || []).length > 1;
  $("#modelRow").classList.toggle("hidden", !many);
  $("#modelBtn").classList.toggle("hidden", !many);
  if (state.drawSetupModel) state.drawSetupModel();
  if (state.story) $("#modelBtn").textContent = "🤖 Narrator: " + modelName(state.story.setup.model || defaultModel());
}
function openModels(hint, now, pick) {
  $("#modelHint").textContent = hint;
  const draw = () => {
    const list = $("#modelList"); list.innerHTML = "";
    for (const m of state.models) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "model" + (m.key === now() ? " on" : "");
      b.setAttribute("aria-pressed", m.key === now());
      const tags = [...(m.expect || [])];
      b.innerHTML = "<b></b><p></p><div class=\"tags\"></div>";
      b.querySelector("b").textContent = m.name;
      b.querySelector("p").textContent = m.about || "";
      for (const t of tags) { const s = document.createElement("span"); s.textContent = t; b.querySelector(".tags").appendChild(s); }
      const awake = document.createElement("span");
      awake.className = m.key === state.loadedModel ? "awake" : "";
      awake.textContent = m.key === state.loadedModel ? "● Awake now" : "Wakes up in ~10 s";
      b.querySelector(".tags").appendChild(awake);
      b.onclick = async () => { try { await pick(m.key); draw(); } catch (e) { oops(e); } };
      list.appendChild(b);
    }
  };
  draw();
  $("#modelDlg").showModal();
}
function initModels() {
  $("#modelBtn").onclick = () => {
    const s = state.story;
    openModels("For this story, from the next scene. Everything it wrote so far stays as it is.", () => s.setup.model || defaultModel(), async (k) => {
      s.setup = (await changeStory({ model: k })).setup;
      showModelChoices();
    });
  };
}

function initLooks() {
  $("#homeLook").onclick = () => openLooks("For every page and story on this device, except stories with a look of their own (⋯ → 🎨 Look).", { look: "romance", why: "Follows the genre" },
    () => localStorage.getItem("mos.look") || "",
    (k) => { if (k) localStorage.setItem("mos.look", k); else localStorage.removeItem("mos.look"); applyTheme("romance"); refreshLists(); });
  $("#lookBtn").onclick = () => {
    const s = state.story;
    openLooks("Only for this story. To change the look everywhere, use 🎨 Look on the home page.", autoLook(s.setup.theme), () => s.setup.look || "",
      async (k) => {
        s.setup.look = (await post(`/api/stories/${s.id}/update`, { look: k })).setup.look;
        applyTheme(s.setup.theme, s.setup.look);
      });
  };
}

// ---------------------------------------------------------------- menu actions
function initStoryUI() {
  $("#customForm").onsubmit = (e) => {
    e.preventDefault();
    const v = $("#customInput").value.trim(), kind = state.mode;
    if (!v) return;
    $("#customInput").value = "";
    state.mode = "do";
    choose(v, kind);
  };
  $("#customInput").oninput = fitInput;
  $("#customInput").onkeydown = (e) => {  // Enter sends; while writing the story itself it starts a new line
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && (state.mode === "do" || e.ctrlKey || e.metaKey)) { e.preventDefault(); $("#customForm").requestSubmit(); }
  };
  $("#kindBtn").onclick = () => { state.mode = MODES[state.mode].next; drawMode(); $("#customInput").focus(); };
  $("#goBtn").onclick = () => choose("", "go");
  $("#copyChoicesBtn").onclick = () => {
    const last = state.story.turns[state.story.turns.length - 1];
    copyText((last.choices || []).map((c, i) => `${i + 1}. ${c}`).join("\n"));
  };
  $("#otherBtn").onclick = async () => {
    if (state.watcher) return;
    const btn = $("#otherBtn"); btn.disabled = true; btn.textContent = "↻ Thinking…";
    try {
      const r = await post(`/api/stories/${state.story.id}/choices`);
      state.story.turns[state.story.turns.length - 1].choices = r.choices;
      renderChoices();
    } catch (e) { oops(e); }
    finally { btn.disabled = false; renderChoices(); }
  };
  $("#modeBtn").onclick = async () => {
    const free = !state.story.free_text;
    try {
      const s = await changeStory({ free_text: free });
      state.story.free_text = s.free_text;
      renderChoices();
      toast(free ? "Suggestions off: write what you do. Tap 💡 if you want ideas." : "Suggested actions on, from the next scene.");
    } catch (e) { oops(e); }
  };
  // Tone and scene length: each tap moves to the next one.
  const cycle = (btn, key, choices, say) => {
    $(btn).onclick = async () => {
      const keys = Object.keys(choices);
      const next = keys[(keys.indexOf(state.story.setup[key]) + 1) % keys.length];
      try {
        state.story.setup = (await changeStory({ [key]: next })).setup;
        renderChoices();
        toast(say(choices[next]));
      } catch (e) { oops(e); }
    };
  };
  cycle("#toneBtn", "tone", TONES, (t) => `Tone: ${t.name}, from the next scene. ${t.hint}`);
  cycle("#lengthBtn", "length", LENGTHS, (t) => `${t.name} scenes, from the next one. ${t.hint}`);
  initEvents();
  initMemory();
  initLooks();
  initModels();
  $("#exportBtn").onclick = () => {
    const s = state.story;
    const lines = [s.title, "=".repeat(Math.min(60, s.title.length)), ""];
    s.turns.forEach((t) => {
      if (t.kind === "go") return;
      lines.push(t.role !== "user" ? plain(t.narration) + "\n" : t.kind === "story" ? t.text + "\n" : `> You: ${t.text}\n`);
    });
    const last = s.turns[s.turns.length - 1];
    if (last && last.choices && last.choices.length) lines.push("Options:", ...last.choices.map((c, i) => `${i + 1}. ${c}`));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }));
    a.download = s.title.replace(/[^\w\- ]+/g, "").trim().slice(0, 60) + ".txt";
    document.body.appendChild(a); a.click(); a.remove();
  };
  // Phones pause pages in the background: when she comes back, pick up where the story is.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && state.story) resumeIfNeeded(state.story.id); });
  $("#stopBtn").onclick = () => state.story && post(`/api/stories/${state.story.id}/stop`);
  $("#menuBtn").onclick = (e) => { e.stopPropagation(); $("#menu").classList.toggle("hidden"); };
  document.addEventListener("click", () => $("#menu").classList.add("hidden"));
  $("#drawerBtn").onclick = openDrawer;
  $("#drawerClose").onclick = closeDrawer;
  $("#drawerShade").onclick = closeDrawer;
  $("#retryBtn").onclick = openRewrite;
  onDialogSave("#rewriteDlg", () => {
    if (state.watcher) return;
    hideLastScene();
    runTurn("/retry", { hint: $("#hintText").value });
  });
  $("#hintText").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); $("#rewriteDlg button[value=save]").click(); } };
  $("#undoBtn").onclick = async () => {
    if (state.watcher) return;
    if (state.story.turns.length <= 1) return alert("Nothing to undo yet.");
    try { state.story = await post(`/api/stories/${state.story.id}/undo`); }
    catch (e) { oops(e); return; }
    renderStory();
    scrollToLatest();
  };
  const sizes = ["small", "medium", "large"];
  const applySize = () => { document.body.dataset.text = localStorage.getItem("mos.text") || "medium"; };
  applySize();
  $("#sizeBtn").onclick = () => {
    const cur = sizes.indexOf(document.body.dataset.text);
    localStorage.setItem("mos.text", sizes[(cur + 1) % sizes.length]);
    applySize();
  };
  const openCast = async () => {
    $("#menu").classList.add("hidden");
    const s = await api("/api/stories/" + state.story.id);  // details are learned in the background
    Object.assign(state.story, { cast: s.cast, facts: s.facts });
    castEditor($("#castList"), s.cast, true, s.id,
      { me: s.me, theme: () => s.setup.theme || "romance", context: () => ({ sid: s.id, genre: s.setup.genre }) });
    $("#castDlg").showModal();
  };
  $("#castBtn").onclick = openCast;
  $("#facesBtn").onclick = openCast;
  onDialogSave("#castDlg", async () => {
    try {
      const pics = $("#castList").pendingPics();
      let s = await changeStory({ cast: $("#castList").readCast(), shown: state.story.cast.map((c) => c.id) });
      if (pics.length) { await sendPendingPics(s, pics); s = await api("/api/stories/" + state.story.id); }
      if (s.me !== state.story.me) {
        await openStory(s.id);
        toast(`From now on you play ${player(s).name}.`);
        return;
      }
      state.story.cast = s.cast; renderFaces(); drawMode();
      toast("Characters saved.");
    } catch (e) { oops(e); }
  });
  $("#renameBtn").onclick = async () => {
    const t = prompt("Story title:", state.story.title);
    if (!t) return;
    const s = await changeStory({ title: t });
    state.story.title = s.title;
    $("#storyTitle").textContent = s.title;
  };
  document.querySelectorAll("[data-go=home]").forEach((b) => (b.onclick = (e) => { e.preventDefault(); goHome(); }));
  document.querySelectorAll(".new-story").forEach((b) => (b.onclick = () => newStory()));
  $("#peopleBtn").onclick = openPeople;
  $("#cafeBtn").onclick = () => Cafe.open();
  $("#cafeMenuBtn").onclick = () => Cafe.open();
  $("#peopleNew").onclick = () => editCharacter({ theme: peopleView.pick }, { onSaved: drawPeople });
  document.addEventListener("keydown", (e) => {
    if (state.watcher || $("#story").classList.contains("hidden") || ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
    const n = parseInt(e.key, 10);
    const btns = document.querySelectorAll("#choices .pick");
    if (n >= 1 && n <= btns.length) btns[n - 1].click();
  });
  // Keep badges ("writing…", "new scene") fresh while she hops between stories.
  setInterval(() => { if (!document.hidden && $("#login").classList.contains("hidden")) refreshLists(); }, 4000);
}

async function resumeIfNeeded(sid) {
  if (state.watcher || !state.story || state.story.id !== sid) return;
  let fresh;
  try { fresh = await api("/api/stories/" + sid + "?open=1"); } catch { return; }
  if (!state.story || state.story.id !== sid || state.watcher) return;
  const sig = (s) => JSON.stringify([s.turns.length, (s.turns[s.turns.length - 1] || {}).narration]);
  const changed = sig(fresh) !== sig(state.story);
  if (!fresh.job && !changed) return;
  state.story = fresh;
  if (fresh.job) { renderStory(); reattach(); }
  else if (changed) { renderStory(); scrollToLatest(); }
}

// ---------------------------------------------------------------- energy ⚡
// Writing costs energy; walking (steps from her iPhone) earns it. One wallet, whatever device she plays on.
const energy = { v: null };
const COST_NAMES = {
  scene_short: "A short scene", scene_medium: "A medium scene", scene_long: "A long scene", rewrite: "↻ Rewrite a scene",
  options: "💡 Suggested options (also after every scene, when they're on)", picture: "🖼 Picture this", card: "✨ Write the card from my idea",
};
const num = (n) => Number(n).toLocaleString();
function inHours(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h ? `${h} h ${m} min` : `${Math.max(1, m)} min`;
}
async function refreshEnergy() {
  try { drawEnergy(await api("/api/energy")); } catch {}
}
function drawEnergy(v) {
  if (!v) return;
  energy.v = v;
  document.querySelectorAll(".energy-chip").forEach((el) => {
    el.classList.toggle("hidden", !v.on);
    if (!v.on) return;
    el.querySelector("b").textContent = num(v.total);
    el.classList.toggle("low", v.total > 0 && v.total <= 5);
    el.classList.toggle("empty", v.total === 0 && !v.plays_free);
  });
  $("#energyOut").classList.toggle("hidden", !v.on || v.plays_free || v.total > 0);
  if (v.on) $("#energyOut span").textContent = `Free energy refills in ${inHours(v.refill_in)}. A walk charges you up 🚶‍♀️`;
  if ($("#energyDlg").open) fillEnergyPanel();
}
function fillEnergyPanel() {
  const v = energy.v;
  if (!v || !v.on) return;
  $("#enTotal").textContent = num(v.total);
  $("#enAdmin").classList.toggle("hidden", !v.plays_free);
  // Free energy is spent first and comes back at midnight; what she earned by walking keeps.
  const used = Math.max(0, v.free_daily - v.free), soon = inHours(v.refill_in);
  $("#enFreeText").innerHTML = `🎁 Free today: <b>${v.free} of ${v.free_daily} left</b>` + (used ? ` · ${used} used` : "");
  $("#enFreeLeft").style.width = (v.free_daily ? (v.free / v.free_daily) * 100 : 0) + "%";
  $("#enFreeWhen").textContent = !used ? `Used first, before your walking energy. A new ${v.free_daily} every day.`
    : !v.free ? `You'll get ${v.free_daily} free ⚡ in ${soon}.` : `Back to ${v.free_daily} in ${soon}.`;
  $("#enSplit").innerHTML = `<b>${num(v.earned)} ⚡</b> earned by walking · never runs out`;
  $("#enStars").innerHTML = `<b>🌟 ${num(v.stars || 0)}</b> ${v.stars === 1 ? "star" : "stars"} · `
    + (v.star_today ? "today's star ✓" : v.today.steps >= v.star_steps ? "charge up to collect today's"
      : `a ${num(v.star_steps)}-step day brings one${v.today.steps ? ` (${num(v.star_steps - v.today.steps)} to go)` : ""}`);
  const usual = v.usual_steps, steps = v.today.steps, most = Math.max(v.star_steps * 1.15, usual * 1.6, steps);
  $("#enStarMark").style.left = (v.star_steps / most) * 100 + "%";
  $("#enStarMark").classList.toggle("got", !!v.star_today);
  $("#enWalkFill").style.width = (Math.min(steps, usual) / most) * 100 + "%";
  $("#enWalkMore").style.width = (Math.max(0, steps - usual) / most) * 100 + "%";
  $("#enWalkMark").style.left = (usual / most) * 100 + "%";
  $("#enWalkText").textContent = !steps ? `No steps counted yet today. After ${num(usual)} steps, every step counts double.`
    : steps >= usual ? `${num(steps)} steps: +${v.today.walk} ⚡. ${num(usual)} ✓ — now every step counts double!`
    : `${num(steps)} steps: +${v.today.walk} ⚡. After ${num(usual)} steps, every step counts double.`;
  const c = v.costs, oneScene = c.scene_short === c.scene_medium && c.scene_short === c.scene_long;
  const names = oneScene ? { scene_short: "A scene, any length", ...Object.fromEntries(Object.entries(COST_NAMES).filter(([k]) => !k.startsWith("scene_"))) } : COST_NAMES;
  const FREE_NAMES = { options: "💡 suggested options", picture: "🖼 Picture this", card: "✨ writing a card from an idea" };
  const free = Object.keys(FREE_NAMES).filter((k) => !v.costs[k]).map((k) => FREE_NAMES[k]);
  $("#enCosts").innerHTML = Object.entries(names).filter(([k]) => v.costs[k]).map(([k, name]) => `<div><span>${esc(name)}</span><b>${v.costs[k]} ⚡</b></div>`).join("")
    + `<p class="hint">Free: reading, editing, undo, ${free.map(esc).join(", ")}${free.length ? ", " : ""}⑂ What if, memory, planned events, characters and their portraits.</p>`;
  $("#enLog").innerHTML = v.log.length ? v.log.slice(0, 5).map((e) => `<div><time>${esc(timeAgo(e.t))}</time><span>${esc(e.what)}</span>`
    + `<b class="${e.n > 0 ? "plus" : "minus"}">${e.n > 0 ? "+" + e.n : e.n || ""}</b></div>`).join("") : '<p class="hint">Nothing yet.</p>';
  $("#enTest").classList.toggle("hidden", !v.admin);
  drawCharge();
}

// ⚡ Charge up runs her "Charge Energy" Shortcut with a one-time address to send her steps to. The link is ready before
// she taps, so iPhone opens Shortcuts straight from the tap.
const SHORTCUT = "Charge Energy";
const onIPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const charge = { at: 0 };
async function readyCharge() {
  if (!onIPhone || Date.now() - charge.at < 240000) return;
  try {
    const { code } = await post("/api/energy/charge");
    charge.at = Date.now();
    const url = `${location.origin}/api/energy/sync/${code}?steps=`;  // the Shortcut adds today's steps at the end
    $("#chargeBtn").href = `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT)}&input=text&text=${encodeURIComponent(url)}`;
  } catch (e) { oops(e); }
}
function drawCharge() {
  const b = $("#chargeBtn");
  b.classList.toggle("off", !onIPhone);
  b.setAttribute("aria-disabled", String(!onIPhone));
  if (!onIPhone) b.removeAttribute("href");
  $("#chargeHint").textContent = onIPhone ? "Opens Shortcuts for a second, then tap ◀ at the top left to come back."
    : "Charge up from your iPhone. Energy is shared, so it shows here too.";
  readyCharge();
}
async function openEnergy(why = "") {
  $("#enWhy").textContent = why;
  $("#enWhy").classList.toggle("hidden", !why);
  fillEnergyPanel();
  $("#enCafeBtn").classList.toggle("hidden", !$("#cafe").classList.contains("hidden"));
  if (!$("#energyDlg").open) $("#energyDlg").showModal();
  await refreshEnergy();
}
function outOfEnergy(data) {
  drawEnergy(data.energy);
  openEnergy(data.error || "Not enough energy.");
}
function walkedText(w) {
  if (!w.new_steps) return "No new steps since last time.";
  return w.n ? `+${w.n} ⚡ — ${num(w.new_steps)} new steps` : `${num(w.new_steps)} new steps — not a whole ⚡ yet`;
}
// 📅 My walks: her steps and energy, day by day.
const walks = { h: null, range: "week", pick: null };
const RANGES = { week: "7 days", month: "30 days", year: "Year" };
const dayDate = (key) => new Date(key + "T12:00:00");
const dayName = (key, opts = { weekday: "short", day: "numeric", month: "short" }) => dayDate(key).toLocaleDateString(undefined, opts);
function daysBack(n, from) {  // day keys, oldest first, ending with `from`
  const out = [], d = dayDate(from);
  for (let i = n - 1; i >= 0; i--) { const x = new Date(d); x.setDate(d.getDate() - i); out.push(x.toLocaleDateString("sv-SE")); }
  return out;
}
async function openWalks() {
  if (!$("#walksDlg").open) $("#walksDlg").showModal();
  try { walks.h = await api("/api/energy/history"); } catch (e) { oops(e); return; }
  drawWalks();
}
function walkBars() {
  const h = walks.h, byDay = Object.fromEntries(h.days.map((d) => [d.day, d]));
  if (walks.range !== "year") {
    return daysBack(walks.range === "week" ? 7 : 30, h.today).map((k) => {
      const d = byDay[k];
      return { key: k, steps: d && d.counted ? d.steps : null, day: d,
        label: walks.range === "week" ? dayName(k, { weekday: "narrow" }) : dayDate(k).getDate() };
    });
  }
  const keys = daysBack(52 * 7, h.today), bars = [];  // a year, as the average day of each week
  for (let w = 0; w < 52; w++) {
    const week = keys.slice(w * 7, w * 7 + 7).map((k) => byDay[k]).filter((d) => d && d.counted);
    const first = keys[w * 7], month = dayDate(first).getMonth();
    const newMonth = w === 0 || dayDate(keys[(w - 1) * 7]).getMonth() !== month;
    bars.push({ key: first, week: true, steps: week.length ? Math.round(week.reduce((a, d) => a + d.steps, 0) / week.length) : null,
      label: newMonth ? dayDate(first).toLocaleDateString(undefined, { month: "narrow" }) : "" });
  }
  return bars;
}
function drawWalks() {
  const h = walks.h;
  if (!h) return;
  $("#walkUsual").textContent = num(h.usual);
  const wk = h.week, change = wk.before ? Math.round(((wk.steps - wk.before) / wk.before) * 100) : null;
  const tile = (label, value, delta = "") => `<div class="stat"><span>${label}</span><b>${value}</b>${delta}</div>`;
  $("#walkTiles").innerHTML =
    tile("Steps, last 7 days", num(wk.steps), change == null ? "" : `<i class="${change >= 0 ? "up" : "down"}">${change >= 0 ? "▲ +" : "▼ "}${change}% vs the 7 before</i>`)
    + tile("⚡ from walking, 7 days", "+" + num(wk.walk))
    + tile(`Days in a row over ${num(h.usual)}`, h.streak ? "🔥 " + h.streak : "0")
    + tile("Best day", h.best ? num(h.best.steps) : "—", h.best ? `<i>${esc(dayName(h.best.day))}</i>` : "")
    + tile("⚡ from walking, ever", "+" + num(h.total_walk))
    + tile(`🌟 Stars: ${num(h.star_steps)}-step days`, num(h.stars_ever || 0));
  $("#walkRange").innerHTML = "";
  for (const [k, name] of Object.entries(RANGES)) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip" + (walks.range === k ? " on" : ""); b.textContent = name;
    b.onclick = () => { walks.range = k; walks.pick = null; drawWalks(); };
    $("#walkRange").appendChild(b);
  }
  drawWalkChart();
  $("#walkDays").innerHTML = h.days.length ? "" : '<p class="hint">No days yet. Tap ⚡ Charge up on your iPhone after a walk.</p>';
  for (const d of h.days) $("#walkDays").appendChild(walkDayEl(d, h));
}
function drawWalkChart() {
  const h = walks.h, bars = walkBars(), box = $("#walkChart");
  const W = Math.max(280, box.clientWidth || 500), H = 190, top = 14, bottom = 22, left = 40, right = 8;
  const most = Math.max(h.usual * 1.4, ...bars.map((b) => b.steps || 0));
  const step = most > 20000 ? 10000 : most > 10000 ? 5000 : 2500, max = Math.ceil(most / step) * step;
  const y = (v) => top + (H - top - bottom) * (1 - v / max), base = y(0);
  const band = (W - left - right) / bars.length, bw = Math.min(24, Math.max(3, band - 2));
  const tick = (v) => (v >= 10000 ? v / 1000 + "K" : num(v));
  let svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Steps per ${walks.range === "year" ? "week (average day)" : "day"}">`;
  for (let v = 0; v <= max; v += step) {
    svg += `<line class="grid" x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}"/>`;
    if (Math.abs(y(v) - y(h.usual)) > 12) svg += `<text class="axis" x="${left - 6}" y="${y(v) + 4}" text-anchor="end">${tick(v)}</text>`;
  }
  // A column: 4px rounded top, square at the baseline; the part beyond her usual steps on top, after a 2px gap.
  const col = (x, y1, y2, cls, round) => {
    const hgt = y2 - y1;
    if (hgt <= 0) return "";
    const r = round ? Math.min(4, hgt, bw / 2) : 0;
    return `<path class="${cls}" d="M${x},${y2} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + bw - r} Q${x + bw},${y1} ${x + bw},${y1 + r} V${y2} Z"/>`;
  };
  bars.forEach((b, i) => {
    const x = left + i * band + (band - bw) / 2, picked = walks.pick === b.key;
    svg += `<g class="bar${picked ? " picked" : ""}" data-i="${i}"><rect class="hit" x="${left + i * band}" y="${top}" width="${band}" height="${H - top - bottom + 4}"/>`;
    if (b.steps == null) svg += `<line class="none" x1="${x}" x2="${x + bw}" y1="${base - 1}" y2="${base - 1}"/>`;
    else {
      const extra = b.steps > h.usual;
      svg += col(x, y(Math.min(b.steps, h.usual)), base, "usual", !extra);
      if (extra) svg += col(x, y(b.steps), y(h.usual) - 2, "double", true);
      if (b.day && b.day.star && walks.range !== "year") svg += `<text class="star-mark" x="${x + bw / 2}" y="${y(b.steps) - 4}" text-anchor="middle">🌟</text>`;
    }
    svg += `</g>`;
    if (b.label !== "") svg += `<text class="axis" x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(String(b.label))}</text>`;
  });
  svg += `<line class="ref" x1="${left}" x2="${W - right}" y1="${y(h.usual)}" y2="${y(h.usual)}"/>`
    + `<text class="ref-label" x="${left - 6}" y="${y(h.usual) + 4}" text-anchor="end">${tick(h.usual)}</text></svg>`;
  box.innerHTML = svg;
  const show = (i) => {
    const b = bars[i];
    if (!b) return;
    walks.pick = b.key;
    box.querySelectorAll(".bar").forEach((g) => g.classList.toggle("picked", +g.dataset.i === i));
    const when = b.week ? `Week of ${dayName(b.key, { day: "numeric", month: "short" })}` : dayName(b.key);
    $("#walkPick").textContent = b.steps == null ? `${when}: no steps counted.`
      : b.week ? `${when}: ${num(b.steps)} steps on an average day.`
      : `${when}: ${num(b.steps)} steps, +${b.day.walk} ⚡` + (b.day.double ? ` (${b.day.usual} + ${b.day.double} double)` : "") + ".";
  };
  box.querySelectorAll(".bar").forEach((g) => { g.onclick = g.onmouseenter = () => show(+g.dataset.i); });
  const picked = bars.findIndex((b) => b.key === walks.pick);
  if (picked >= 0) show(picked);
  else $("#walkPick").textContent = "Tap a bar to see that " + (walks.range === "year" ? "week." : "day.");
}
function walkDayEl(d, h) {
  const el = document.createElement("details");
  el.className = "walk-day";
  const spent = [d.story && `${d.story} story`, d.cafe && `${d.cafe} café`].filter(Boolean).join(" · ") || "—";
  const earned = d.walk ? `+${d.walk}` + (d.double ? `<small> (${d.usual} + ${d.double} double)</small>` : "") : "—";
  el.innerHTML = `<summary><span class="wd-day">${esc(dayName(d.day))}${d.day === h.today ? " · today" : ""}</span>`
    + `<span class="wd-steps">${d.counted ? "🚶‍♀️ " + num(d.steps) : "—"}${d.star ? " 🌟" : ""}</span><span class="wd-earn">${earned} ⚡</span><span class="wd-spent">spent ${spent}</span></summary>`;
  const rows = d.charges.map((c) => `<div><time>${new Date(c.t * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time>`
    + `<span>${c.how === "test" ? "🔧 Test" : "📱 Charged up"}: ${num(c.steps)} steps so far</span><b>${c.n ? "+" + c.n : "0"}</b></div>`);
  if (d.gift) rows.push(`<div><time></time><span>🎁 Gifts</span><b>+${d.gift}</b></div>`);
  el.insertAdjacentHTML("beforeend", `<div class="energy-log">${rows.join("") || '<p class="hint">No charge-ups this day.</p>'}</div>`);
  return el;
}
// 📜 Energy history: every line kept, by day, with filters.
const enHist = { log: [], today: "", kind: "all", way: "all", find: "" };
const HIST_KINDS = { all: "All", story: "📖 Story", cafe: "☕ Café", walk: "🚶‍♀️ Walks", gift: "🎁 Gifts & stars", refund: "↩ Given back" };
const HIST_WAYS = { all: "Earned & spent", plus: "Earned", minus: "Spent" };
function histKindOf(e) {
  return e.kind === "star" ? "gift" : e.kind;
}
async function openEnergyHistory() {
  if (!$("#enHistDlg").open) $("#enHistDlg").showModal();
  try { Object.assign(enHist, await api("/api/energy/log")); } catch (e) { oops(e); return; }
  drawEnergyHistory();
}
function drawEnergyHistory() {
  const chips = (box, names, key) => {
    box.innerHTML = "";
    for (const [k, name] of Object.entries(names)) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip" + (enHist[key] === k ? " on" : ""); b.textContent = name;
      b.onclick = () => { enHist[key] = k; drawEnergyHistory(); };
      box.appendChild(b);
    }
  };
  chips($("#enHistKinds"), HIST_KINDS, "kind");
  chips($("#enHistWay"), HIST_WAYS, "way");
  const find = enHist.find.trim().toLowerCase();
  const rows = enHist.log.filter((e) => (enHist.kind === "all" || histKindOf(e) === enHist.kind || (e.kind === "refund" && e.of === enHist.kind))
    && (enHist.way === "all" || (enHist.way === "plus" ? e.n > 0 : e.n < 0))
    && (!find || e.what.toLowerCase().includes(find)));
  const earned = rows.reduce((a, e) => a + Math.max(0, e.n), 0), spent = rows.reduce((a, e) => a + Math.max(0, -e.n), 0);
  $("#enHistSum").textContent = rows.length ? `${num(rows.length)} ${rows.length === 1 ? "line" : "lines"} · +${num(earned)} ⚡ earned · −${num(spent)} ⚡ spent`
    : "";
  const clock = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const byDay = new Map();
  for (const e of rows) {
    const k = new Date(e.t * 1000).toLocaleDateString("sv-SE");
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(e);
  }
  let html = "";
  for (const [k, list] of byDay) {
    const plus = list.reduce((a, e) => a + Math.max(0, e.n), 0), minus = list.reduce((a, e) => a + Math.max(0, -e.n), 0);
    html += `<div class="eh-day"><span>${esc(dayName(k))}${k === enHist.today ? " · today" : ""}</span>`
      + `<span>${plus ? `<b class="plus">+${num(plus)}</b>` : ""}${plus && minus ? " · " : ""}${minus ? `<b class="minus">−${num(minus)}</b>` : ""}</span></div>`;
    html += `<div class="energy-log">` + list.map((e) => `<div><time>${esc(e.t0 && e.t0 !== e.t ? clock(e.t0) + "–" + clock(e.t) : clock(e.t))}</time>`
      + `<span>${esc(e.what)}</span><b class="${e.n > 0 ? "plus" : "minus"}">${e.n > 0 ? "+" + e.n : e.n || ""}</b></div>`).join("") + `</div>`;
  }
  $("#enHistList").innerHTML = html || `<p class="hint">${enHist.log.length ? "Nothing matches." : "Nothing yet."}</p>`;
}

let walkResize = null;
window.addEventListener("resize", () => { clearTimeout(walkResize); walkResize = setTimeout(() => { if ($("#walksDlg").open) drawWalkChart(); }, 150); });

function initEnergy() {
  document.querySelectorAll("[data-energy]").forEach((b) => (b.onclick = () => openEnergy()));
  $("#chargeBtn").onclick = (e) => {
    if (!onIPhone || !$("#chargeBtn").href) { e.preventDefault(); return; }
    charge.at = 0;  // used: make a fresh one for the next tap
    setTimeout(readyCharge, 1500);
  };
  $("#shortcutHelpBtn").onclick = () => {  // with a shared iCloud link in the settings, adding it is one tap
    const link = (energy.v && energy.v.shortcut_link) || "";
    $("#shortcutGet").classList.toggle("hidden", !link);
    if (link) $("#shortcutLink").href = link;
    $("#shortcutSteps").open = !link;
    $("#shortcutDlg").showModal();
  };
  $("#walksBtn").onclick = openWalks;
  $("#enAllBtn").onclick = openEnergyHistory;
  $("#enCafeBtn").onclick = () => { $("#energyDlg").close(); Cafe.open(); };
  $("#enHistFind").oninput = (e) => { enHist.find = e.target.value; drawEnergyHistory(); };
  $("#enLinkBtn").onclick = async () => {
    try {
      const { code } = await post("/api/energy/charge");
      const url = `${location.origin}/api/energy/sync/${code}?steps=`;
      $("#enLink").textContent = `Works once, for 5 minutes. Her iPhone adds today's steps at the end, like this (in PowerShell):\n\nInvoke-RestMethod "${url}8200"`;
      $("#enLink").classList.remove("hidden");
    } catch (e) { oops(e); }
  };
  $("#enTest").onclick = async (e) => {
    const b = e.target.closest("button[data-op]");
    if (!b) return;
    const op = b.dataset.op;
    if (op === "reset" && !confirm("Reset all energy, steps and history?")) return;
    if (op === "reset_cafe" && !confirm("Reset the café? Its name, cats and everything in it go.")) return;
    try {
      const v = await post("/api/energy/test", { op, n: +$("#enN").value || 0, steps: +$("#enSteps").value || 0, day: b.dataset.day });
      drawEnergy(v);
      if (v.walked) toast(walkedText(v.walked));
      if (op === "reset_cafe") { toast("The café is reset."); if (!$("#cafe").classList.contains("hidden")) Cafe.open(); }
    } catch (err) { oops(err); }
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    const before = energy.v && energy.v.total;
    refreshEnergy().then(() => {  // back from the Shortcut: show what it brought
      if (energy.v && before != null && energy.v.total > before) toast(`⚡ +${energy.v.total - before} — you have ${num(energy.v.total)} ⚡`);
    });
  });
}

// ---------------------------------------------------------------- boot
async function boot() {
  try { await api("/api/status"); } catch (e) { if (e instanceof LoginRequired) return; }
  pollStatus();
  refreshEnergy();
  setInterval(() => { if (!document.hidden) { pollStatus(); refreshEnergy(); } }, 60000);  // notice an image model loaded later
  const h = location.hash.slice(1);
  if (/^[a-f0-9]{32}$/.test(h)) openStory(h);
  else if (h === "characters") openPeople();
  else if (h === "cafe") Cafe.open();
  else goHome();
}
initLogin();
initSetup();
initStoryUI();
initEnergy();
initNarratorSwitch();
Cafe.init();
boot();
