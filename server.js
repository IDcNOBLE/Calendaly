import express from "express";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { readFile, writeFile, mkdir } from "fs/promises";
import { randomUUID } from "crypto";

const __dirname = dirname(fileURLToPath(import.meta.url));

const PORT = process.env.PORT || 3000;
const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "llama3";
const DATA_DIR = join(__dirname, "data");
const DATA_FILE = join(DATA_DIR, "events.json");

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(join(__dirname, "public")));

/* ----------------------------- storage helpers ---------------------------- */

async function loadEvents() {
  try {
    const raw = await readFile(DATA_FILE, "utf8");
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

async function saveEvents(events) {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(DATA_FILE, JSON.stringify(events, null, 2), "utf8");
}

const PALETTE = ["lilac", "violet", "rose", "teal", "amber", "sky"];

function normalizeEvent(e, fallbackColorIdx = 0) {
  return {
    id: e.id || randomUUID(),
    title: (e.title || "Untitled").toString().slice(0, 200).trim(),
    date: e.date, // YYYY-MM-DD
    startTime: e.startTime || "",
    endTime: e.endTime || "",
    notes: (e.notes || "").toString().slice(0, 2000),
    color: PALETTE.includes(e.color) ? e.color : PALETTE[fallbackColorIdx % PALETTE.length],
    createdAt: e.createdAt || new Date().toISOString(),
  };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/* -------------------------------- CRUD API -------------------------------- */

app.get("/api/events", async (_req, res) => {
  res.json(await loadEvents());
});

app.post("/api/events", async (req, res) => {
  if (!ISO_DATE.test(req.body?.date || "")) {
    return res.status(400).json({ error: "A valid date (YYYY-MM-DD) is required." });
  }
  const events = await loadEvents();
  const ev = normalizeEvent(req.body, events.length);
  events.push(ev);
  await saveEvents(events);
  res.json(ev);
});

app.put("/api/events/:id", async (req, res) => {
  const events = await loadEvents();
  const idx = events.findIndex((e) => e.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Not found" });
  events[idx] = normalizeEvent({ ...events[idx], ...req.body, id: req.params.id }, idx);
  await saveEvents(events);
  res.json(events[idx]);
});

app.delete("/api/events/:id", async (req, res) => {
  let events = await loadEvents();
  const before = events.length;
  events = events.filter((e) => e.id !== req.params.id);
  if (events.length === before) return res.status(404).json({ error: "Not found" });
  await saveEvents(events);
  res.json({ ok: true });
});

/* ----------------------------- Llama 3 parsing ---------------------------- */

function buildPrompt(text, today) {
  return `You are a precise scheduling assistant inside a calendar app. The user will paste messy, rambling notes, chat logs, or a stream of consciousness. Your job is to extract every distinct calendar-worthy event (meetings, deadlines, appointments, tasks with a day, reminders, social plans).

Today's date is ${today.iso} (${today.weekday}). Resolve all relative dates ("tomorrow", "next friday", "in two weeks", "this weekend", "end of month") against today.

Return ONLY a JSON object of the exact shape {"events": [ ... ]}. No prose, no markdown, no code fences. Each element of the "events" array MUST be:
{
  "title": "short clear title (max ~8 words)",
  "date": "YYYY-MM-DD",
  "startTime": "HH:MM in 24h, or empty string if unknown",
  "endTime": "HH:MM in 24h, or empty string if unknown",
  "notes": "any extra context, people, location, or details",
  "color": "one of: lilac, violet, rose, teal, amber, sky (pick by vibe/category)"
}

Rules:
- Extract EVERY distinct event you can find — there are usually several. Do not stop after the first one.
- If no specific time is mentioned, leave startTime/endTime empty.
- If a year is not stated, assume the soonest future occurrence from today.
- For recurring mentions like "mon wed fri", create one event on the soonest matching day and note the recurrence.
- Group obviously-related fragments into a single event; do not invent events that aren't there.
- If absolutely no schedulable item exists, return {"events": []}.
- Output strictly valid JSON. Do not include trailing commas.

Example output:
{"events":[{"title":"Dentist","date":"${today.iso}","startTime":"09:00","endTime":"","notes":"","color":"sky"}]}

User text:
"""
${text}
"""

JSON object:`;
}

function extractJsonArray(s) {
  if (!s) return null;
  // strip code fences if the model added them anyway
  let t = s.replace(/```(?:json)?/gi, "").trim();
  const start = t.indexOf("[");
  const end = t.lastIndexOf("]");
  if (start === -1 || end === -1 || end < start) return null;
  const slice = t.slice(start, end + 1);
  try {
    return JSON.parse(slice);
  } catch {
    // last resort: remove trailing commas
    try {
      return JSON.parse(slice.replace(/,\s*([\]}])/g, "$1"));
    } catch {
      return null;
    }
  }
}

function extractJsonObject(s) {
  if (!s) return null;
  let t = s.replace(/```(?:json)?/gi, "").trim();
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) return null;
  const slice = t.slice(start, end + 1);
  try {
    return JSON.parse(slice);
  } catch {
    try {
      return JSON.parse(slice.replace(/,\s*([\]}])/g, "$1"));
    } catch {
      return null;
    }
  }
}

app.post("/api/parse", async (req, res) => {
  const text = (req.body?.text || "").toString().trim();
  if (!text) return res.status(400).json({ error: "No text provided." });

  const now = new Date();
  const today = {
    iso: now.toISOString().slice(0, 10),
    weekday: now.toLocaleDateString("en-US", { weekday: "long" }),
  };

  let modelText;
  try {
    const r = await fetch(`${OLLAMA_URL}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        prompt: buildPrompt(text, today),
        stream: false,
        options: { temperature: 0.1, num_predict: 1024 },
      }),
    });
    if (!r.ok) {
      const detail = await r.text();
      return res.status(502).json({
        error: `Llama request failed (${r.status}). Is Ollama running with the '${OLLAMA_MODEL}' model?`,
        detail,
      });
    }
    const data = await r.json();
    modelText = data.response;
  } catch (err) {
    return res.status(502).json({
      error: `Could not reach Ollama at ${OLLAMA_URL}. Start it with 'ollama serve' and 'ollama pull ${OLLAMA_MODEL}'.`,
      detail: String(err),
    });
  }

  // The model may return a bare array, an {"events":[...]} wrapper, or (sometimes)
  // a single event object. Handle all three.
  let parsed = extractJsonArray(modelText);
  if (!parsed) {
    const obj = extractJsonObject(modelText);
    if (obj) {
      parsed = obj.events || obj.items || obj.data || null;
      // a lone event object: wrap it
      if (!parsed && (obj.title || obj.date)) parsed = [obj];
    }
  }
  if (!Array.isArray(parsed)) {
    return res.status(422).json({
      error: "The model did not return events I could read. Try rephrasing or adding a clearer date.",
      raw: modelText,
    });
  }

  // keep only items with a valid date, then persist
  const events = await loadEvents();
  const added = [];
  parsed.forEach((p, i) => {
    if (!p || !ISO_DATE.test(p.date || "")) return;
    const ev = normalizeEvent(p, events.length + i);
    events.push(ev);
    added.push(ev);
  });
  await saveEvents(events);

  res.json({ added, skipped: parsed.length - added.length });
});

app.get("/api/health", async (_req, res) => {
  try {
    const r = await fetch(`${OLLAMA_URL}/api/tags`);
    const data = await r.json();
    res.json({ ok: true, model: OLLAMA_MODEL, models: (data.models || []).map((m) => m.name) });
  } catch (err) {
    res.json({ ok: false, error: String(err) });
  }
});

app.listen(PORT, () => {
  console.log(`\n  Calendaly running →  http://localhost:${PORT}`);
  console.log(`  Llama model: ${OLLAMA_MODEL}  via  ${OLLAMA_URL}\n`);
});
