# AGENTS.md: start here (any AI coding agent: AntiGravity, Gemini, Claude, Codex)

Voize turns any web page, PDF or Google Doc into listening, in the page's own language or
translated. Built for a Google-sponsored hackathon (buildlah, 2026-12-05).

## Read first, in this order
1. `docs/HANDOFF.md`: current state, what is live, what is open. It wins over everything else.
2. `docs/ARCHITECTURE.md`: where each piece runs and how data flows.
3. `docs/DECISIONS.md`: why things are the way they are. Do not reverse a decision silently.
4. `docs/KANBAN.md`: Backlog, Doing, Done, Blocked.
5. Extension history (before this repo existed): `voice/docs/ARCHITECTURE.md`, `voice/docs/DECISIONS.md`.

Before editing, check the docs against the code. If they disagree, say so before changing anything.

## Layout
- `server/`: Node 24 + TypeScript + Express. `/api/*` plus static hosting of `web/dist`. Runs on Cloud Run.
- `web/`: Vite + React + TypeScript reader and player (the website).
- `voice/`: Chrome MV3 extension. Note: `voice/` also has its own nested `.git` (remote
  `fresfrida/voice`). This repo tracks its files directly; commit extension changes here.
- `infra/teardown.sh`: deletes the Cloud Run service.
- `Dockerfile`: multi-stage build of `web/` and `server/` for Cloud Run.

## Run and check
```bash
cd web && npm ci && npm run typecheck && npm run build
cd ../server && npm ci && npm run typecheck && npm run build
PORT=8080 GOOGLE_CLOUD_PROJECT=<project id> npm start   # needs gcloud application-default login
cd ../voice && npm ci && npm run typecheck && npm run build   # load voice/dist unpacked in chrome://extensions
```
There are no unit tests yet. The checks are typecheck + build for all three, plus a live smoke test.

## Deploy (Cloud Run)
Always enable `.gcloudignore` for the command, otherwise local secrets and `node_modules` get uploaded:
```bash
CLOUDSDK_GCLOUDIGNORE_ENABLED=true gcloud run deploy voize --source . --region asia-southeast1 \
  --project <project id> --allow-unauthenticated --min-instances 0 --max-instances 2
```
Smoke test after every deploy: one normal article with a Gemini voice (full read), `https://www.kompas.com/`
(summary mode + banner), and `curl -sI <live>/voize-extension.zip` (must be `application/zip`).
After rebuilding the extension, re-zip `voice/dist` into `web/public/voize-extension.zip`.

## Rules
- Google first for every service (Gemini, Vertex AI, Cloud Run, Chrome built-in AI). Other providers only with the Owner's yes.
- Never commit secrets (`.env*`, keys, tokens). The server uses Application Default Credentials; there are no API keys.
- Respect sites' robots.txt and terms. No proxies, user-agent tricks or anti-bot bypass. A blocked site gets a Gemini summary and a pointer to the extension.
- Fail visibly: no silent fallbacks. A model or voice may not change mid-read without telling the listener.
- Model names live only in `server/src/config.ts`. User-facing copy changes need the Owner's approval.
- Git: work on a feature branch, small clear commits, pull request into `main`. `main` changes only on the Owner's merge. Never force-push; undo with a revert.
- Before touching stored data, deploying to production or making anything public, ask the Owner.
