# Architecture

## Where each piece runs
| Piece | Runs on | Notes |
|---|---|---|
| Website (`web/`) | Served by the Cloud Run service as static files from `web/dist` | Vite + React |
| API (`server/`) | Google Cloud Run, service `voize`, region `asia-southeast1`, min 0 / max 2 instances | Stateless. Auth to Google via Application Default Credentials (no keys) |
| AI | Vertex AI, location `global` | Text: `gemini-3.5-flash`. TTS: `gemini-3.1-flash-tts-preview` (one model for every sentence) |
| Extension (`voice/`) | The user's Chrome (MV3) | Reads the page in the user's own browser; calls the Cloud Run API for Gemini voices and translation |
| Database | None | No stored user data. In-memory LRU cache (50 entries) for TTS audio per instance |

All model names and the project id are in `server/src/config.ts`. The extension's API URL is injected at
build time (`voice/scripts/build.mjs`, env `VOIZE_API_URL`, default the live Cloud Run URL).

## API (`server/src/index.ts`)
| Endpoint | Does |
|---|---|
| `GET /api/health` | Health check |
| `GET /api/voices` | Voice catalog (`VOICE_CATALOG` in `server/src/providers/voice.ts`) |
| `POST /api/tts` | One sentence to speech with a Gemini persona voice. Returns WAV (base64) |
| `POST /api/translate` | Translation with Gemini, for pairs Chrome's on-device Translator cannot do |
| `POST /api/read-url` | Fetch and extract a URL. If it cannot be read word for word, returns a Gemini summary (`mode: "summary"`, `summaryReason`) |
| `POST /api/summarize` | Gemini summary from title, URL and snippet (used by the extension for blocked pages) |

## Data flow (website)
URL in → `/api/read-url` (SSRF-guarded fetch, Readability, Google Docs export, PDF via unpdf) →
full text, or a Gemini summary with Google Search grounding when the site blocks us or the page is
JS-rendered → split into sentence chunks (`web/src/audio/chunks.ts`) → optional translation (Chrome
on-device Translator first, then `/api/translate`) → playback (`web/src/audio/player.ts`):
- Standard voice: the browser's own speech (free, no server).
- Gemini voices: `/api/tts` per sentence, 2 sentences prefetched ahead. If TTS fails, the read stops
  with "Gemini voice is busy right now. Pick Standard to keep listening."

## Data flow (extension)
Popup Play → service worker extracts the page in the user's own tab (works on sites that block
Cloud Run, e.g. kompas.com) → detects the language → optional translation (Chrome on-device
Translator, then `/api/translate`; the whole text before speaking) → Standard voice via `chrome.tts`,
or Gemini voices via `/api/tts` played in an offscreen document, `CHUNKS_AHEAD = 3`. Blocked or
unreadable pages use `/api/summarize`. Details: `voice/docs/ARCHITECTURE.md` (current-state block).

## Limits and safety
- Rate limit (`server/src/middleware/rateLimit.ts`): 60 requests/min per IP and 300/min across all
  callers, per instance. With max 2 instances that caps total AI calls.
- Gemini output caps (`server/src/providers/ai.ts`): summaries 1024 tokens, translation 8192.
- SSRF guard (`server/src/utils/ssrf.ts`): blocks private, loopback, metadata and mapped IPv6 ranges,
  pins the checked IP, re-checks redirects. Size limits: 5 MB HTML, 12 MB PDF.
- CORS (`server/src/middleware/cors.ts`): Chrome/Safari extension origins, any `https://*.run.app`
  origin, and localhost. CORS only limits browsers; scripts can still call the API.

## Known limits
- Some news sites (e.g. kompas.com) block Google Cloud datacenter IPs. The website then plays a
  summary; the extension reads the full page in the user's browser.
- Cloud Run has no login on `/api/*`: anyone can call it within the rate limits.
