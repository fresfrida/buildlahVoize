# Decisions

Newest first. Extension decisions before 2026-12-05 are in `voice/docs/DECISIONS.md`.

| # | Date | Decision | Reason | Trade-off | Status |
|---|---|---|---|---|---|
| D9 | 2026-12-05 | One TTS model, `gemini-3.1-flash-tts-preview`, for every sentence; no silent fallback. On failure, show "Gemini voice is busy right now. Pick Standard to keep listening." | The old per-sentence fallback to `gemini-2.5-flash-tts` made the voice change mid-read; 2.5 also hits its per-minute quota after ~8-10 sentences. 3.1-preview passed 12/12 parallel calls. | A failure stops the Gemini read instead of continuing. | Final for the hackathon |
| D8 | 2026-12-05 | Next: a visible, sticky fallback (3.1-preview → free browser voice, one notice in the player's notice line; the footer names the voice actually speaking; the voice chip keeps the user's choice). | Owner: a fallback is needed, but the listener must be told. Designer advised skipping the 2.5 middle step (two switches within a minute). | ~25 min of work, deferred past the submission. | Tentative (backlog) |
| D7 | 2026-12-05 | Spend caps: global 300/min per instance, Gemini output token caps, Cloud Run max 2 instances. | Reviewer Blocker: public endpoints let anyone spend the project's Gemini credits. | Heavy legitimate use can see 429s. | Final |
| D6 | 2026-12-05 | Blocked sites get a Gemini summary plus a banner asking the user to install the extension; the extension is downloadable as a zip from the site. | Kompas blocks Cloud Run IPs; its robots.txt forbids automated scraping, so no RSS, proxy or bypass. | The website cannot read such sites word for word. | Final |
| D5 | 2026-12-05 | Google first for every service. | The hackathon is sponsored by Google (Owner's rule). | Fewer provider options. | Final |
| D4 | 2026-12-05 | One public repo `fresfrida/buildlahVoize` holding server, web and extension; work on `event/voize`, PR into `main`. | Judges need everything in one place. | `voice/` still has its own nested git repo (`fresfrida/voice`); commit extension changes here from now on. | Final |
| D3 | 2026-12-05 | Replace Inworld with Gemini TTS; no API keys anywhere (ADC on Cloud Run). | Google-first; no key in the extension bundle. | Gemini TTS is slower per sentence than Inworld was. | Final |
| D2 | 2026-12-05 | Free-first: browser Standard voice and Chrome's on-device Translator before any cloud call. | Cost and privacy. | Voice quality depends on the user's device. | Final |
| D1 | 2026-12-05 | Deploy only with `.gcloudignore` enabled (`CLOUDSDK_GCLOUDIGNORE_ENABLED=true`). | The local gcloud config had ignore files off; a deploy started uploading `.env.local` and `node_modules`. | None. | Final |
