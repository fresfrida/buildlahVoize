# Handoff: Voize

**Updated 2026-12-05 (SGT). This block wins over everything below it.**

## What is live
- Website + API: https://voize-361693071066.asia-southeast1.run.app (Cloud Run service `voize`,
  region `asia-southeast1`, max 2 instances). Revision `voize-00006-wgc` at commit `7d07ae4`
  as of 2026-12-05 afternoon. Check the current revision with
  `gcloud run services describe voize --region asia-southeast1`.
- Extension: download `/voize-extension.zip` from the site, unzip, `chrome://extensions` →
  Developer mode → Load unpacked.

## Code
- Repo: https://github.com/fresfrida/buildlahVoize. Work branch `event/voize`; `main` changes only
  through a pull request the Owner merges.
- `voice/` keeps its own nested `.git` (remote `fresfrida/voice`, older history). From now on, commit
  extension changes in this repo.

## Last verified state
- Branch `event/voize` at the latest commit; server, web and extension typecheck and build.
- Live tests on 2026-12-05: kompas.com shows the summary + banner and the install button works;
  the extension zip downloads as `application/zip`; Gemini voice reads run on one model.
- No unit tests yet.

## Known issues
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
