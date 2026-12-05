# Handoff: Voize

**Updated 2026-12-05 (SGT). This block wins over everything below it.**

## What is live
- Website + API: https://voize-361693071066.asia-southeast1.run.app (Cloud Run service `voize`,
  region `asia-southeast1`, max 2 instances). Revision `voize-00007-67t` at `main` commit `4cf9ea1`
  (PR #1 and PR #2 merged), as of 2026-12-05 evening. Check the current revision with
  `gcloud run services describe voize --region asia-southeast1`.
- Extension: download `/voize-extension.zip` from the site, unzip, `chrome://extensions` →
  Developer mode → Load unpacked.

## Code
- Repo: https://github.com/fresfrida/buildlahVoize. `main` is the released code; work on a
  feature branch from `main` and open a pull request; `main` changes only when the Owner merges.
- `voice/` keeps its own nested `.git` (remote `fresfrida/voice`, older history). From now on, commit
  extension changes in this repo.

## Last verified state
- `main` at `4cf9ea1`: web and extension typecheck and build (Advisor, clean clone); the server built in the Cloud Run deploy.
  Deployed from a clean clone of `main`; the live `/voize-extension.zip` is the brief 17 build.
- Live tests on 2026-12-05: kompas.com shows the summary + banner and the install button works;
  the extension zip downloads as `application/zip`; Gemini voice reads run on one model.
- No unit tests yet.

## Extension (brief 17, PR #2, merged and live)
- Popup controls no longer rebuild on every progress tick: voice chips, language and "Translate to"
  work while reading (before: a slow tap on a Fun chip was lost; an open dropdown was closed).
- Gemini voices work in the extension again: it now reads `audioBase64` from `/api/tts` (it read
  `audioContent`/`audio`, so every Fun and Natural voice failed with "TTS returned no audio").
- No hover/focus prefetch on voice chips (saves Gemini TTS quota).
- Picking another voice after a voice failed mid-read resumes the read from that sentence.
- The language field keeps the page's language ("Bahasa Indonesia (detected)") when translating;
  `PlayerState.sourceLanguage` holds it, `language` is the spoken language.
- Not done: start speaking before the whole page is translated (brief 17 item 4 checkpoint; plan in
  `advisors-specific/brief-17-extension-popup-report.md`). On-device Kompas → English: ~27 s to first audio.
- Tested in headless Chrome only; still to test in a real Chrome with the popup open.

## Known issues
- Gemini 3.1-preview sometimes returns HTTP 200 with no audio for a sentence (seen with Gossip);
  the server does not retry that case, so the read stops with "TTS synthesis failed".
- Some 3.1-preview TTS calls take 13–15 s; a voice switch in the extension can then time out and
  show "Couldn't switch voice. Try again." (seen once in 6 live switches).
- The extension still synthesizes 3 chunks ahead (`CHUNKS_AHEAD = 3`, website uses 2), so starting a
  Gemini read costs ~4 TTS calls against a ~10/min ceiling.
- The extension's provider label still says "Gemini 2.5 Flash TTS" (`voice/src/ui/tokens.ts`).
- kompas.com and similar sites block Cloud Run IPs → website plays a summary; the extension reads them in full.
- JS-rendered pages (e.g. me.developers.google.com) also get a summary, and the banner wrongly says "blocks our server".
- If Gemini TTS fails mid-read, the read stops with a message (no fallback yet; KANBAN backlog 1).
- `/api/*` has no login; only rate limits and caps protect the credits. Run `infra/teardown.sh` when the event is over.
- Old deploys (before the `.gcloudignore` fix) probably uploaded `voice/.env.local` (an old, suspended
  Inworld key) to the project's private Cloud Build source bucket. Delete that key in Inworld.

## How to resume (any agent, any machine)
1. Read `AGENTS.md`, then this file, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/KANBAN.md`.
2. `gcloud auth application-default login` with access to the Google Cloud project.
3. Build and check as in `AGENTS.md`. Deploy only with `CLOUDSDK_GCLOUDIGNORE_ENABLED=true`.
4. Pick the top item in `docs/KANBAN.md` Backlog, on a new branch from `main`.
