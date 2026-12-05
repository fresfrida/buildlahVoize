# Design direction: Voice

The Owner's direction: "as minimal and as intuitive (ie as little as human in the loop and more
YOLO) as possible", then (brief 03): "we should have a play stop pause button settings. just
like an mp3 player at the extension on the top" and "open should be stop? then i click play".
So clicking the icon opens a small player, stopped; Play starts reading. No auto-play.

Values live in `src/ui/tokens.css` (colours, type, spacing, radius, sizes) and
`src/ui/tokens.ts` (badge colours and every string). Use only those.

- **Mood:** calm, quiet, instant. One click does the obvious thing; nothing asks a question
  unless it truly cannot guess.
- **The icon:** a simple original mark (a speech wave inside a rounded square), ink blue
  `#1F3A5F` on transparent, at 16, 32, 48 and 128 px. No emoji, no gradient.
- **Signature element:** while speaking, the badge shows the language in its own script:
  "中文", "ID", "EN".

## Popup player

Job: control what is being read, at a glance. The eye hits Play/Pause first, then the
language, then the title. 360 px wide.

```
+------------------------------------------+
| [mark] Voice                   [● On ]   |  master switch
|                                          |
| 中美俄“三巨头”峰会结束：涉及乌克兰…        |  title, 2 lines max
| www.bbc.com                              |  muted
|                                          |
| ▬▬▬▬▬▬▬▬▬▬▭▭▭▭▭▭▭▭▭▭  Speaking            |  progress + status
|                                          |
|        [ ■ ]      [  ❚❚  ]               |  Stop, Play/Pause (primary, 56 px)
|                                          |
| Language  [ 中文 · Chinese (detected) ▾ ] |  Auto / 中文 · Chinese / Bahasa Indonesia / English
|                                          |
| read aloud by your computer's voice      |  provider label, muted
+------------------------------------------+
```

| State | Primary button | Status text (TENTATIVE) | Progress |
|---|---|---|---|
| Ready (idle) | Play | "Ready" | empty |
| Working | Play, disabled | "Getting the page ready…" (amber) | indeterminate (amber) |
| Playing | Pause | "Speaking" | teal fill |
| Paused | Play | "Paused" | teal fill, held |
| Ended | Play | "Finished. Play again" | full |
| Error | Play (retries) | the reason, in danger red | empty |
| Can't read (chrome://, Web Store, PDF) | Play | "Can't read this kind of page" (red) | empty |
| Unknown language | Play | "Can't tell this page's language. Pick one below" (red) | empty |
| No free voice (Standard chosen, no voice on this computer for the language; online voices don't count) | Play | "This language needs a premium voice" (muted grey, a notice, not an error) | empty |
| Off | all disabled except the switch | "Voice is off: no audio, no API calls" | empty |

Tokens: ink `#1F3A5F` (mark, primary button, switch on, focus ring), teal `#0F766E` (progress),
amber `#B45309` (working), red `#B42318` (errors), grey `#6B665E` (muted text). Added for the
popup surface: text `#1C1B19`, surface `#FFFFFF`, sunken `#F2F0EC`, border `#D8D4CD`
(DECISIONS 20). Type 12/14/16/20, spacing 4/8/12/16/24, radius 8/12, system font with
"PingFang SC", "Noto Sans SC". Tap targets ≥ 44 px, visible focus ring, labelled select and
switch, inline SVG icons (no emoji, no icon font), reduced motion respected.

## Speed (brief 07)

Directly under Play/Pause and Stop, with the transport (as in podcast players): a segmented
control across the popup width, "0.5×  0.75×  1×  1.5×  2×", single-select (one radiogroup,
arrow keys, roving tab stop), selected segment filled ink, each segment at least 44 px tall.
Remembered for every page. Disabled when Voice is off. With Inworld the change is instant.

## Voice picker (brief 06–07, TENTATIVE copy)

Below Language: "Voice", then three labelled rows. "Free" comes first (brief 13): one
full-width chip, Standard, the computer's own voice, free and the default. Then "Fun" (Scary, Robot, Rapper: three equal chips; brief 07
replaced Grumpy and Pup, brief 09 removed Kids) and
"Natural" (Podcaster F, Female, Podcaster M, Male; the Owner renamed the reporters to podcasters, in brief 08 the Gentle voices to sweet Girlfriend and Boyfriend voices, and after brief 10 those labels to Female and Male). Four chips per row in an equal grid,
each at least 44 px tall, 12 px text on one line (2 px side padding, -0.01em letter spacing); the selected chip is filled ink with white text, the
others outlined. One radiogroup: arrow keys move and select, roving tab stop. One tap saves the
voice for every language. **Switching state (brief 10, TENTATIVE copy):** while reading, the
tapped chip turns selected at once with a small spinner in its top-right corner (10 px ring in
the chip's text colour, so the label never moves; static under reduced motion), the footer
names the new voice and the status line reads "Switching to <voice>…" in amber. The old voice
keeps reading; when the new one is ready it fades in from the start of the current sentence,
the spinner clears and the status returns to "Speaking". Play/Pause stays enabled. If the new
voice is not ready in 8 s, the old voice keeps reading, the chip and footer go back to it and
the status line shows "Couldn't switch voice. Try again." in red until the next voice or language switch, Play,
Pause or Stop. While paused there is no spinner; the switch applies on Play. Resting the
pointer on a chip for 200 ms (or focusing it) prepares that voice's current sentence, so the
tap that follows is instant (only for voices of the provider that is reading: hovering a fun
chip while Standard reads prepares nothing and costs nothing). Switching between Standard and
an Inworld voice has no spinner: the old voice stops and the new one starts from the current
sentence. Disabled when Voice is off. Footer: "read aloud by Inworld · <voice label>" for a
paid voice, or "read aloud by your computer's voice" for Standard. Robot also plays through a
machine effect (ring modulation) with the Inworld voice.

**No free voice (brief 13):** if Standard is chosen and the computer has no voice for the
page's language, nothing is read. Only voices on this computer count: online voices (Chrome's
"Google …" voices) would send the page text off the machine, so they never speak Standard
(brief 14); the status line shows "This language needs a premium voice"
in the muted grey (brief 13b: a notice, not an error; every other error stays red) and the badge
shows "?" in amber. The voice picker stays usable: tapping any premium voice (every Inworld
voice, in the Fun and Natural rows) reads the page with it. Tiers: Standard is **Free**, every
Inworld voice is **Premium**; the row labels stay Free / Fun / Natural.

## Icon and badge

- **The icon:** a speech wave inside a rounded square, ink blue `#1F3A5F` on transparent, at 16,
  32, 48 and 128 px. No emoji, no gradient.
- **Signature element:** while playing or paused, the badge shows the language in its own
  script: "中文", "ID", "EN".

| State | Badge text | Badge colour | Tooltip (TENTATIVE) |
|---|---|---|---|
| Ready, ended | none | none | "Voice: open the player to read this page aloud" |
| Working | "…" | `#B45309` (amber) | "Voice: getting the page ready…" |
| Playing, paused | "中文" / "ID" / "EN" | `#0F766E` (teal) | "Voice: reading in 中文 · Chinese, read aloud by your computer's voice." (Standard) or "… read aloud by Inworld." |
| Can't tell the language | "?" | `#B45309` | "Voice: can't tell this page's language. Pick one in the player." |
| No free voice for the language | "?" | `#B45309` | "Voice: this language needs a premium voice. Pick one in the player." |
| Error | "!" | `#B42318` (red) | "Voice: <reason>. Open the player to try again." |
| Master switch off | "OFF" | `#6B665E` (grey) | "Voice is off: no audio, no API calls. Switch it on in the player." |

The speaking tooltip and the player name the chosen voice's provider ("your computer's voice"
for Standard, "Inworld" for the others), so they never claim Inworld when it is not speaking.

There is no right-click menu: the player is the one home for Play/Pause/Stop, language and the
master switch. Shortcut: Alt+Shift+V (Option+Shift+V on Mac) plays or pauses the active tab.
