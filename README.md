# voize.

**Turn any article, PDF, or Google Doc into calm listening — in its own language or translated on the fly, with free system voices or expressive Gemini personas.**

- **Live Web App & API:** [https://voize-361693071066.asia-southeast1.run.app](https://voize-361693071066.asia-southeast1.run.app)
- **Browser Extension:** Chrome Manifest V3 (`voice/`), with Safari-ready `src/platform/` API isolation

---

## Google & Gemini Services Architecture

| Capability | Google / Chrome Service | Role in Voize |
|---|---|---|
| **On-Device Translation** | **Chrome Built-in Translator API** | Free, private, zero-latency client-side translation (`en`, `zh`, `ta`, `id`) checked first before any cloud call (`Chrome AI · Free`). |
| **Cloud Translation & Blocked-Page Summary** | **Gemini 3.5 Flash** (Vertex AI `global`) | Translates pairs unsupported on-device (e.g., Bahasa Melayu `ms`) and auto-summarizes login-gated, paywalled, or unreadable pages/PDFs/Google Docs starting with *"I can't read this word by word, so here's the summary."* |
| **Expressive Fun & Natural Voices** | **Gemini 3.1 Flash TTS Preview** (Vertex AI `global`) | Prompt-steered acting personas for **Fun** (`Breaking News`, `Gossip`, `Drill Sarge`, `Rapper`, `Spooky`, `Robot`) and **Natural** (`Podcaster F`, `Female`, `Podcaster M`, `Male`) voices, backed by a 50-entry LRU cache. |
| **Backend API & Web Hosting** | **Google Cloud Run** (`asia-southeast1`) | Single scale-to-zero (`--min-instances=0`) Node 24 container serving both `web/dist` and `/api/*`. Uses IAM Application Default Credentials (`google-auth-library`) — **zero API keys in the browser, extension, or git**. |

---

## Technical Merit Highlights

- **Sentence-Chunked Audio Streaming & Crossfading:** Splits extracted/translated text into sentence chunks (`<= 420` chars), converts raw 24 kHz 16-bit mono PCM from `gemini-3.1-flash-tts-preview` into RIFF/WAVE in Node (`server/src/utils/wav.ts`), prefetches the next 2 chunks, applies smooth `audio.playbackRate` (`0.5×–2×`), and crossfades live voice switches (120 ms crossfade in the extension offscreen player).
- **Web Audio Robot Filter:** `Robot` runs a live Web Audio API 50 Hz sine ring-modulator + soft-clip waveshaper (`web/src/audio/robotEffect.ts` & `voice/src/offscreen/robot-effect.ts`) over Gemini TTS audio.
- **Hybrid Free-First Architecture:** Browser `window.speechSynthesis` / `chrome.tts` (`Standard`) + Chrome's on-device `Translator` API run free and offline first, escalating to Cloud Run + Vertex AI only when the user picks Gemini voices, unsupported translation pairs, or blocked-page summaries.
- **SSRF Hardening & Bounded Extraction:** `/api/read-url` blocks private/loopback IPv4, hex/compatible IPv6 (`::ffff:xxxx:yyyy`, `::xxxx:yyyy`), NAT64 (`64:ff9b::/96`), 6to4 (`2002::/16`), link-local/unique-local IPv6, internal hostnames, and DNS rebinding via `undici` IP-pinned `Agent` sockets (`server/src/utils/ssrf.ts`), plus bounded streaming byte readers (5 MB HTML/text, 12 MB PDF) across `@mozilla/readability`, `linkedom`, Google Docs export, and `unpdf`.
- **Dynamic Voice Catalog (`GET /api/voices`) & Safari-Ready Extension:** Both the web app and extension render voices dynamically from `/api/voices` with graceful retired-voice fallback, and isolate Chrome extension APIs behind `voice/src/platform/` for straightforward Safari Web Extension porting.

---

## Project Layout

```text
.
├── server/          # Node 24 + TypeScript Express API + Vertex AI providers + static hosting
├── web/             # Vite + React + TypeScript editorial reader & player
├── voice/           # Chrome MV3 browser extension (Safari-ready platform adapter)
├── infra/           # Cloud Run teardown helper (teardown.sh)
└── Dockerfile       # Multi-stage Node 24 build for web/ + server/ on PORT=8080
```

---

## Quickstart

### 1. Run Locally (Server + Built Website on `:8080`)
Requires Node 24+ and Google Cloud Application Default Credentials (`gcloud auth application-default login`) with access to project `gdp-event-6c2kax`:

```bash
# Build website
cd web
npm ci
npm run typecheck && npm run build

# Build & start API + static server
cd ../server
npm ci
npm run typecheck && npm run build
PORT=8080 GOOGLE_CLOUD_PROJECT=gdp-event-6c2kax npm start
```

For hot-reloading frontend development alongside the local server on `:8080`, run `npm run dev` inside `web/` (proxies `/api/*` to `http://localhost:8080`).

### 2. Load the Browser Extension (`voice/`)
```bash
cd voice
npm ci
npm run typecheck && npm run build
```
1. Open `chrome://extensions` in Chrome and enable **Developer mode**.
2. Click **Load unpacked** and select `voice/dist`.
   (No build tools? Download the prebuilt `voize-extension.zip` from the live site, unzip it, and pick the unzipped folder instead.)
3. Pin **Voize** or press `Alt+Shift+V` (`Option+Shift+V` on macOS) on any article, Gmail thread, Telegram/WhatsApp Web chat, Google Doc, or PDF.

### 3. Cloud Run Deploy & Teardown
```bash
# Deploy single container (web + API) from repo root.
# CLOUDSDK_GCLOUDIGNORE_ENABLED=true makes gcloud honour .gcloudignore (keeps .env files and node_modules out of the upload).
CLOUDSDK_GCLOUDIGNORE_ENABLED=true gcloud run deploy voize \
  --source . \
  --region asia-southeast1 \
  --project gdp-event-6c2kax \
  --allow-unauthenticated \
  --min-instances 0 \
  --max-instances 2

# Tear down Cloud Run service when finished
./infra/teardown.sh
```
