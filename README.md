# Meeting Transcriber

A private meeting assistant that runs on your Mac. Record a call (or upload a recording), and it will:

- **transcribe** it with Whisper, labelling your lines and everyone else's,
- **summarise** it and **name** it automatically,
- write **Minutes of Meeting (MOM)** in *your own* format,
- let you **ask questions** about one meeting or all of them, with answers that link back to the exact moment in the transcript.

Transcription and the default AI models run locally (Whisper on Apple Silicon + [Ollama](https://ollama.com)), so your meetings stay on your machine. Claude and OpenAI models are optional.

![Meeting view with summary](docs/screenshots/meeting.png)

---

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [How it works](#how-it-works)
- [Requirements](#requirements)
- [Installation](#installation)
- [Running the app](#running-the-app)
- [Usage](#usage)
- [Configuration](#configuration)
- [API reference](#api-reference)
- [Project structure](#project-structure)
- [Troubleshooting](#troubleshooting)
- [Privacy](#privacy)

---

## Features

**Recording and transcription**
- Record live meetings from the browser: your **microphone** and the **meeting tab's audio** (Google Meet, Zoom web, Teams web...) go into one stereo file: left channel for you, right channel for everyone else.
- Speaker labels: your lines are labelled with your name and the rest are labelled **Others**.
- Pause and resume recording. Untick the tab-audio option for in-person meetings.
- **Crash-safe**: every second of audio is saved in the browser (IndexedDB) while recording. If the tab crashes or an upload fails, the recording shows up under *Unsaved recordings* and can be transcribed later.
- Upload existing audio or video files instead.
- Live progress while transcribing.
- Uses `whisper-large-v3-turbo` via [MLX](https://github.com/ml-explore/mlx), tuned to skip text Whisper makes up during silence.

**AI write-ups**
- **Summary** generated automatically after every transcription: overview, topics, decisions, action items and open questions.
- **Auto-naming**: the meeting is titled from its summary (unless you renamed it yourself).
- **Minutes of Meeting** in your own format: paste an example MOM once, then reuse it for every meeting.
- **Edit** the summary or MOM yourself. Edits are saved as a new version, so the AI's original is kept.
- **Export** to Word (`.docx`) or Markdown, or copy with formatting.
- Long meetings (more than ~2 hours) are handled by taking notes part by part before writing the summary or MOM, so nothing gets cut off.

**Ask your meetings (RAG)**
- Chat with a single meeting or search across **all** of them.
- Hybrid search: keyword search (BM25) plus meaning search (embeddings via Ollama), combined with reciprocal rank fusion.
- Answers cite sources like `[Website relaunch · 1:20]`. Click one to jump to that line of the transcript.
- Follow-up questions understand the earlier conversation.

**Models**
- Pick any installed **Ollama** model from the top bar. `qwen3:14b` or `qwen3:8b` are used by default if installed.
- Optionally add **Claude (Anthropic)** or **OpenAI** API keys. Keys are stored in the macOS Keychain, never in a file.

**Interface**
- Sidebar with all meetings. Rename, delete, or auto-name them from the meeting menu.
- Foldable panels, toast notifications, and 25 colour themes.

---

## Screenshots

### New meeting: record live or upload
![New meeting](docs/screenshots/new-meeting.png)

### Transcript with speaker labels
![Transcript](docs/screenshots/transcript.png)

### Minutes of Meeting in your own format
![Minutes of Meeting](docs/screenshots/mom.png)

### Ask your meetings
![Ask your meetings](docs/screenshots/ask.png)

### MOM formats
![MOM formats](docs/screenshots/mom-formats.png)

### AI providers (optional cloud models)
![AI providers](docs/screenshots/providers.png)

### Themes
| catppuccin | rose pine dawn |
|---|---|
| ![catppuccin theme](docs/screenshots/theme-catppuccin.png) | ![rose pine dawn theme](docs/screenshots/theme-rose-pine-dawn.png) |

> The screenshots use a made-up demo meeting. The summary, MOM, title and answer were written by `qwen3:14b` running locally.

---

## How it works

```
 Browser (React + Vite, :5173)                    Backend (FastAPI, :8000)
┌──────────────────────────────┐   upload     ┌──────────────────────────────────┐
│ Recorder                     │ ───────────▶ │ /transcribe                      │
│  mic  ─▶ left channel        │              │  ffmpeg splits L/R channels      │
│  tab  ─▶ right channel       │              │  mlx-whisper transcribes each    │
│  1s chunks ─▶ IndexedDB      │              │  merged by time ─▶ SQLite        │
│                              │  JSON        │                                  │
│ Summary / MOM / Ask panels   │ ◀──────────▶ │ /summary  /mom  /ask             │
│                              │              │  Ollama (local) or Claude/OpenAI │
│                              │              │  search.py: BM25 + embeddings    │
└──────────────────────────────┘              └──────────────────────────────────┘
```

**Stack**

| Part | Technology |
|---|---|
| Frontend | React 19, Vite, react-markdown + remark-gfm |
| Backend | Python, FastAPI, Uvicorn |
| Speech to text | mlx-whisper (`mlx-community/whisper-large-v3-turbo`), ffmpeg |
| LLMs | Ollama (local), Anthropic Claude, OpenAI (optional) |
| Search | BM25 + Ollama embeddings (`qwen3-embedding`, `nomic-embed-text`, ...) |
| Storage | SQLite (`meetings.db`, `search_index.db`), browser IndexedDB, macOS Keychain |
| Export | python-docx, markdown-it-py |

---

## Requirements

- **macOS on Apple Silicon** (M1 or later). Transcription uses MLX, which runs on Apple Silicon only.
- **Python 3.10+** (developed on 3.13)
- **Node.js 20+** (developed on 22)
- **ffmpeg**, used to split two-channel recordings: `brew install ffmpeg`
- **Ollama** for local AI models: [ollama.com/download](https://ollama.com/download)
- **Google Chrome** (or another Chromium browser) for recording tab audio
- About **16 GB of RAM** is recommended for `qwen3:14b`. Use `qwen3:8b` on smaller machines.

---

## Installation

```bash
git clone https://github.com/Ryu915/transcribe.git
cd transcribe
```

### 1. Backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

The Whisper model (~1.6 GB) downloads from Hugging Face the first time you transcribe.

### 2. Local AI models

With the Ollama app running:

```bash
ollama pull qwen3:14b              # summaries, MOMs, answers (or qwen3:8b for less RAM)
ollama pull qwen3-embedding:0.6b   # optional: meaning search in "Ask your meetings"
```

### 3. Frontend

```bash
cd ../frontend
npm install
```

---

## Running the app

Run the backend and the frontend in two terminals:

```bash
# Terminal 1: backend on http://127.0.0.1:8000
cd backend
source .venv/bin/activate
uvicorn main:app --reload
```

```bash
# Terminal 2: frontend on http://localhost:5173
cd frontend
npm run dev
```

Open **http://localhost:5173** in Chrome. Make sure Ollama is running too.

---

## Usage

### Record a meeting
1. Go to **+ New meeting** and type your name (it labels your lines in the transcript).
2. Click **Start recording** and allow microphone access.
3. In Chrome's share dialog, pick the **meeting tab** and turn on **"Also share tab audio"**.
   For an in-person meeting, untick *Include meeting tab audio* first.
4. Pause or stop when you like. On stop, the recording is transcribed, summarised and named automatically.

### Upload a recording
Choose an audio or video file under **Or upload a recording** and click **Transcribe**. Uploaded files have no speaker labels.

### Write Minutes of Meeting
1. Open **MOM formats** and paste an example MOM in Markdown (headings, tables, whatever layout you use).
2. Open a meeting, choose the format, and click **Generate MOM**. The AI follows your layout and fills it with the details of this meeting.

### Ask questions
- **Ask about this meeting** (inside a meeting) reads the whole transcript if it fits.
- **Ask your meetings** (sidebar) searches every meeting and its summary.
- Click a citation such as `[1:20]` to jump to that line in the transcript.

### Edit and export
Use **Edit** on the summary or MOM to change it, and **Word**, **Markdown** or **Copy** to take it elsewhere.

### Use Claude or OpenAI (optional)
Open **AI providers**, paste an API key and click **Save key**. The key is checked, then saved in the macOS Keychain. Cloud models then appear in the **model** menu. You can also set `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` as environment variables instead.

---

## Configuration

| What | Where | Default |
|---|---|---|
| Whisper model | `WHISPER_MODEL` in `backend/transcriber.py` | `mlx-community/whisper-large-v3-turbo` |
| Preferred local models | `PREFERRED_MODELS` in `backend/llm.py` | `qwen3:14b`, `qwen3:8b` |
| Local context window | `num_ctx` in `backend/llm.py` | `32768` tokens |
| Claude models | `CLAUDE_MODELS` in `backend/providers.py` | Opus 5.6, Sonnet 5.6, Haiku 5.5 |
| Embedding models | `EMBEDDING_MODELS` in `backend/search.py` | first one installed |
| Backend URL | `API_URL` in `frontend/src/api.js` | `http://127.0.0.1:8000` |
| Allowed frontend origins | CORS in `backend/main.py` | `localhost:5173` |
| Cloud API keys | macOS Keychain (service `meeting-transcriber`) or env vars | — |

**Data files** (created automatically, git-ignored):

- `backend/meetings.db`: meetings, transcripts, summaries, MOMs and formats
- `backend/search_index.db`: cached embeddings. Safe to delete; it is rebuilt automatically.

---

## API reference

FastAPI serves interactive docs at **http://127.0.0.1:8000/docs** while the backend is running.

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Health check |
| `POST` | `/transcribe` | Upload audio (`file`, `two_channel`, `my_name`, `job_id`) and create a meeting |
| `GET` | `/progress/{job_id}` | Transcription progress |
| `GET` | `/meetings` | List meetings |
| `GET` / `PATCH` / `DELETE` | `/meetings/{id}` | Get, rename or delete a meeting |
| `POST` / `PUT` | `/meetings/{id}/summary` | Generate or edit the summary |
| `POST` / `PUT` | `/meetings/{id}/mom` | Generate or edit the MOM |
| `POST` | `/meetings/{id}/auto-title` | Name the meeting from its summary |
| `GET` | `/meetings/{id}/summary.docx`, `/meetings/{id}/mom.docx` | Export to Word |
| `POST` | `/ask` | Ask about one meeting (`meeting_id`) or all of them |
| `GET` | `/search/status` | Which embedding model is in use |
| `GET` | `/models` | Available models and the default |
| `GET` | `/providers` | Cloud provider status |
| `PUT` / `DELETE` | `/providers/{provider}/key` | Save or remove an API key |
| `GET` / `POST` | `/templates` | List or create MOM formats |
| `PUT` / `DELETE` | `/templates/{id}` | Edit or delete a MOM format |

---

## Project structure

```
transcribe/
├── backend/
│   ├── main.py            # FastAPI app and all routes
│   ├── transcriber.py     # Whisper transcription, channel splitting, speaker labels
│   ├── llm.py             # Prompts: summary, MOM, title, Q&A; long-meeting handling
│   ├── providers.py       # Claude / OpenAI clients and Keychain storage for keys
│   ├── search.py          # RAG retrieval: BM25 + embeddings + rank fusion
│   ├── db.py              # SQLite storage
│   ├── exporter.py        # Markdown to Word (.docx)
│   ├── progress.py        # In-memory transcription progress
│   └── requirements.txt
├── frontend/
│   └── src/
│       ├── App.jsx            # Layout, views and app state
│       ├── api.js             # Backend calls
│       ├── recordingStore.js  # Crash-safe recording storage (IndexedDB)
│       ├── themes.js          # Colour themes
│       └── components/        # Recorder, DocPanel, AskPanel, TemplateManager, ...
└── docs/screenshots/
```

---

## Troubleshooting

| Problem | Fix |
|---|---|
| *"Can't reach the backend"* | Start it: `cd backend && uvicorn main:app --reload` |
| *"Can't reach Ollama"* | Open the Ollama app |
| *"No AI models available"* | `ollama pull qwen3:8b`, or add a Claude/OpenAI key |
| *"No meeting audio was shared"* | In Chrome's share dialog, choose a **tab** and turn on **Also share tab audio** |
| Everything is labelled as one speaker | Tab audio was not included, or the file was uploaded (uploads aren't split by speaker) |
| *"No speech was found"* | Check that the microphone isn't muted and the right input device is selected |
| Tab closed mid-recording | Reopen the app. The recording is listed under **Unsaved recordings** on *New meeting* |
| Ask uses keywords only | `ollama pull qwen3-embedding:0.6b` to turn on meaning search |

---

## Privacy

- Audio is transcribed on your Mac and is never uploaded anywhere.
- With a local (Ollama) model, nothing leaves your machine.
- Choosing a Claude or OpenAI model sends that meeting's transcript to that provider. The app says so in **AI providers**.
- API keys live in the macOS Keychain and only their last 4 characters are ever shown.
