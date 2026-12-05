# Kanban

## Doing
- Merge `event/voize` into `main` for the hackathon submission (waits for the Owner's yes).

## Backlog (next, in order)
1. Visible, sticky voice fallback (DECISIONS D8): 3.1-preview → free browser voice, one notice, footer names the voice speaking.
2. Banner wording for pages that are JS-rendered, not blocked (e.g. me.developers.google.com currently says "blocks our server").
3. Summaries in the page's own language (Kompas → Bahasa Indonesia), then let "Translate to" do the rest.
4. Sentence splitter breaks on domains ("kompas." / "com").
5. Chrome Web Store listing, so install is one click instead of "Load unpacked".
6. Phone: small sticky mini-player while the transcript scrolls.
7. Unit tests for chunking, language detection and the SSRF guard.
8. Rebuild and re-zip the extension whenever `voice/` changes (`web/public/voize-extension.zip` is a build artifact).

## Blocked
- None.

## Done (2026-12-05)
- Website + API on Cloud Run; Gemini TTS voices (Fun and Natural); Gemini summaries for blocked pages; translation.
- One TTS model per read (3.1-preview) with a plain error message.
- Honest blocked-site banner with "Install the extension"; extension zip downloadable from the site.
- Spend caps (global rate limit, token caps, max 2 instances).
- Design polish: phone auto-scroll to the player, larger banner, "Summary in:" label, clearer captions.
- One public repo with server, web and extension.
