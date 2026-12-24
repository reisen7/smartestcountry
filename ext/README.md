# Smartest Country Auto-Answer (Flags / Shapes) Browser Extension

**English** | [简体中文](README.zh-CN.md)

## Install

1. Open `chrome://extensions` (or `edge://extensions` in Edge)
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and pick this `ext/` folder
4. Open `https://smartestcountry.com/flag-quiz` or `/country-shapes` and start a match

## How it works

- `content.js` — content script, matched only on `https://smartestcountry.com/*`
  - Watches `#qbox` / `#choices` and works out the answer from the question:
    - `kind=flag` / `kind=shape`: the `#qflag` image URL (`/flags/<cc>.svg` or `/shapes/<cc>.svg`) gives the country code directly.
    - `kind=flagpick`: the prompt names the country; it scans the four choice images' `/flags/<cc>.svg`, and takes the country whose name appears in the prompt (longest match wins).
    - Sub-national region questions (`/regions/.../<hash>.svg`, Advanced mode) are not recognised and skipped.
  - Country names are computed live with `Intl.DisplayNames([document.documentElement.lang], {type:'region'})` — the same source as the site's `cname()` — so all 27 languages line up without shipping a name table.
  - Once sure, it waits a random 450–1200 ms and sends the button's screen coordinates to the background worker.
- `background.js` — service worker
  - Attaches with `chrome.debugger` to the tab and sends CDP `Input.dispatchMouseEvent`: four `mouseMoved`, then `mousePressed` / `mouseReleased`.
  - Those are **trusted events** (`isTrusted === true`). The site's `answer()` drops `isTrusted === false` clicks and tracks trusted mouse movement since the question appeared plus the last trusted press time (the `f` flag bits); the CDP path passes all of those.
  - If CDP attach fails (e.g. DevTools is open), it falls back to calling the button's `onclick` directly: the answer still goes through, but the site records it with the "no human press" flag bit.
- `popup.html` / `popup.js` — on/off switch, answer delay range, and answered / correct / accuracy stats (stored in `chrome.storage.local`).

## Tests

- `test/harness.js`: simulated DOM against `content.js`'s resolver — 220 cases × 8 languages (EN/ZH/JA/DE/RU/AR/TR/ES), all pass.
- `test/negative.js`: every non-flags/shapes question type (general text, math, capitals, sports/history, advanced regions, loading state) gets 0 clicks; a control flags question gets 1 click.

Live-site results (one ranked match each, verified earlier): flags quiz 5/5 correct (728 pts), shapes quiz 5/5 correct (721 pts). The temporary test scripts have been removed.

## Disclaimer / Risk

The site's home page (**How ratings and the ranking work → Fair play**) states:

> Answers given by a script or with outside help do not count. A player caught cheating loses the rating gained that way, plays apart from other people for a day, and the players they beat get their points back.

In other words, scripted answers break the site's rules: caught cheaters lose the rating gained and are separated for a day. Farming ranked matches with a script also skews the country leaderboard. Use it — and where — at your own decision.

## License

[MIT](../LICENSE) © 2026 reisen7
