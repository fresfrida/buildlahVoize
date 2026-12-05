# Architecture: Voice (page reader)

> **Current state (2026-12-05). Read this first; it wins over the older sections below.**
> The sections after this block describe the Inworld era (Nov 2026) and are kept as history.
> The whole system (server, website, extension) is described in the repo-root `docs/ARCHITECTURE.md`.
> - **No Inworld, no API key in the bundle.** Gemini voices go through the Voize server:
>   `POST <backend>/api/tts` (`src/voice/googleTts.ts`), reply `audioBase64` (WAV), played in the
>   offscreen document as before. Backend URL is injected at build time (`scripts/build.mjs`,
>   `VOIZE_API_URL`, default the live Cloud Run URL); `host_permissions` list only that URL and localhost.
> - **Other server calls:** `GET /api/voices` (catalog refresh, `src/config/voices.ts`),
>   `POST /api/translate` (`src/translate/geminiTranslate.ts`), `POST /api/summarize` for blocked pages
>   (`src/ai/summarize.ts`).
> - **Translation:** Chrome's on-device Translator first (`src/translate/chromeTranslator.ts`, 3,000-char
>   parts), then Gemini through the server. The whole page is translated before speaking (~27 s for a
>   Kompas article on-device); streaming is in the backlog (root `docs/DECISIONS.md` D11).
> - **Language state:** `PlayerState.sourceLanguage` is the page's own language (shown as "(detected)");
>   `language` is the language being spoken.
> - **Popup:** controls update in place; progress ticks never rebuild the voice chips or selects.
>   No hover/focus prefetch on voice chips (root DECISIONS D10).
> - **Gemini prefetch:** `CHUNKS_AHEAD = 3` in `src/config/constants.ts` (the website uses 2).
> - **Safari-ready:** Chrome APIs sit behind `src/platform/` (see `docs/SAFARI.md`).
> - **Git:** commit extension changes in the root repo `fresfrida/buildlahVoize`, never in `voice/.git`.

Drafted by the Advisor on 2026-11-28 before any code. The Coder updates it where the build
differs, in the same commit as the change.

## What it is

A Chrome extension (Manifest V3), loaded unpacked for a local personal demo. Click the toolbar
icon and a small player opens, stopped; press Play and the page is read aloud in its own
language, with pause, stop, progress, language and the master switch in the player (brief 03,
DECISIONS 17; it replaces the earlier no-popup design). The extension extracts the page's main text, works out its language (or uses the user's
choice for that site) and reads it with Inworld text-to-speech in one of 8 original voices
picked in the player (brief 06, DECISIONS 21). No translation tonight.

The provider is picked per voice (brief 13, DECISIONS 35): each entry in `src/config/voices.ts`
names its `provider`, and `providerFor(voice)` in `src/voice/providers.ts` is the one place that
maps it to an implementation. The free **Standard** voice (`provider: "browser"`, the computer's
own voices over `chrome.tts`, on-device only) is the default and makes no network call; the 7 Inworld voices are
paid and used only when picked. The Inworld key is still in the bundle until the server phase
(see "Security: the API key").

## Where every piece runs

| Piece | Runs in | Notes |
|---|---|---|
| Toolbar icon, badge, tooltip | `chrome.action`, driven by the service worker from `PlayerState` | Clicking opens the popup player. No right-click menu. |
| Popup player | `src/popup/` (`action.default_popup`) | Renders `PlayerState` and sends commands; decides nothing. Never starts playback on open. |
| Player state | the service worker (`src/background/player-state.ts`), saved to `chrome.storage.session` | The single source of truth; survives a service-worker restart; pushed to open popups over a `chrome.runtime.connect` port. |
| Keyboard shortcut | `commands` `toggle-playback` (Alt/Option+Shift+V) | Play or pause on the active tab. |
| Extraction | the active tab, injected on Play with `chrome.scripting.executeScript` | Uses `activeTab` (granted when the popup or shortcut is used on that tab). No "read all sites" permission. |
| Orchestration, language choice, voice call | the background service worker | The one place the pipeline steps are chained, and the one place that calls the network. |
| Audio, Standard (free) voice | `chrome.tts`, called from the service worker | Chrome plays it with the computer's voices; no page, document or network needed. |
| Audio, Inworld | an offscreen document (reason `AUDIO_PLAYBACK`), `src/offscreen/` | See "Why offscreen" below. |
| Settings | `chrome.storage.local` | Master switch, language per site, the chosen voice (`voiceId`, one for every language). |
| Player state | `chrome.storage.session` | Two keys (brief 15): `voicePlayer` holds the current `PlayerState` and the reading position (language, offset, character index), written on every change; `voiceReadingText` holds the text being read, written once per read and removed when the read ends or stops. Both are needed to resume after a worker restart; a position without its text reads from the start. Cleared when the browser closes. |
| Feature flags, voice list (with each voice's provider) | `src/config/`, compiled into the bundle | |
| Backend, database, background jobs | none | |
| Hosting | none | Loaded unpacked from `dist/`. |

### Why offscreen for Inworld audio

- Inworld returns MP3 bytes (base64). The MV3 service worker has no DOM, so it cannot play them.
- A content script would play inside the page, subject to that site's autoplay policy and
  Content Security Policy, and it dies on navigation. It would behave differently per site.
- The offscreen document is Chrome's supported place for extension audio. Chrome allows one at a
  time per extension and closes an `AUDIO_PLAYBACK` document after 30 seconds without audio, so
  the service worker creates it on demand for each read (checking first with
  `chrome.runtime.getContexts`) and closes it on stop.
- An offscreen document only has the `chrome.runtime` API, so it receives everything it needs
  by message and never reads storage itself.

## Data flow: the player

1. Click the icon: the popup opens, finds its tab, connects a port and sends `getState`. The
   service worker answers with the state for that tab: the current read if it is this tab,
   else "Ready" with the tab's title and host. Nothing plays on open.
2. **Play** (popup button or the shortcut): if this tab is paused, resume. Otherwise start:
   - Checks: master switch on and `HEAR` flag on. Otherwise state "off", no network call.
   - State "working". Inject extraction into the tab. It returns
     `{ text, title, htmlLang, url, method }`. The whole article is read (brief 15): the text
     stops only at `MAX_READ_CHARS` (200,000), a hidden safety ceiling against broken pages with
     endless text, cut at a sentence end. Nothing is shown when it is hit.
   - Language: the user's choice for this site if set, else `detectLanguage(text, htmlLang)` on
     the first `LANGUAGE_SAMPLE_CHARS` (1,500) characters, so a quote in another script deep in
     a long article doesn't change the language.
     Unsure but supported: read with the best guess. Unsupported (for example Japanese): state
     "error" (kind `unknownLanguage`), badge "?", the player asks to pick a language.
   - [Future translate step; not built.]
   - Speak through the chosen voice's provider (`providerFor(voice)`), which becomes the
     active provider for pause, resume, speed and in-provider switches:
     - `browser` (on-device only, brief 14): `chrome.tts.getVoices()` must list a **local** voice
       (`remote !== true`) for the language. It picks one by name, the same way every time: the
       first local voice whose tag is exactly the language's `ttsLang` (`zh-CN`), else the first
       with the same primary subtag (`zh-TW`), in Chrome's order (the system default comes first).
       Online voices such as Chrome's "Google …" voices never speak Standard, because they would
       send the page text to Google. Right after Chrome starts, `getVoices()` returns an empty list
       for a moment, so an empty list is asked again every 200 ms, up to 8 times (about 1.6 s;
       brief 15b), before deciding; a non-empty list is used at once. None: state "error" (kind `noFreeVoice`), badge "?", and the
       player says the language needs a premium voice; picking one reads the page. Then the
       text is spoken sentence by sentence (brief 15), with the same chunks as Inworld
       (`splitIntoChunks`, `src/voice/chunks.ts`): `chrome.tts.speak(chunk, { voiceName, lang,
       onEvent })`, and the next chunk is spoken from the `end` event of the one before, with
       the same voice. One utterance at a time keeps stop and pause simple, and Chrome refuses
       an utterance over 32,768 characters ("Utterance length is too long."). Measured in
       Chrome on this Mac, the next chunk starts 2–29 ms after the previous one ends; a speak
       made while paused waits for resume. Chunks with no letter or digit are skipped. The
       orchestrator still sees one read: `start` of the first chunk → "playing", `word` events
       → progress (chunk start + `charIndex`, over the whole text), `end` of the last chunk →
       "ended", `error` → "error". A stop bumps a token, so the next chunk never starts.
       Worker lifetime: in Chrome 158 a 19.5-minute Standard read (22,000 characters) with the
       popup closed and no debugger attached ran to the end without the service worker stopping;
       the `chrome.tts` events keep it alive, so there is no keep-alive.
     - `inworld` (`src/voice/inworld.ts`): one `POST` with an `AbortController` (state stays
       "working" while it synthesizes), make sure the offscreen document exists, send it the
       base64 audio, and it plays; `playing` → "playing", `timeupdate` → progress (time /
       duration within the chunk, no word timestamps), `ended` → "ended", errors → "error".
3. **Pause**: the provider's pause (`chrome.tts.pause()`, or `pause` to the offscreen audio);
   **Play** again resumes it (`PAUSE_METHOD = "native"`). Inworld: if Chrome closed the silent
   offscreen document (after 30 s), the worker still holds the base64 audio and the paused
   time, so it recreates the document and seeks, with no new request. If the worker itself
   restarted while paused (the utterance is gone), or `PAUSE_METHOD = "restart"`, Play speaks
   again from the start of the sentence that was playing, using the text and position saved
   in `storage.session` (DECISIONS 19; two keys since brief 15); for Inworld that is one new
   request for the sentence and the chunks after it.
   **Worker restart during a read** (brief 14): the new worker finds the stored state "playing",
   shows it as paused, and before handling any command calls `silenceAfterRestart()`
   (`src/voice/providers.ts`), which asks every provider to `stopLeftover()`: `chrome.tts.stop()`,
   and for Inworld, if an offscreen document exists that no session owns, `stop` then close it.
   `player-state.ts` only reports that a read was cut off; the orchestrator does the silencing,
   so player state keeps no voice code.
   **Voice change** while playing or paused, and a **language change** to a specific language,
   switch from the current sentence (Inworld to Inworld: see "Voice and language switch" below;
   the Standard voice, and any switch between Standard and an Inworld voice, stops the old
   provider and speaks again from the sentence with the new one).
4. **Stop**, **master switch off**, **navigation** (`tabs.onUpdated` status "loading") and **tab
   close**: every provider is stopped (`chrome.tts.stop()` and the Inworld session), state back
   to ready (or empty), badge back to the global look.
   While the master switch is off, every Play is refused before any network call.
5. **Language** (player select): saves the language for this site's hostname ("Auto" clears
   it), and if this tab is being read, restarts the read in that language.

Every change goes through one `commit(state)`: save the state and position to `storage.session`
(the text only when it changed, so per-word progress commits stay small), set the badge on that
tab (language while playing or paused, "…", "!", "?", or the global look; OFF wins while the
switch is off), and push the state to every open popup. A generation counter makes late events
from a stopped or replaced utterance change nothing.

**Chunked Inworld playback** (brief 09; the Standard voice uses the same chunks since brief 15; `CHUNKED_PLAYBACK = true` in `constants.ts`, false
reverts to one whole-text request): `src/voice/chunks.ts` splits the text at sentence ends
(。！？.!? and line breaks): one sentence per chunk (brief 10). A sentence shorter than
`CHUNK_MIN` = 40 characters is merged with the next (if the result stays within `CHUNK_MAX`); a
sentence longer than `CHUNK_MAX` = 220 is split at a comma or space near the limit (on the BBC
test article: 23 chunks, the longest 121 characters). `inworld.ts` sends chunk 1 at once (the
offscreen document is prepared in parallel), plays it as soon as it is back, and synthesizes the
next `CHUNKS_AHEAD` = 2 chunks when the current one starts playing. The offscreen player plays
chunks in order on the same `<audio>` element: `play` starts one now, `enqueue` holds the next
and starts it the moment the current one ends (no round trip), so speed and the Robot effect
keep working and the small gap falls at a sentence end. Audio ids encode the read and the
chunk, so events from an old read are ignored. Progress = the chunk's start offset plus
(time / duration) × the chunk's length; requests carry no `timestampType` (it adds latency).
Stop and master off abort every request in flight.

**Voice and language switch** (brief 10, supersedes brief 09's switch at the next chunk):
`VoiceProvider.switchVoice(voice, lang, onSettled)` records a pending switch and keeps the old
voice playing, including old chunks already synthesized and queued. It aborts old-voice
requests in flight and other prefetches, then requests the current sentence in the new voice
(reusing a hover prefetch of it if one is in flight), then the next one, one request at a time.
When the new audio for the sentence now playing is ready, the worker sends `play` with
`fade: true` under a new audio id (late events from the old audio of the same sentence are
ignored): the offscreen player ramps a master `GainNode` to 0 over `SWITCH_FADE_MS` = 120 ms,
starts the new audio on the same `<audio>` element from the sentence start, and ramps back to 1.
If the old voice moves on to the next sentence first, the switch aims at that one. A cached
sentence switches with no request. A newer tap cancels the pending switch (the last tap wins).
If the new audio is not ready within `SWITCH_TIMEOUT_MS` = 8 s (or its request fails), the old
voice carries on, re-requests what it needs next, and `onSettled("failed")` lets the
orchestrator put back the voice (and language) choice and set `notice: "switchFailed"`. While
paused the switch requests at once and applies on Play, from the paused sentence. The state
carries `pendingVoice` from the tap until the new voice is heard (`onSettled("switched")`);
the status stays "playing", so Play/Pause stays enabled. A cache of `CHUNK_CACHE_SIZE` = 30
chunks (key: voice, Inworld id, language, text) makes switching back free and fast.
**Hover prefetch**: a chip hovered 200 ms (or focused) sends `prefetchVoice` at background
priority (`scheduler.postTask`, else `setTimeout`); the worker synthesizes the current sentence
in that voice into the cache, once per voice and chunk, only while playing, not during a
switch, and with fewer than 2 requests in flight, and only when the hovered voice uses the
active provider (hovering a fun chip while Standard reads costs nothing). The Standard voice
returns false from `switchVoice` and restarts from the sentence, as before.

**Speed** (brief 07): `StoredSettings.speed` (0.5, 0.75, 1, 1.5, 2; `SPEEDS` in
`constants.ts`), remembered for every page. Inworld: the offscreen `<audio>` element's
`playbackRate` with `preservesPitch = true`, set on `play` and changed live by `setRate`, so a
change is instant and costs no new request (Inworld's own `speakingRate` only covers 0.5–1.5).
Progress uses media time, so it stays right at any speed. Standard voice: `rate` = speed × the
voice preset's rate; a change while playing continues from the current sentence (chrome.tts
can't change rate mid-utterance).

**Robot effect** (brief 07): voices with `effect: "robot"` in `voices.ts` are played through Web
Audio in the offscreen document: `MediaElementAudioSourceNode` → ring modulator (a 50 Hz sine
`OscillatorNode` driving a `GainNode`'s gain) → light `WaveShaperNode` → wet mix, plus a little
dry signal → master gain → destination (`src/offscreen/robot-effect.ts`, numbers as named
constants). Other voices go straight to the master gain. Since brief 10 the graph is created
on the first play (the master gain fades voice switches), so every voice goes through Web
Audio from the start. If Web Audio fails, it plays dry without effects or fades, and logs.

## Modules and boundaries

| Module | Interface | Knows about |
|---|---|---|
| `src/extraction/` | `extractMainText(doc): ExtractedPage` | the DOM only. First the text a person sees on the live page (`visible.ts`: article root, first visible `h1`, visible `p`/`h2`/`h3`/`li`/`blockquote`; skips nav, aside, footer, header, figure, form, button, `aria-hidden`, and hidden or screen-reader-only text by `checkVisibility`, size and clip). Under 200 characters: `@mozilla/readability` on a clone, then `document.body.innerText`. |
| `src/language/` | `detectLanguage(text, htmlLang): DetectedLanguage` (the orchestrator passes the first `LANGUAGE_SAMPLE_CHARS`) | pure, no I/O |
| `src/voice/` | `provider.ts`: `VoiceProvider` with `hasVoiceFor(lang)`, `speak(text, lang, voice, events)`, `pause`, `resume`, `stop`, `stopLeftover` (after a worker restart); events start, progress (character index), end, interrupted, error. `browser.ts` (`chrome.tts`, applies the voice's `browser` pitch/rate, speaks chunk by chunk), `inworld.ts`, and `providers.ts` (`providerFor(voice)`, `ALL_PROVIDERS`, `silenceAfterRestart`) | the only files that produce sound; `inworld.ts` is the only file that knows Inworld |
| `src/offscreen/` | messages `play` (base64, start time, `fade`) / `enqueue` / `clearQueue` / `setRate` / `pause` / `resume` / `stop` (`src/shared/offscreen-messages.ts`); reports `playing`, `time`, `ended`, `error` | MP3 playback, effects and the switch fade only |
| `src/config/voices.ts` | `VOICES` (8 entries: key, label, group `free`/`fun`/`natural`, provider, designPrompt and inworldVoiceId for Inworld voices, browser preset), `DEFAULT_VOICE_KEY = "standard"`, `voiceByKey` | the one voice list |
| `src/background/` | the orchestrator (player commands), `player-state.ts` (the one state, storage, port broadcast), icon state | chains the steps; checks flags and master switch |
| `src/popup/` | `view.ts` renders `PlayerState` (no Chrome calls); `popup.ts` wires the port; `components/` (icon button, status line, language select, switch) | presentation only; values from `src/ui/tokens.css`, strings from `src/ui/tokens.ts` |
| `src/config/` | `flags.ts`, `languages.ts` (the one language list, with voices), `constants.ts` | values only, no logic |
| `src/shared/` | typed messages, stored settings, settings helper, `validate.ts` (sender and payload checks for every message) | types, storage access, message checks |

Pipeline: **extract → language → [translate: future slot, `TRANSLATION` flag] → voice.**
Because the orchestrator is the only place the steps are chained, a future translation module
would slot in between language and voice without rewriting the other modules. That is the aim,
not a guarantee.

## Language detection

Supported: `en` (English), `zh` (Mandarin), `ms` (Malay), `ta` (Tamil), `id` (Indonesian):
Singapore's four official languages plus Indonesian. All language data (tags, word lists,
family, tie default) lives in `src/config/languages.ts`.

1. Normalise the page's `lang` attribute: `zh-*` → `zh`; `id`, `in` → `id`; `ms`, `zsm` → `ms`;
   `ta` → `ta`; `en-*` → `en`.
2. Check it against the text, because many sites keep a template `lang="en"` on other text
   (Tamil Murasu does): count Han, Kana, Tamil and Latin characters. Any Kana → Japanese,
   unsupported. Tamil outnumbers Han and Latin → `ta`. Mostly Han → `zh`. Mostly Latin →
   compare common English words with the Malay family's shared words (yang, dan, di, ini, itu,
   untuk, dengan, dari, tidak, akan); a tie uses the attribute if it names a Latin-script
   language, else `en`.
3. Inside the Malay family: the `lang` attribute decides if it says `ms` or `id` (sure).
   Otherwise distinguishing words: Malay kerana, boleh, sahaja, bahawa, selepas, wang, polis,
   pejabat, kerajaan, ialah; Indonesian karena, bisa, saja, bahwa, setelah, uang, polisi,
   kantor, pemerintah, adalah. More hits wins (sure if at least 2 and double the other); a tie
   gives `id`, not sure.
4. Otherwise, if the attribute and the text disagree, the text wins.
5. The user's Language choice for the site (in the player) always wins over detection.

No language-detection API.

## External calls

Exactly one external service: **Inworld**, and only for the voices whose provider is
`"inworld"` (picked by the user). While the Standard voice reads, the extension makes no
external calls at all.

- Synthesize (docs.inworld.ai, "Synthesize Speech"): `POST https://api.inworld.ai/tts/v1/voice`,
  headers `Authorization: Basic <key>` (the Base64 credentials from the Portal, sent as is) and
  `Content-Type: application/json`. Body fields used: `text`, `voiceId` (from `voices.ts`),
  `modelId: "inworld-tts-2"`, `language` (the language's `ttsLang`, e.g. `zh-CN`),
  `audioConfig: { audioEncoding: "MP3", bitRate: 64000 }`. No `timestampType` (brief 10: it
  adds latency; progress is time / duration). Response fields used: `audioContent` (base64
  MP3), `usage.processedCharactersCount` (logged). Max 2,000 characters per request; every
  request is one chunk of at most `CHUNK_MAX` (220) characters, so a whole article never meets
  it (brief 15 removed the 1,500-character read cap). Premium cost per minute of listening is
  unchanged: a chunk is synthesized only just before it plays, at most `CHUNKS_AHEAD` (2) ahead.
- Non-2xx: the player shows "Inworld <status>: <message>" (Inworld's `message`, never the key).
- Manifest: `host_permissions: ["https://api.inworld.ai/*"]`, permission `offscreen`.

Dev only (`scripts/create-voices.mjs`, never in the extension), to create the 8 voices once:
- Design: `POST https://api.inworld.ai/voices/v1/voices:design` with `designPrompt`,
  `previewText`, `languageCode: "en-US"`, `voiceDesignConfig.numberOfSamples: 1`; response
  `previewVoices[].voiceId` and `.previewAudio` (base64). About 2 design requests per minute.
- Publish: `POST https://api.inworld.ai/voices/v1/voices/{voiceId}:publish` with `displayName`,
  `description`, `tags`; response `voiceId`, written into `src/config/voices.ts`.
- Both need an API key with **write** access to voices; synthesis works with read access.

## Security: the API key

- The key lives in `.env.local` as `INWORLD_API_KEY`. It is git-ignored, never hardcoded,
  never committed. The build injects it into the bundle.
- `dist/` is git-ignored too, because the built bundle contains the key.
- **A key inside an unpacked extension is NOT secret** from anyone who has the extension files
  (`dist/` or the installed folder). That is acceptable only because tonight's build is a local
  personal demo that is never shared or distributed.
- Known direction if it is ever distributed: move the key behind a small proxy or backend that
  holds it and rate-limits; the extension calls the proxy. Not built tonight.
- Brief 13 made the free Standard voice the default, but did **not** move the key: it stays in
  the bundle (and is sent with every Inworld request) until the server phase. Every Inworld
  voice still needs it.

## Security: who may send what (brief 14, review 01 S1)

Nothing outside the extension can reach its listeners (no `externally_connectable`, no
`onMessageExternal`). Inside it, `src/shared/validate.ts` is the one place that decides what is
trusted; anything else is dropped without an error.

| Listener | Accepts only from | Values |
|---|---|---|
| Player port (`voice-player`, service worker) | this extension's popup page (`popup/popup.html`, same id), **not a tab**; any other sender is disconnected | `parsePlayerCommand`: one of the 9 command types; `tabId` a non-negative integer; `language` in `LANGUAGES` or `"auto"`; `speed` in `SPEEDS`; `voiceKey` in `VOICES`; `enabled` a boolean. The command is rebuilt from these fields only |
| Audio events (service worker, `inworld.ts`) | the offscreen document (`offscreen/offscreen.html`, same id, not a tab) | `parseOffscreenEvent`: integer `id`, a known `event`, finite `currentTime`/`duration`, string `message` |
| Offscreen commands (offscreen document) | this extension, not a tab (the service worker) | the fixed command set it handles |
| Keyboard shortcut, tab events | Chrome itself | unchanged |

The popup reconnects after a worker restart only if its port had been accepted, so a refused
port (the popup page opened in a tab) does not retry in a loop.

## Feature flags

`src/config/flags.ts`:

| Flag | Tonight |
|---|---|
| `HEAR` | on: read the page aloud. The only feature built |
| `READ` | off, not implemented: pages shown in the user's language as they browse |
| `WRITE` | off, not implemented: type in the user's language, sent translated |
| `TRANSLATION` | off, not implemented: the engine slot between language and voice |

The names follow the product roadmap. They map to the build
prompt's names: `LISTEN` → `HEAR`, `AUTO_TRANSLATE_BROWSE` → `READ`, `TRANSLATE_TYPING` →
`WRITE`; `TRANSLATION` stays.

A flag that is off means the feature is not built: no placeholder code.

The **master switch** is a runtime setting (`masterEnabled` in `chrome.storage.local`), shown as
the "Voice on" switch in the player. Turning it off at once stops playback,
aborts requests in flight and blocks all further external calls until it is turned back on.

## Deploy-later flags

- As designed, this cannot be distributed: the key would ship inside the extension. Distribution
  needs the proxy above, plus a Chrome Web Store listing and a privacy policy.
- Extraction is proven on 1 to 2 named sites only. Wider site support is future work.
- Clicking the icon starts audio with no confirmation. Fine for a personal tool; a public
  version may want a first-run hint.

## Possible future direction (not planned for tonight)

The product roadmap is kept separately (READ, HEAR, WRITE in the user's
language, Gemini as the translation engine, 5 Dec 2026). The Owner may also later want a
Listen surface for voice messages, for example uploading a Telegram or WhatsApp voice note;
not in the near pipeline. Nothing is built or flagged for either tonight. How tonight's pieces
line up:

| Roadmap need | Tonight | Carries over? |
|---|---|---|
| HEAR: listen to the page or a selection | Click the icon, page read in its original language | Yes: extraction, language and the voice provider interface. HEAR adds the translate step before voice |
| Translation engine between text and voice | Empty slot in the orchestrator, `TRANSLATION` flag off | Yes: Gemini fills the slot |
| Browser speech first, hosted TTS optional | Standard voice (`browser` provider, `chrome.tts`) is the default; `inworld` voices when picked | Yes: the provider is picked per voice |
| One config file for the language list | `src/config/languages.ts` | Yes: the list grows |
| Per-site or per-chat settings, set once | `languageBySite` in settings | Yes: same pattern for the outgoing language |
| Choose-once language popup | No popup | Changes the trigger: Chrome does not fire `action.onClicked` when the action has a popup, so one-click read moves (for example to a page right-click "Listen", a keyboard shortcut, or the popup itself) |
| No key in the bundle; keys on a backend proxy | Key in the bundle, local demo only | No: the proxy must be built first |
| Page translation with a MutationObserver, text nodes only | Not built | New work |
| Writing adapter | Not built | New work |

Event-rule risk: the JustBuildLah rules are not published yet. If they require all code to be
written during the event, reusing tonight's repo may not be allowed. Check the rules first.
