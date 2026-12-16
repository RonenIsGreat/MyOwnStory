"use strict";
const $ = (s) => document.querySelector(s);
// story: the story on screen. watcher: the live scene stream for it (only one at a time).
const state = { story: null, watcher: null, auth: false };

// Genre = the story's look (colors, fonts, icon) and tone. Everything else comes from her own description.
const REAL_WORLD = "The present-day real world. Realistic: no magic, supernatural or sci-fi elements.";
const THEMES = {
  romance: { name: "Romance", icon: "🥀", world: REAL_WORLD, ideas: [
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
const has = (feature) => (state.features || []).includes(feature);
// How dark a story gets (the server has the full instructions for each).
const TONES = {
  sweet: { name: "Sweet & funny", hint: "Feel-good, flirty and funny. Misunderstandings and jealousy, no real danger." },
  soft: { name: "Soft dark", hint: "Romance first, with lots of banter and humor, plus a touch of danger, mystery and angst." },
  dark: { name: "Dark & intense", hint: "High stakes, real danger, villains and heavy emotions." },
};
function applyTheme(key) {
  document.body.dataset.theme = THEMES[key] ? key : "romance";
  const icon = themeOf(key).icon;
  document.querySelector("link[rel=icon]").href =
    `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>${icon}</text></svg>`;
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
  if (!r.ok) { const e = new Error(data.error || r.statusText); e.status = r.status; throw e; }
  return data;
}
function show(id) {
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
  if (s.job === "plotting") return '<span class="badge writing">🔮 plotting…</span>';
  if (s.job === "writing") return '<span class="badge writing">✎ writing…</span>';
  if (s.job === "queued") return '<span class="badge queued">⏳ waiting</span>';
  if (s.turns > seen(s.id) && s.turns > 0) return '<span class="badge new">new scene</span>';
  if (s.finished) return '<span class="badge done">✦ finished</span>';
  if (s.ended) return '<span class="badge done">✦ chapter ended</span>';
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
      await api("/api/login", { method: "POST", body: JSON.stringify({ password: e.target.password.value }) });
      e.target.password.value = "";
      boot();
    } catch (err) { $("#loginErr").textContent = err.message; }
  };
  $("#logoutBtn").onclick = async () => { await api("/api/logout", { method: "POST", body: "{}" }); showLogin(); };
}

// ---------------------------------------------------------------- status
async function pollStatus() {
  try {
    const s = await api("/api/status");
    state.auth = s.auth;
    state.features = s.features || [];  // an older server has none of the newer buttons
    state.canDraw = !!s.draw;
    $("#logoutBtn").classList.toggle("hidden", !s.auth);
    const el = $("#status");
    el.className = "status " + (s.state === "ready" ? "ready" : s.state === "error" ? "error" : "");
    el.textContent = s.state === "ready" ? "● narrator ready" : s.state === "error" ? "model failed to load: " + s.error : s.error ? "◌ " + s.error : "◌ waking the narrator… (loading model)";
    if (s.state === "loading") setTimeout(pollStatus, 2000);
  } catch (e) { if (!(e instanceof LoginRequired)) setTimeout(pollStatus, 4000); }
}

// ---------------------------------------------------------------- story lists (home + drawer)
function renderList(el, stories, compact) {
  const key = JSON.stringify([stories.map((s) => [s.id, s.title, s.turns, s.job, s.theme, s.chapter, s.ended, s.finished, seen(s.id)]), state.story && state.story.id]);
  if (el.dataset.key === key) return;  // nothing changed: keep the DOM as is
  el.dataset.key = key;
  el.innerHTML = stories.length ? "" : '<div class="empty">No stories yet. Begin your first one ✦</div>';
  for (const s of stories) {
    const card = document.createElement("div");
    card.className = "story-card" + (state.story && state.story.id === s.id && compact ? " current" : "");
    card.dataset.theme = THEMES[s.theme] ? s.theme : "romance";
    card.innerHTML = `<span class="genre-icon">${themeOf(s.theme).icon}</span><div class="info"><h3>${esc(s.title)} ${badge(s)}</h3><p>${esc(s.preview || "Not started yet")}</p>
      <div class="meta">${s.chapter > 1 ? "Chapter " + s.chapter + " · " : ""}${s.scenes ?? Math.ceil(s.turns / 2)} scenes · ${timeAgo(s.updated)}</div></div>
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
// meta = {v, auto} from the server; who = "me" or a character id.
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
  const c = who === "me" ? null : (s.cast || []).find((x) => x.id === who) || {};
  const meta = who === "me" ? s.me_pic : c.pic;
  return face(meta ? picUrl(s.id, who, meta) : "", name, cls + (c && c.died ? " dead" : ""));
}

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
  const people = (s.cast || []).filter((c) => !c.died || (c.died_at !== undefined && i < c.died_at)).map((c) => ({ c, pat: namePattern(c) })).filter((p) => p.pat)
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
  const s = await api(`/api/stories/${sid}/pic`, { method: "POST", body: JSON.stringify({ who, data }) });
  if (state.story && state.story.id === sid) { state.story.cast = s.cast; state.story.me_pic = s.me_pic; renderFaces(); }
  return s;
}
// The little stack of faces in the story's top bar (opens the characters).
function renderFaces() {
  const s = state.story, btn = $("#facesBtn");
  if (!btn || !s) return;
  btn.innerHTML = "";
  const people = [{ who: "me", name: s.setup.name || "You" }, ...(s.cast || []).filter((c) => c.pic).map((c) => ({ who: c.id, name: c.name }))];
  people.slice(0, 3).forEach((p) => btn.appendChild(storyFace(s, p.who, p.name, "tiny")));
  document.querySelectorAll("#log .action .face").forEach((f) => f.replaceWith(storyFace(s, "me", s.setup.name, "tiny")));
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
      const sig = (x) => JSON.stringify([x.me_pic, (x.cast || []).map((c) => [c.id, c.name, c.pic, c.died])]);
      if (sig(s) !== sig(state.story)) { state.story.cast = s.cast; state.story.me_pic = s.me_pic; renderFaces(); }
    } catch (e) { return; }
    if (++n < 6) state.picTimer = setTimeout(tick, 20000);
  };
  state.picTimer = setTimeout(tick, 15000);
}

// ---------------------------------------------------------------- characters
// One editor for the new-story screen and the in-story dialog.
// sid: the story (pictures upload at once); without it they are kept on the row and sent after the story exists.
// opts.theme(): the story's genre key; opts.context(): what the narrator knows when writing a card from an idea.
function castEditor(box, list, withNotes, sid, opts = {}) {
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
      <label class="c-label">Personality<textarea class="c-persona" rows="2" placeholder="How they behave: temperament, looks, past, how they treat you, how they react when crossed. Or just a one-line idea, then tap ✨"></textarea></label>` +
      (has("fill") ? `<div class="c-tools"><button type="button" class="ghost small c-fill">✨ Write the card from my idea</button></div>` : "") + `
      <label class="c-label">Goal<textarea class="c-goal" rows="2" placeholder="What they want or are planning. It can change as the story goes."></textarea></label>` +
      (withNotes ? `<label class="c-label">What the story revealed<textarea class="c-notes" rows="3" placeholder="Filled in as the story goes, one detail per line"></textarea></label>
      <label class="c-label">† Died<input class="c-died" placeholder="Empty while they're alive" autocomplete="off" maxlength="200"></label>` : "");
    row.dataset.id = c.id || "";
    row.dataset.lib = c.lib || "";
    const nameOf = () => row.querySelector(".c-name").value.trim();
    const pb = picButton(nameOf,
      () => row.pending !== undefined ? { src: row.pending || "", auto: false }
        : { src: c.pic && sid ? picUrl(sid, c.id, c.pic) : (c.libSrc || ""), auto: !!(c.pic && c.pic.auto) },
      async (d) => {
        if (sid && row.dataset.id) {
          try { const s = await uploadPic(sid, row.dataset.id, d); c.pic = (s.cast.find((x) => x.id === row.dataset.id) || {}).pic; row.pending = undefined; }
          catch (e) { if (!(e instanceof LoginRequired)) toast(e.message); }
        } else row.pending = d;
      });
    row.querySelector(".cast-head").prepend(pb);
    row.querySelector(".c-name").addEventListener("input", () => { if (!row.querySelector(".pic-plus") ) return; pb.redraw(); });
    row.querySelector(".c-name").value = c.name || "";
    row.querySelector(".c-persona").value = c.persona || "";
    row.querySelector(".c-goal").value = c.goal || "";
    if (withNotes) {
      row.querySelector(".c-notes").value = (c.notes || []).join("\n");
      row.querySelector(".c-died").value = c.died || "";
      const mark = () => row.classList.toggle("dead", !!row.querySelector(".c-died").value.trim());
      row.querySelector(".c-died").addEventListener("input", mark); mark();
    }
    row.dataset.introduce = c.introduce ? "1" : "";
    if (has("library")) {
      const keep = document.createElement("button");
      keep.type = "button"; keep.className = "ghost small c-keep"; keep.textContent = "☆";
      keep.title = "Save to my characters (to use in other stories)"; keep.setAttribute("aria-label", keep.title);
      keep.onclick = async () => {
        const name = nameOf();
        if (!name) return toast("Give them a name first.");
        try {
          await api("/api/library", { method: "POST", body: JSON.stringify({
            name, persona: row.querySelector(".c-persona").value.trim(), goal: row.querySelector(".c-goal").value.trim(),
            theme: opts.theme ? opts.theme() : "romance", sid: sid || "", cid: sid ? row.dataset.id : "" }) });
          keep.textContent = "★";
          toast(`${name} is saved to your characters.`);
        } catch (e) { if (!(e instanceof LoginRequired)) toast(e.message); }
      };
      row.querySelector(".c-del").before(keep);
    }
    const fill = row.querySelector(".c-fill");
    if (fill) fill.onclick = async () => {
      const per = row.querySelector(".c-persona"), goal = row.querySelector(".c-goal");
      if (per.value.trim().length > 220 && !confirm("Rewrite this personality as a full card, using what's written as the idea?")) return;
      fill.disabled = true; fill.textContent = "✨ Writing… (about 10 s)";
      try {
        const r = await api("/api/fillcard", { method: "POST", body: JSON.stringify(Object.assign(
          { idea: per.value.trim(), name: nameOf(), goal: goal.value.trim() }, opts.context ? opts.context() : {})) });
        if (!nameOf() && r.name) { row.querySelector(".c-name").value = r.name; pb.redraw(); }
        per.value = r.persona;
        if (!goal.value.trim()) goal.value = r.goal || "";
        per.style.height = "auto"; per.style.height = per.scrollHeight + "px";
      } catch (e) { if (!(e instanceof LoginRequired)) toast(e.message); }
      finally { fill.disabled = false; fill.textContent = "✨ Write the card from my idea"; }
    };
    row.querySelector(".c-del").onclick = () => {
      const n = row.querySelector(".c-name").value.trim();
      if (!n || confirm(`Remove ${n} from the characters?`)) row.remove();
    };
    rows.appendChild(row);
    return row;
  };
  (list || []).forEach((c) => add(c));
  const more = document.createElement("button");
  more.type = "button"; more.className = "ghost add-char"; more.textContent = "+ Add a character";
  more.onclick = () => add().querySelector(".c-name").focus();
  const tools = document.createElement("div");
  tools.className = "cast-add";
  tools.appendChild(more);
  if (has("library")) {
    const lib = document.createElement("button");
    lib.type = "button"; lib.className = "ghost add-char"; lib.textContent = "📚 Choose a character";
    lib.onclick = () => openLibrary(opts.theme ? opts.theme() : "romance",
      (name) => [...rows.querySelectorAll(".c-name")].some((x) => x.value.trim().toLowerCase() === name.toLowerCase()),
      (c) => { const r = add(c); r.scrollIntoView({ block: "nearest" }); });
    tools.appendChild(lib);
  }
  box.append(rows, tools);
  // Pictures chosen before the character had an id: [{name, data}] to upload after saving.
  box.pendingPics = () => [...rows.querySelectorAll(".cast-row")]
    .filter((r) => r.pending && r.querySelector(".c-name").value.trim())
    .map((r) => ({ name: r.querySelector(".c-name").value.trim(), data: r.pending }));
  box.readCast = () => [...rows.querySelectorAll(".cast-row")].map((r) => ({
    id: r.dataset.id || undefined,
    name: r.querySelector(".c-name").value.trim(),
    persona: r.querySelector(".c-persona").value.trim(),
    goal: r.querySelector(".c-goal").value.trim(),
    notes: withNotes ? r.querySelector(".c-notes").value.split("\n").map((x) => x.trim()).filter(Boolean) : [],
    died: withNotes ? r.querySelector(".c-died").value.trim() : "",
    introduce: !!r.dataset.introduce,
    lib: r.dataset.lib || undefined,
  })).filter((c) => c.name);
}

// The character library: ready-made characters and the ones she saved, grouped by genre.
async function openLibrary(theme, inCast, onAdd) {
  let lib;
  try { lib = await api("/api/library"); } catch (e) { if (!(e instanceof LoginRequired)) toast(e.message); return; }
  const all = [...lib.mine.map((c) => Object.assign(c, { mine: true })), ...lib.ready];
  const genres = Object.keys(THEMES).filter((k) => all.some((c) => c.theme === k));
  let pick = genres.includes(theme) ? theme : "all";
  const draw = () => {
    const chips = $("#libGenres"); chips.innerHTML = "";
    for (const k of ["all", ...genres]) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip" + (k === pick ? " on" : "");
      b.textContent = k === "all" ? `All (${all.length})` : `${THEMES[k].icon} ${THEMES[k].name} (${all.filter((c) => c.theme === k).length})`;
      b.onclick = () => { pick = k; draw(); };
      chips.appendChild(b);
    }
    const list = $("#libList"); list.innerHTML = "";
    const shown = all.filter((c) => pick === "all" || c.theme === pick);
    for (const [title, group] of [["Your characters", shown.filter((c) => c.mine)], ["Ready-made", shown.filter((c) => !c.mine)]]) {
      if (!group.length) continue;
      list.insertAdjacentHTML("beforeend", `<div class="step">${title}</div>`);
      for (const c of group) {
        const card = document.createElement("div");
        card.className = "lib-card";
        card.dataset.theme = c.theme;
        const src = c.mine && c.pic ? `/api/library/${c.id}/pic?v=${Math.round(c.saved || 0)}` : "";
        card.appendChild(face(src, c.name, "big"));
        const body = document.createElement("div");
        body.className = "lib-body";
        body.innerHTML = `<b>${esc(c.name)}</b>${c.role ? ` <small>${esc(c.role)}</small>` : ""}<p>${esc(c.persona)}</p>`;
        body.onclick = () => card.classList.toggle("open");
        card.appendChild(body);
        const acts = document.createElement("div");
        acts.className = "lib-acts";
        const addB = document.createElement("button");
        addB.type = "button"; addB.className = "primary small";
        const added = () => { addB.textContent = "✓"; addB.disabled = true; };
        addB.textContent = "+ Add"; if (inCast(c.name)) added();
        addB.onclick = () => {
          onAdd({ name: c.name, persona: c.persona, goal: c.goal, lib: c.mine ? c.id : "", libSrc: src });
          added(); toast(`${c.name} added.`);
        };
        acts.appendChild(addB);
        if (c.mine) {
          const del = document.createElement("button");
          del.type = "button"; del.className = "ghost small"; del.textContent = "🗑"; del.title = "Delete from your characters";
          del.onclick = async () => {
            if (!confirm(`Delete ${c.name} from your characters? Stories that use them keep them.`)) return;
            try { await api(`/api/library/${c.id}`, { method: "DELETE" }); all.splice(all.indexOf(c), 1); draw(); }
            catch (e) { if (!(e instanceof LoginRequired)) toast(e.message); }
          };
          acts.appendChild(del);
        }
        card.appendChild(acts);
        list.appendChild(card);
      }
    }
    if (!shown.length) list.innerHTML = `<p class="hint">No characters for this genre yet. Save one from a story with ☆.</p>`;
  };
  draw();
  $("#libDlg").showModal();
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
  let theme = "romance", worldEdited = false;
  const pickTheme = (key) => {
    theme = key;
    applyTheme(key);
    $("#genres").querySelectorAll(".genre").forEach((g) => g.classList.toggle("on", g.dataset.key === key));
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
  form.world.oninput = () => { worldEdited = true; };
  let tone = localStorage.getItem("mos.tone") || "soft";
  const drawTones = () => {
    $("#toneRow").classList.toggle("hidden", !has("tone"));
    const box = $("#toneChips"); box.innerHTML = "";
    for (const [key, t] of Object.entries(TONES)) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip" + (key === tone ? " on" : ""); b.textContent = t.name;
      b.onclick = () => { tone = key; drawTones(); };
      box.appendChild(b);
    }
    $("#toneHint").textContent = TONES[tone].hint;
  };
  form.name.value = localStorage.getItem("mos.name") || "";
  form.about.value = localStorage.getItem("mos.about") || "";
  state.resetSetup = () => {
    worldEdited = false;
    pickTheme(localStorage.getItem("mos.theme") || "romance");
    form.options.checked = localStorage.getItem("mos.suggest") === "on";  // free text by default
    drawTones();
    castEditor($("#setupCast"), [], false, undefined, {
      theme: () => theme,
      context: () => ({ genre: THEMES[theme].name, world: form.world.value, premise: form.premise.value,
        me: [form.name.value, form.about.value].filter(Boolean).join(", ") }),
    });
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(form));
    body.theme = theme;
    body.genre = THEMES[theme].name;
    body.free_text = !form.options.checked;
    if (has("tone")) { body.tone = tone; localStorage.setItem("mos.tone", tone); }
    body.cast = $("#setupCast").readCast();
    const pics = $("#setupCast").pendingPics();
    delete body.options;
    localStorage.setItem("mos.suggest", form.options.checked ? "on" : "off");
    localStorage.setItem("mos.name", body.name);
    localStorage.setItem("mos.about", body.about);
    localStorage.setItem("mos.theme", theme);
    try {
      const story = await api("/api/stories", { method: "POST", body: JSON.stringify(body) });
      await sendPendingPics(story, pics, state.mePic);
      form.premise.value = "";
      await openStory(story.id);
    } catch (err) { if (!(err instanceof LoginRequired)) alert(err.message); }
  };
}
// After a story is created (or characters saved): upload pictures chosen for people who had no id yet.
async function sendPendingPics(story, pics, mine) {
  try {
    if (mine) await api(`/api/stories/${story.id}/pic`, { method: "POST", body: JSON.stringify({ who: "me", data: mine }) });
    for (const p of pics) {
      const c = (story.cast || []).find((x) => x.name.toLowerCase() === p.name.toLowerCase());
      if (c) await api(`/api/stories/${story.id}/pic`, { method: "POST", body: JSON.stringify({ who: c.id, data: p.data }) });
    }
  } catch (e) { if (!(e instanceof LoginRequired)) toast(e.message); }
}
function setupMePic() {
  const box = $("#setupMePic");
  box.innerHTML = "";
  box.appendChild(picButton(() => $("#setupForm").name.value || "You",
    () => ({ src: state.mePic || "", auto: false }),
    async (d) => { state.mePic = d; }));
  $("#setupForm").name.oninput = () => box.firstChild.redraw();  // the letter follows the name until there is a picture
}
function newStory() {
  stopWatching();
  state.story = null;
  show("setup");
  state.resetSetup();
  state.mePic = null;
  setupMePic();
  history.replaceState(null, "", "#new");
  if (!matchMedia("(pointer: coarse)").matches) $("#setupForm").premise.focus();  // no surprise keyboard on phones
}

// ---------------------------------------------------------------- story
async function openStory(id) {
  stopWatching();
  let story;
  try { story = await api("/api/stories/" + id); } catch (e) { if (!(e instanceof LoginRequired)) goHome(); return; }
  state.story = story;
  history.replaceState(null, "", "#" + id);
  applyTheme(story.setup.theme);
  show("story");
  renderStory();
  refreshPicsSoon();
  scrollToLatest();
  const t = story.turns;
  if (story.job) watch(fetch(`/api/stories/${id}/stream`), undefined, true);          // still being written: re-attach
  else if (!t.length || t[t.length - 1].role === "user" ||
           ((story.chapters || []).length && t.length === story.chapter_start)) runTurn("/turn", {}); // opening / unfinished scene
  refreshLists();
}

// [{n, title, start}] for every chapter, the current one last.
function chapterList(s) {
  const list = (s.chapters || []).map((c) => ({ n: c.n, title: c.title, start: c.start }));
  list.push({ n: s.chapter || 1, title: s.chapter_title || "", start: s.chapter_start || 0 });
  return list;
}
function chapterAt(s, i) { return chapterList(s).filter((c) => c.start <= i).pop(); }
function chapterDivider(c) {
  const d = document.createElement("div");
  d.className = "chapter-head";
  d.innerHTML = `<span>Chapter ${c.n}</span>${c.title ? `<h2>${esc(c.title)}</h2>` : ""}`;
  return d;
}
function endingMark(s, i) {
  const d = document.createElement("div");
  d.className = "ending";
  const last = i === s.turns.length - 1;
  d.textContent = last && s.finished ? "✦ The End ✦" : `✦ End of Chapter ${chapterAt(s, i).n} ✦`;
  return d;
}

function renderStory() {
  const s = state.story;
  $("#storyTitle").textContent = s.title;
  const log = $("#log");
  log.innerHTML = "";
  const heads = (s.chapters || []).length ? chapterList(s) : [];
  s.turns.forEach((t, i) => {
    const head = heads.find((c) => c.start === i);
    if (head) log.appendChild(chapterDivider(head));
    const d = document.createElement("div");
    if (t.role === "user") { d.className = "action" + (t.finale ? " finale" : ""); d.textContent = t.text; d.prepend(storyFace(s, "me", s.setup.name, "tiny")); }
    else { d.className = "scene"; d.dataset.i = i; d.innerHTML = md(t.narration); markSpeakers(d, s, i); addCopy(d, t.narration, i); }
    log.appendChild(d);
    if (t.ending) log.appendChild(endingMark(s, i));
  });
  // A brand-new chapter with no scene yet still gets its heading.
  const cur = heads[heads.length - 1];
  if (cur && cur.start === s.turns.length) log.appendChild(chapterDivider(cur));
  renderFaces();
  markSeen(s);
  renderChoices();
}

function addCopy(sceneEl, text, i) {
  const bar = document.createElement("div");
  bar.className = "scene-tools";
  const b = document.createElement("button");
  b.className = "ghost small copy-scene"; b.textContent = "📋 Copy";
  b.onclick = () => copyText(plain(text));
  const t = i === undefined ? null : state.story.turns[i];
  if (t && t.pic) sceneEl.appendChild(scenePicEl(i));
  if (t && has("scene_pic") && (state.canDraw || t.pic)) {
    const p = document.createElement("button");
    p.className = "ghost small pic-scene"; p.textContent = t.pic ? "🖼 New picture" : "🖼 Picture this";
    p.title = "Draw this moment";
    p.onclick = () => drawScene(i, p);
    bar.appendChild(p);
  }
  bar.appendChild(b);
  sceneEl.appendChild(bar);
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
      await api(`/api/stories/${s.id}/scenepic`, { method: "POST", body: JSON.stringify({ i, remove: true }) });
      delete t.pic; fig.remove();
      const p = document.querySelector(`#log .scene[data-i="${i}"] .pic-scene`);
      if (p) p.textContent = "🖼 Picture this";
    } catch (e) { if (!(e instanceof LoginRequired)) toast(e.message); }
  };
  return fig;
}
async function drawScene(i, btn) {
  const sid = state.story.id;
  btn.disabled = true; btn.textContent = "🖼 Drawing… (about 20 s)";
  try {
    const r = await api(`/api/stories/${sid}/scenepic`, { method: "POST", body: JSON.stringify({ i }) });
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
    if (!(e instanceof LoginRequired)) toast(e.message);
    btn.textContent = state.story.turns[i] && state.story.turns[i].pic ? "🖼 New picture" : "🖼 Picture this";
  } finally { btn.disabled = false; }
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
  const ended = !!(last && last.ending);
  const free = !!state.story.free_text, opts = hasScene ? (last.choices || []) : [];
  $("#choiceTools").classList.toggle("hidden", !hasScene || ended || !opts.length);
  $("#modeBtn").textContent = free ? "☷ Suggested actions: off" : "☷ Suggested actions: on";
  $("#toneBtn").classList.toggle("hidden", !has("tone"));
  $("#toneBtn").textContent = "🎭 Tone: " + (TONES[state.story.setup.tone] || TONES.soft).name;
  $("#otherBtn").textContent = opts.length ? "↻ Other options" : "💡 Suggest options";
  $("#customInput").placeholder = free && !opts.length ? "What do you do or say?" : "…or write what you do / say";
  $("#moreChoices").classList.toggle("hidden", !hasScene || ended);
  $("#customForm").classList.toggle("hidden", ended);
  $("#finaleBtn").classList.toggle("hidden", ended || !hasScene);
  renderEndCard(ended);
  if (ended) return;
  if (!hasScene) {
    // Scene missing (stopped or failed): offer to write it.
    box.appendChild(choiceCard("↻", "Continue the story", () => runTurn("/turn", {})));
    return;
  }
  (last.choices || []).forEach((c, i) => box.appendChild(choiceCard(String(i + 1), c, () => choose(c))));
}
function renderEndCard(ended) {
  const card = $("#endCard");
  card.classList.toggle("hidden", !ended);
  if (!ended) return;
  const s = state.story;
  const next = (s.chapter || 1) + 1;
  card.innerHTML = s.finished
    ? `<p>This story is finished. Thank you for living it.</p>
       <button class="ghost" id="reopenBtn">✦ Continue anyway with Chapter ${next}</button>`
    : `<h3>This chapter has reached its ending.</h3>
       <p>End the story here, or carry on with Chapter ${next}: same characters, everything that happened, and a new direction you choose.</p>
       <button class="primary big" id="nextChapterBtn">✦ Start Chapter ${next}</button>
       <button class="ghost" id="finishBtn">End the story here</button>`;
  const go = () => openChapterSetup();
  if ($("#nextChapterBtn")) $("#nextChapterBtn").onclick = go;
  if ($("#reopenBtn")) $("#reopenBtn").onclick = go;
  if ($("#finishBtn")) $("#finishBtn").onclick = async () => {
    const r = await api(`/api/stories/${s.id}/update`, { method: "POST", body: JSON.stringify({ finished: true }) });
    state.story.finished = r.finished;
    renderStory();
    $("#endCard").scrollIntoView({ block: "center", behavior: "smooth" });
  };
}

// ---------------------------------------------------------------- new chapter
const WHEN = ["Right after", "A few days later", "A few weeks later", "A few months later", "A year later", "Years later"];
async function openChapterSetup() {
  const s = state.story;
  stopWatching();
  show("chapterSetup");
  history.replaceState(null, "", "#" + s.id);
  const form = $("#chapterForm");
  form.dataset.sid = s.id;
  $("#chapterHead").textContent = `Chapter ${(s.chapter || 1) + 1}`;
  $("#chapterSummary").textContent = "The narrator is looking back on this chapter…";
  $("#chapterEvents").classList.add("hidden");
  $("#chapterIdeas").innerHTML = '<span class="note">Thinking of ideas for what could happen next…</span>';
  try {
    const r = await api(`/api/stories/${s.id}/ideas`, { method: "POST", body: "{}" });
    if (form.dataset.sid !== s.id) return;
    $("#chapterSummary").textContent = r.summary;
    if ((r.events || []).length) {
      $("#chapterEvents ul").innerHTML = r.events.map((e) => `<li>${esc(e)}</li>`).join("");
      $("#chapterEvents").classList.remove("hidden");
    }
    const box = $("#chapterIdeas"); box.innerHTML = "";
    for (const idea of r.ideas) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip idea";
      const m = idea.match(/^(.{2,45}?)\s*(?::|\s[-\u2013\u2014]\s)\s*(.+)$/);  // "Name: what happens"
      b.innerHTML = m ? `<b>${esc(m[1])}</b> ${esc(m[2])}` : esc(idea);
      b.onclick = () => { form.premise.value = m ? m[2] : idea; };
      box.appendChild(b);
    }
    if (!r.ideas.length) box.innerHTML = '<span class="note">No ideas this time. Describe your own below.</span>';
  } catch (e) {
    if (!(e instanceof LoginRequired)) $("#chapterIdeas").innerHTML = `<span class="err">${esc(e.message)}</span>`;
  }
}
function initChapterSetup() {
  const form = $("#chapterForm");
  let when = WHEN[0];
  for (const w of WHEN) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip" + (w === when ? " on" : ""); b.textContent = w;
    b.onclick = () => { when = w; $("#whenChips").querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c === b)); };
    $("#whenChips").appendChild(b);
  }
  $("#chapterBack").onclick = () => openStory(form.dataset.sid);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      await api(`/api/stories/${form.dataset.sid}/chapter`, { method: "POST", body: JSON.stringify({ premise: form.premise.value, when }) });
      form.premise.value = "";
      await openStory(form.dataset.sid);
    } catch (err) { if (!(err instanceof LoginRequired)) alert(err.message); }
    finally { btn.disabled = false; }
  };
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
  document.querySelectorAll(".pick, #customForm button, #customInput, #retryBtn, #undoBtn, #finaleBtn, #moreChoices button, #endCard button").forEach((el) => (el.disabled = busy));
  $("#stopBtn").classList.toggle("hidden", !busy);
  $("#controls").classList.toggle("busy", busy);
}

function choose(text) {
  if (state.watcher) return;
  state.story.turns.push({ role: "user", text });
  const d = document.createElement("div"); d.className = "action"; d.textContent = text;
  d.prepend(storyFace(state.story, "me", state.story.setup.name, "tiny")); $("#log").appendChild(d);
  document.activeElement.blur();  // close the phone keyboard
  runTurn("/turn", { action: text });
}

function runTurn(endpoint, body) {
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
    if (r.status === 409) { if (live()) { scene.remove(); watch(fetch(`/api/stories/${sid}/stream`), undefined, true); } return; }
    if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || r.statusText); }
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
          state.story.turns.push(ev.turn); outcome = "done"; refreshPicsSoon();
        } else if (ev.type === "chapter_title") {
          state.story.chapter_title = ev.text;
          const h = [...document.querySelectorAll("#log .chapter-head")].pop();
          if (h && (state.story.chapters || []).length && !h.querySelector("h2")) h.insertAdjacentHTML("beforeend", `<h2>${esc(ev.text)}</h2>`);
        } else if (ev.type === "title") {
          state.story.title = ev.text; $("#storyTitle").textContent = ev.text;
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
      const done = state.story.turns[state.story.turns.length - 1].narration;
      scene.innerHTML = md(done);
      markSpeakers(scene, state.story);
      scene.dataset.i = state.story.turns.length - 1;
      addCopy(scene, done, state.story.turns.length - 1);
      if (state.story.turns[state.story.turns.length - 1].ending) scene.after(endingMark(state.story, state.story.turns.length - 1));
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
        try { state.story = await api("/api/stories/" + sid); renderChoices(); } catch {}
      }
    }
    refreshLists();
  }
}

// ---------------------------------------------------------------- menu actions
function initStoryUI() {
  $("#customForm").onsubmit = (e) => {
    e.preventDefault();
    const v = $("#customInput").value.trim();
    if (!v) return;
    $("#customInput").value = "";
    choose(v);
  };
  $("#copyChoicesBtn").onclick = () => {
    const last = state.story.turns[state.story.turns.length - 1];
    copyText((last.choices || []).map((c, i) => `${i + 1}. ${c}`).join("\n"));
  };
  $("#otherBtn").onclick = async () => {
    if (state.watcher) return;
    const btn = $("#otherBtn"); btn.disabled = true; btn.textContent = "↻ Thinking…";
    try {
      const r = await api(`/api/stories/${state.story.id}/choices`, { method: "POST", body: "{}" });
      state.story.turns[state.story.turns.length - 1].choices = r.choices;
      renderChoices();
    } catch (e) { if (!(e instanceof LoginRequired)) toast(e.message); }
    finally { btn.disabled = false; renderChoices(); }
  };
  $("#modeBtn").onclick = async () => {
    const free = !state.story.free_text;
    try {
      const s = await api(`/api/stories/${state.story.id}/update`, { method: "POST", body: JSON.stringify({ free_text: free }) });
      state.story.free_text = s.free_text;
      renderChoices();
      toast(free ? "Suggestions off: write what you do. Tap 💡 if you want ideas." : "Suggested actions on, from the next scene.");
    } catch (e) { if (!(e instanceof LoginRequired)) toast(e.message); }
  };
  $("#toneBtn").onclick = async () => {
    const keys = Object.keys(TONES);
    const next = keys[(keys.indexOf(state.story.setup.tone || "soft") + 1) % keys.length];
    try {
      const s = await api(`/api/stories/${state.story.id}/update`, { method: "POST", body: JSON.stringify({ tone: next }) });
      state.story.setup = s.setup;
      renderChoices();
      toast(`Tone: ${TONES[next].name}, from the next scene. ${TONES[next].hint}`);
    } catch (e) { if (!(e instanceof LoginRequired)) toast(e.message); }
  };
  $("#exportBtn").onclick = () => {
    const s = state.story;
    const lines = [s.title, "=".repeat(Math.min(60, s.title.length)), ""];
    const heads = (s.chapters || []).length ? chapterList(s) : [];
    s.turns.forEach((t, i) => {
      const h = heads.find((c) => c.start === i);
      if (h) lines.push(`--- Chapter ${h.n}${h.title ? ": " + h.title : ""} ---\n`);
      lines.push(t.role === "user" ? `> You: ${t.text}\n` : plain(t.narration) + "\n");
      if (t.ending) lines.push("* * *  End of chapter  * * *\n");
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
  $("#stopBtn").onclick = () => state.story && api(`/api/stories/${state.story.id}/stop`, { method: "POST", body: "{}" });
  $("#menuBtn").onclick = (e) => { e.stopPropagation(); $("#menu").classList.toggle("hidden"); };
  document.addEventListener("click", () => $("#menu").classList.add("hidden"));
  $("#drawerBtn").onclick = openDrawer;
  $("#drawerClose").onclick = closeDrawer;
  $("#drawerShade").onclick = closeDrawer;
  $("#retryBtn").onclick = () => {
    if (state.watcher) return;
    const t = state.story.turns;
    if (t.length && t[t.length - 1].role === "narrator" && t.length > (state.story.chapter_start || 0)) t.pop();
    renderStory();
    runTurn("/retry", {});
  };
  $("#finaleBtn").onclick = () => {
    if (state.watcher) return;
    if (!confirm("Ask the narrator to write this chapter's ending now?")) return;
    const text = "Bring this chapter to its ending.";
    state.story.turns.push({ role: "user", text, finale: true });
    const d = document.createElement("div"); d.className = "action finale"; d.textContent = text; $("#log").appendChild(d);
    runTurn("/turn", { finale: true });
  };
  $("#undoBtn").onclick = async () => {
    if (state.watcher) return;
    if (state.story.turns.length <= 1) return alert("Nothing to undo yet.");
    try { state.story = await api(`/api/stories/${state.story.id}/undo`, { method: "POST", body: "{}" }); }
    catch (e) { if (!(e instanceof LoginRequired)) alert(e.message); return; }
    renderStory();
    scrollToLatest();
  };
  let memoryWas = "";
  $("#notesBtn").onclick = async () => {
    const s = await api("/api/stories/" + state.story.id);  // the record is updated in the background
    memoryWas = s.memory || "";
    $("#memoryText").value = memoryWas;
    $("#notesText").value = s.notes || "";
    $("#notesDlg").showModal();
    $("#memoryText").scrollTop = 0;  // HOME / RELATIONSHIPS first
    $("#memoryText").blur();
  };
  onDialogSave("#notesDlg", async () => {
    const body = { notes: $("#notesText").value };
    if ($("#memoryText").value !== memoryWas) body.memory = $("#memoryText").value;  // only if she edited it
    const s = await api(`/api/stories/${state.story.id}/update`, { method: "POST", body: JSON.stringify(body) });
    state.story.notes = s.notes;
  });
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
    state.story.cast = s.cast; state.story.me_pic = s.me_pic;
    const me = $("#castMe");
    me.innerHTML = `<div class="me-row cast-me"><span></span><div><b>${esc(s.setup.name || "You")}</b><small>You</small></div></div>`;
    me.querySelector("span").replaceWith(picButton(s.setup.name || "You",
      () => ({ src: state.story.me_pic ? picUrl(s.id, "me", state.story.me_pic) : "", auto: !!(state.story.me_pic && state.story.me_pic.auto) }),
      async (d) => { try { await uploadPic(s.id, "me", d); } catch (e) { if (!(e instanceof LoginRequired)) toast(e.message); } }));
    castEditor($("#castList"), s.cast || [], true, s.id,
      { theme: () => s.setup.theme || "romance", context: () => ({ sid: s.id, genre: s.setup.genre }) });
    $("#castDlg").showModal();
  };
  $("#castBtn").onclick = openCast;
  $("#facesBtn").onclick = openCast;
  onDialogSave("#castDlg", async () => {
    try {
      const pics = $("#castList").pendingPics();
      let s = await api(`/api/stories/${state.story.id}/update`, { method: "POST", body: JSON.stringify({ cast: $("#castList").readCast() }) });
      if (pics.length) { await sendPendingPics(s, pics); s = await api("/api/stories/" + state.story.id); }
      state.story.cast = s.cast; state.story.me_pic = s.me_pic; renderFaces();
      toast("Characters saved.");
    } catch (e) { if (!(e instanceof LoginRequired)) toast(e.message); }
  });
  $("#planBtn").onclick = async () => {
    const s = await api("/api/stories/" + state.story.id);  // the plan changes in the background
    $("#planText").value = s.plan || "No plan yet. It is written when the story begins.";
    $("#planDlg").showModal();
  };
  onDialogSave("#planDlg", async () => {
    if ($("#planText").value.startsWith("No plan yet")) return;
    await api(`/api/stories/${state.story.id}/update`, { method: "POST", body: JSON.stringify({ plan: $("#planText").value }) });
  });
  $("#renameBtn").onclick = async () => {
    const t = prompt("Story title:", state.story.title);
    if (!t) return;
    const s = await api(`/api/stories/${state.story.id}/update`, { method: "POST", body: JSON.stringify({ title: t }) });
    state.story.title = s.title;
    $("#storyTitle").textContent = s.title;
  };
  document.querySelectorAll("[data-go=home]").forEach((b) => (b.onclick = goHome));
  document.querySelectorAll(".new-story").forEach((b) => (b.onclick = newStory));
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
  try { fresh = await api("/api/stories/" + sid); } catch { return; }
  if (!state.story || state.story.id !== sid || state.watcher) return;
  const changed = fresh.turns.length !== state.story.turns.length;
  state.story = fresh;
  if (fresh.job) { renderStory(); watch(fetch(`/api/stories/${sid}/stream`), undefined, true); }
  else if (changed) { renderStory(); scrollToLatest(); }
}

// ---------------------------------------------------------------- boot
async function boot() {
  try { await api("/api/status"); } catch (e) { if (e instanceof LoginRequired) return; }
  pollStatus();
  setInterval(() => { if (!document.hidden && state.features) pollStatus(); }, 60000);  // notice an image model loaded later
  const h = location.hash.slice(1);
  if (/^[a-f0-9]{32}$/.test(h)) openStory(h);
  else goHome();
}
initLogin();
initSetup();
initChapterSetup();
initStoryUI();
boot();
