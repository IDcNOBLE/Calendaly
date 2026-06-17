# Calendaly

A smart, Notion-style calendar with a **lilac & black** theme. Dump rambling notes,
chat logs, or a stream of consciousness into the side panel and your local **Llama 3**
model picks out the events, resolves the dates, sorts them, and drops them onto the
calendar.

## Features

- 🗓️ Clean month calendar — navigate, jump to today, color-coded event chips
- 🧠 **Brain dump** panel powered by your local Llama 3 (via Ollama)
  - Understands "next tuesday", "this friday 1ish", "the 28th", "end of month", "tomorrow"
  - Extracts multiple events from one messy paragraph and files them by day
- ✏️ Click any day to view/add events; click an event to edit, recolor, or delete
- 💾 Events persist to `data/events.json` (no database needed)
- 🎨 Lilac/violet on near-black, with rose / teal / amber / sky accent tones

## Prerequisites

- [Node.js](https://nodejs.org/) 18+
- [Ollama](https://ollama.com/) running locally with Llama 3 pulled:
  ```bash
  ollama pull llama3
  ```

## Run

```bash
npm install
npm start
```

Then open **http://localhost:3000**.

The status pill in the panel shows whether Ollama is reachable and the model is pulled.

## Configuration (optional)

Environment variables:

| Variable       | Default                  | Purpose                          |
| -------------- | ------------------------ | -------------------------------- |
| `PORT`         | `3000`                   | Web server port                  |
| `OLLAMA_URL`   | `http://localhost:11434` | Ollama endpoint                  |
| `OLLAMA_MODEL` | `llama3`                 | Model used for parsing           |

Example:

```bash
OLLAMA_MODEL=llama3:latest PORT=4000 npm start
```

## How it works

`POST /api/parse` sends your text plus today's date to Llama 3 with a strict
extraction prompt, parses the returned JSON into events, validates the dates, and
saves them. The frontend then re-renders the calendar and jumps to the relevant month.

> Note: Llama 3 8B occasionally miscounts a weekday by a day. Any event is fully
> editable — click it to fix the date, time, color, or notes.
