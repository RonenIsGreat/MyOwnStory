"use strict";
const $ = (s) => document.querySelector(s);
// story: the story on screen. watcher: the live scene stream for it (only one at a time).
const state = { story: null, watcher: null, auth: false };

const GENRES = ["Dark romance", "Gothic romance", "Mafia romance", "Fantasy romance", "Vampire / paranormal",
  "Enemies to lovers", "Psychological thriller", "Mystery", "Historical drama", "Sci-fi", "Horror", "Cozy slice of life"];
const IDEAS = [
  "I'm a journalist who gets too close to the city's most dangerous crime boss.",
  "An arranged marriage to a cold, scarred prince of a rival kingdom.",
  "I wake up in a gothic manor with no memory — and the master of the house insists I'm his wife.",
  "A vampire I've hunted for years finally catches me — and doesn't kill me.",
  "Trapped in a snowed-in mountain lodge with my ex and a stranger who knows too much.",
];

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
    $("#logoutBtn").classList.toggle("hidden", !s.auth);
    const el = $("#status");
    el.className = "status " + (s.state === "ready" ? "ready" : s.state === "error" ? "error" : "");
    el.textContent = s.state === "ready" ? "● narrator ready" : s.state === "error" ? "model failed to load: " + s.error : s.error ? "◌ " + s.error : "◌ waking the narrator… (loading model)";
    if (s.state === "loading") setTimeout(pollStatus, 2000);
  } catch (e) { if (!(e instanceof LoginRequired)) setTimeout(pollStatus, 4000); }
}

// ---------------------------------------------------------------- story lists (home + drawer)
function renderList(el, stories, compact) {
  const key = JSON.stringify([stories.map((s) => [s.id, s.title, s.turns, s.job, seen(s.id)]), state.story && state.story.id]);
  if (el.dataset.key === key) return;  // nothing changed: keep the DOM as is
  el.dataset.key = key;
  el.innerHTML = stories.length ? "" : '<div class="empty">No stories yet. Begin your first one ✦</div>';
  for (const s of stories) {
    const card = document.createElement("div");
    card.className = "story-card" + (state.story && state.story.id === s.id && compact ? " current" : "");
    card.innerHTML = `<div class="info"><h3>${esc(s.title)} ${badge(s)}</h3><p>${esc(s.preview || "Not started yet")}</p>
      <div class="meta">${Math.ceil(s.turns / 2)} scenes · ${timeAgo(s.updated)}</div></div>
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
  show("home");
  history.replaceState(null, "", "/");
  refreshLists();
}

// ---------------------------------------------------------------- setup
function initSetup() {
  const form = $("#setupForm");
  const genreChips = $("#genreChips");
  for (const g of GENRES) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.textContent = g;
    b.onclick = () => { form.genre.value = g; genreChips.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c === b)); };
    if (g === form.genre.value) b.classList.add("on");
    genreChips.appendChild(b);
  }
  form.genre.oninput = () => genreChips.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c.textContent === form.genre.value));
  for (const idea of IDEAS) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.textContent = idea.length > 48 ? idea.slice(0, 46) + "…" : idea; b.title = idea;
    b.onclick = () => { form.premise.value = idea; };
    $("#ideas").appendChild(b);
  }
  form.name.value = localStorage.getItem("mos.name") || "";
  form.about.value = localStorage.getItem("mos.about") || "";
  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(form));
    localStorage.setItem("mos.name", body.name);
    localStorage.setItem("mos.about", body.about);
    try {
      const story = await api("/api/stories", { method: "POST", body: JSON.stringify(body) });
      form.premise.value = "";
      await openStory(story.id);
    } catch (err) { if (!(err instanceof LoginRequired)) alert(err.message); }
  };
}
function newStory() {
  stopWatching();
  state.story = null;
  show("setup");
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
  show("story");
  renderStory();
  scrollToLatest();
  const t = story.turns;
  if (story.job) watch(fetch(`/api/stories/${id}/stream`), undefined, true);          // still being written: re-attach
  else if (!t.length || t[t.length - 1].role === "user") runTurn("/turn", {}); // opening / unfinished scene
  refreshLists();
}

function renderStory() {
  const s = state.story;
  $("#storyTitle").textContent = s.title;
  const log = $("#log");
  log.innerHTML = "";
  for (const t of s.turns) {
    const d = document.createElement("div");
    if (t.role === "user") { d.className = "action"; d.textContent = t.text; }
    else { d.className = "scene"; d.innerHTML = md(t.narration); }
    log.appendChild(d);
  }
  markSeen(s);
  renderChoices();
}

// Bring the start of the newest scene (and the choice that led to it) to the top of the screen.
function scrollToLatest() {
  const items = $("#log").children;
  if (!items.length) return;
  let el = items[items.length - 1];
  if (el.previousElementSibling && el.previousElementSibling.classList.contains("action")) el = el.previousElementSibling;
  el.scrollIntoView({ block: "start" });
}

function renderChoices() {
  const box = $("#choices");
  box.innerHTML = "";
  const t = state.story.turns;
  const last = t[t.length - 1];
  if (!last || last.role === "user") {
    // Scene missing (stopped or failed): offer to write it.
    const b = document.createElement("button");
    b.className = "choice"; b.innerHTML = "<b>↻</b><span>Continue the story</span>";
    b.onclick = () => runTurn("/turn", {});
    box.appendChild(b);
    return;
  }
  (last.choices || []).forEach((c, i) => {
    const b = document.createElement("button");
    b.className = "choice";
    b.innerHTML = `<b>${i + 1}</b><span>${esc(c)}</span>`;
    b.onclick = () => choose(c);
    box.appendChild(b);
  });
}

function setBusy(busy) {
  document.querySelectorAll(".choice, #customForm button, #customInput, #retryBtn, #undoBtn").forEach((el) => (el.disabled = busy));
  $("#stopBtn").classList.toggle("hidden", !busy);
  $("#choices").classList.toggle("hidden", busy);
  $("#customForm").classList.toggle("hidden", busy);
}

function choose(text) {
  if (state.watcher) return;
  state.story.turns.push({ role: "user", text });
  const d = document.createElement("div"); d.className = "action"; d.textContent = text; $("#log").appendChild(d);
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
          state.story.turns.push(ev.turn); outcome = "done";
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
      scene.innerHTML = md(state.story.turns[state.story.turns.length - 1].narration);
      markSeen(state.story);
      renderChoices();
      return;
    }
    if (outcome === "stopped") { scene.classList.remove("cursor"); scene.insertAdjacentHTML("beforeend", '<p class="note">Stopped.</p>'); }
    else throw new Error("The connection dropped. Reopen the story — it may still be writing.");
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
  $("#stopBtn").onclick = () => state.story && api(`/api/stories/${state.story.id}/stop`, { method: "POST", body: "{}" });
  $("#menuBtn").onclick = (e) => { e.stopPropagation(); $("#menu").classList.toggle("hidden"); };
  document.addEventListener("click", () => $("#menu").classList.add("hidden"));
  $("#drawerBtn").onclick = openDrawer;
  $("#drawerClose").onclick = closeDrawer;
  $("#drawerShade").onclick = closeDrawer;
  $("#retryBtn").onclick = () => {
    if (state.watcher) return;
    const t = state.story.turns;
    if (t.length && t[t.length - 1].role === "narrator") t.pop();
    renderStory();
    runTurn("/retry", {});
  };
  $("#undoBtn").onclick = async () => {
    if (state.watcher) return;
    if (state.story.turns.length <= 1) return alert("Nothing to undo yet.");
    state.story = await api(`/api/stories/${state.story.id}/undo`, { method: "POST", body: "{}" });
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
  $("#notesDlg").addEventListener("close", async () => {
    if ($("#notesDlg").returnValue !== "save") return;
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
  $("#planBtn").onclick = async () => {
    const s = await api("/api/stories/" + state.story.id);  // the plan changes in the background
    $("#planText").value = s.plan || "No plan yet. It is written when the story begins.";
    $("#planDlg").showModal();
  };
  $("#planDlg").addEventListener("close", async () => {
    if ($("#planDlg").returnValue !== "save" || $("#planText").value.startsWith("No plan yet")) return;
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
    const btns = document.querySelectorAll("#choices .choice");
    if (n >= 1 && n <= btns.length) btns[n - 1].click();
  });
  // Keep badges ("writing…", "new scene") fresh while she hops between stories.
  setInterval(() => { if (!document.hidden && $("#login").classList.contains("hidden")) refreshLists(); }, 4000);
}

// ---------------------------------------------------------------- boot
async function boot() {
  try { await api("/api/status"); } catch (e) { if (e instanceof LoginRequired) return; }
  pollStatus();
  const h = location.hash.slice(1);
  if (/^[a-f0-9]{32}$/.test(h)) openStory(h);
  else goHome();
}
initLogin();
initSetup();
initStoryUI();
boot();
