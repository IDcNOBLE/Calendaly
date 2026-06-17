/* ------------------------------- state ----------------------------------- */
const COLORS = {
  lilac: "#c4b5fd", violet: "#a78bfa", rose: "#f0a6c8",
  teal: "#7fd1c4", amber: "#f5c97b", sky: "#93c5fd",
};
const COLOR_KEYS = Object.keys(COLORS);

let events = [];
let view = new Date();        // month currently shown
let editingId = null;         // event being edited (or null = new)
let formColor = "lilac";
let formDate = null;          // preselected date for new event

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/* ------------------------------- API ------------------------------------- */
async function api(method, url, body) {
  const opts = { method, headers: { "Content-Type": "application/json" } };
  if (body) opts.body = JSON.stringify(body);
  const r = await fetch(url, opts);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
  return data;
}

async function loadEvents() {
  events = await api("GET", "/api/events");
  renderGrid();
}

/* ----------------------------- calendar grid ----------------------------- */
function renderGrid() {
  const grid = $("grid");
  grid.innerHTML = "";

  const year = view.getFullYear();
  const month = view.getMonth();
  $("monthLabel").textContent = view.toLocaleDateString("en-US", { month: "long", year: "numeric" });

  const first = new Date(year, month, 1);
  const start = new Date(first);
  start.setDate(first.getDate() - first.getDay()); // back to Sunday

  const todayIso = iso(new Date());

  // group events by date
  const byDate = {};
  for (const e of events) (byDate[e.date] ||= []).push(e);
  for (const k in byDate) byDate[k].sort((a, b) => (a.startTime || "99").localeCompare(b.startTime || "99"));

  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = iso(d);
    const cell = document.createElement("div");
    cell.className = "cell";
    if (d.getMonth() !== month) cell.classList.add("out");
    if (key === todayIso) cell.classList.add("today");
    cell.dataset.date = key;

    const num = document.createElement("div");
    num.className = "num";
    num.textContent = d.getDate();
    cell.appendChild(num);

    const chips = document.createElement("div");
    chips.className = "chips";
    const list = byDate[key] || [];
    list.slice(0, 3).forEach((e) => chips.appendChild(makeChip(e)));
    if (list.length > 3) {
      const more = document.createElement("div");
      more.className = "more";
      more.textContent = `+${list.length - 3} more`;
      chips.appendChild(more);
    }
    cell.appendChild(chips);

    cell.addEventListener("click", () => openDay(key));
    grid.appendChild(cell);
  }
}

function makeChip(e) {
  const chip = document.createElement("div");
  chip.className = "chip";
  chip.style.setProperty("--clr", COLORS[e.color] || COLORS.lilac);
  chip.innerHTML = e.startTime
    ? `<span class="t">${e.startTime}</span>${escapeHtml(e.title)}`
    : escapeHtml(e.title);
  chip.title = e.title + (e.notes ? `\n${e.notes}` : "");
  chip.addEventListener("click", (ev) => { ev.stopPropagation(); openEvent(e); });
  return chip;
}

/* ------------------------------ day modal -------------------------------- */
function openDay(dateKey) {
  formDate = dateKey;
  const d = new Date(dateKey + "T00:00:00");
  $("dayModalTitle").textContent = d.toLocaleDateString("en-US", {
    weekday: "long", month: "long", day: "numeric",
  });
  const box = $("dayEvents");
  box.innerHTML = "";
  const list = events
    .filter((e) => e.date === dateKey)
    .sort((a, b) => (a.startTime || "99").localeCompare(b.startTime || "99"));

  for (const e of list) {
    const item = document.createElement("div");
    item.className = "de-item";
    item.style.setProperty("--clr", COLORS[e.color] || COLORS.lilac);
    item.innerHTML = `
      <span class="de-time">${e.startTime || "—"}</span>
      <span class="de-title">${escapeHtml(e.title)}</span>`;
    item.addEventListener("click", () => openEvent(e));
    box.appendChild(item);
  }
  show("dayModal");
}

/* ----------------------------- event editor ------------------------------ */
function openEvent(e) {
  editingId = e ? e.id : null;
  $("eventModalTitle").textContent = e ? "Edit event" : "New event";
  $("f_title").value = e ? e.title : "";
  $("f_date").value = e ? e.date : (formDate || iso(new Date()));
  $("f_start").value = e ? e.startTime : "";
  $("f_end").value = e ? e.endTime : "";
  $("f_notes").value = e ? e.notes : "";
  formColor = e ? e.color : "lilac";
  renderSwatches();
  $("deleteEventBtn").classList.toggle("hidden", !e);
  hide("dayModal");
  show("eventModal");
  $("f_title").focus();
}

function renderSwatches() {
  const row = $("colorRow");
  row.innerHTML = "";
  COLOR_KEYS.forEach((k) => {
    const s = document.createElement("div");
    s.className = "swatch" + (k === formColor ? " sel" : "");
    s.style.background = COLORS[k];
    s.style.color = COLORS[k];
    s.title = k;
    s.addEventListener("click", () => { formColor = k; renderSwatches(); });
    row.appendChild(s);
  });
}

$("eventForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const payload = {
    title: $("f_title").value.trim(),
    date: $("f_date").value,
    startTime: $("f_start").value,
    endTime: $("f_end").value,
    notes: $("f_notes").value.trim(),
    color: formColor,
  };
  if (!payload.title || !payload.date) return toast("Title and date are required.", true);
  try {
    if (editingId) await api("PUT", `/api/events/${editingId}`, payload);
    else await api("POST", "/api/events", payload);
    await loadEvents();
    hide("eventModal");
    toast(editingId ? "Event updated." : "Event added.");
  } catch (err) { toast(err.message, true); }
});

$("deleteEventBtn").addEventListener("click", async () => {
  if (!editingId) return;
  try {
    await api("DELETE", `/api/events/${editingId}`);
    await loadEvents();
    hide("eventModal");
    toast("Event deleted.");
  } catch (err) { toast(err.message, true); }
});

/* -------------------------------- chat ----------------------------------- */
const chatLog = $("chatLog");

function addMsg(cls, html) {
  const m = document.createElement("div");
  m.className = `msg ${cls}`;
  m.innerHTML = html;
  chatLog.appendChild(m);
  chatLog.scrollTop = chatLog.scrollHeight;
  return m;
}

function eventCardHtml(e) {
  const d = new Date(e.date + "T00:00:00");
  const nice = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const time = e.startTime ? `${e.startTime}${e.endTime ? "–" + e.endTime : ""}` : "all day";
  return `<div class="ev-card" style="--clr:${COLORS[e.color] || COLORS.lilac}">
      <div class="ev-title">${escapeHtml(e.title)}</div>
      <div class="ev-meta">${nice} · ${time}</div>
      ${e.notes ? `<div class="ev-notes">${escapeHtml(e.notes)}</div>` : ""}
    </div>`;
}

async function sendChat() {
  const input = $("chatInput");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  $("sendBtn").disabled = true;
  addMsg("user", escapeHtml(text));
  const thinking = addMsg("bot thinking",
    `Reading & sorting <span class="dots"><span></span><span></span><span></span></span>`);

  try {
    const { added, skipped } = await api("POST", "/api/parse", { text });
    thinking.remove();
    if (!added.length) {
      addMsg("bot", "I couldn't find a clear date in that. Try naming a day or time.");
    } else {
      const cards = `<div class="event-cards">${added.map(eventCardHtml).join("")}</div>`;
      const note = skipped ? ` (${skipped} fragment${skipped > 1 ? "s" : ""} skipped — no clear date)` : "";
      addMsg("bot", `Added <b>${added.length}</b> event${added.length > 1 ? "s" : ""} to your calendar${note}:${cards}`);
      // jump to the month of the first added event
      view = new Date(added[0].date + "T00:00:00");
      await loadEvents();
    }
  } catch (err) {
    thinking.remove();
    addMsg("bot", `⚠️ ${escapeHtml(err.message)}`);
  } finally {
    $("sendBtn").disabled = false;
    input.focus();
  }
}

$("sendBtn").addEventListener("click", sendChat);
$("chatInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendChat(); }
});

/* ------------------------------ AI status -------------------------------- */
async function checkHealth() {
  const pill = $("aiStatus");
  try {
    const h = await api("GET", "/api/health");
    if (h.ok) {
      const has = (h.models || []).some((m) => m.startsWith(h.model));
      pill.textContent = has ? `llama · online` : `${h.model} not pulled`;
      pill.className = "status-pill " + (has ? "online" : "offline");
    } else {
      pill.textContent = "ollama offline";
      pill.className = "status-pill offline";
    }
  } catch {
    pill.textContent = "ollama offline";
    pill.className = "status-pill offline";
  }
}

/* ------------------------------- helpers --------------------------------- */
function show(id) { $(id).classList.remove("hidden"); }
function hide(id) { $(id).classList.add("hidden"); }
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
let toastTimer;
function toast(msg, isErr) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast" + (isErr ? " err" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 2800);
}

// modal close handlers
document.querySelectorAll("[data-close]").forEach((b) =>
  b.addEventListener("click", () => { hide("dayModal"); hide("eventModal"); }));
document.querySelectorAll(".modal-backdrop").forEach((bd) =>
  bd.addEventListener("click", (e) => { if (e.target === bd) bd.classList.add("hidden"); }));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { hide("dayModal"); hide("eventModal"); }
});

// nav
$("prevBtn").addEventListener("click", () => { view.setMonth(view.getMonth() - 1); renderGrid(); });
$("nextBtn").addEventListener("click", () => { view.setMonth(view.getMonth() + 1); renderGrid(); });
$("todayBtn").addEventListener("click", () => { view = new Date(); renderGrid(); });
$("addBtn").addEventListener("click", () => { formDate = iso(new Date()); openEvent(null); });
$("dayAddBtn").addEventListener("click", () => openEvent(null));

/* -------------------------------- init ----------------------------------- */
loadEvents();
checkHealth();
setInterval(checkHealth, 30000);
