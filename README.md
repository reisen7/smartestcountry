# Smartest Country — Flags / Shapes Question Bank + Auto-Answer Extension

**English** | [简体中文](README.zh-CN.md)

Tools for the flags and country-shapes quizzes on `https://smartestcountry.com/`.

## Layout

```
bank/   Complete question bank (JSON): 257 flags + 176 country shapes, plus the generator script
ext/    Chrome / Edge extension (MV3): detects flags / shapes questions and answers them
test/   Offline tests (simulated DOM): resolver correctness + other question types untouched
```

## bank/ — the question bank

| File | Contents |
|---|---|
| `flags.json` | 257 entries: `id` (`flag:<cc>`), `cc`, `kind` (both directions: flag / flagpick), image URLs, correct answer, country names in 27 languages |
| `shapes.json` | 176 entries: `id` (`shape:<cc>`), `cc`, image URLs, correct answer, country names in 27 languages |
| `index.json` | Compact index and metadata |
| `cc_flags.txt` / `cc_shapes.txt` | The country-code lists behind the bank (one lowercase cc per line) |
| `build_bank.js` | Rebuilds the JSON from the cc lists + `Intl.DisplayNames`: `node bank/build_bank.js` |

How the bank was established (all verified live):

- Question ids are deterministic: `flag:<cc>` / `shape:<cc>`. Both directions share one id per country (`kind=flag` shows a flag and asks for the country name; `kind=flagpick` names a country and asks for its flag).
- The right choice is always the option whose cc matches the cc inside the id.
- The cc set is exactly the site's static assets: `/flags/<cc>.svg` (257) and `/shapes/<cc>.svg` (176). Putting every id into `play.seen` made the server return ids from that set only; leaving just 7 out made it return those 7 alone — so the bank has no gaps.
- Images are public SVGs: `https://smartestcountry.com/flags/<cc>.svg`, `https://smartestcountry.com/shapes/<cc>.svg`.
- Sub-national region questions in Advanced mode (`/regions/flags|shapes/<hash>.svg`) are not covered; they would need separate collection.

## ext/ — the browser extension

`chrome://extensions` (or `edge://extensions`) → enable Developer mode → **Load unpacked** → pick the `ext/` folder.

- `content.js`: only handles flags / shapes questions. Picture questions read the cc from `#qflag`'s `/flags|shapes/<cc>.svg`; flag-pick questions match the country name in the prompt (computed on the fly with `Intl.DisplayNames` in the page language, same source as the site). Every other question type (general text, math, capitals, sports, history, advanced sub-national) is left alone.
- `background.js`: sends CDP input events through `chrome.debugger` (several `mouseMoved` + `mousePressed` / `mouseReleased`) so the click is `isTrusted === true` — the site's `answer()` drops untrusted clicks and tracks trusted mouse movement and press timing.
- `popup.html` / `popup.js`: on/off switch, answer delay range (default 450–1200 ms), answered / correct / accuracy stats.
- See `ext/README.md` for details.

Live-site results (verified earlier, one ranked match per quiz): flags quiz 5/5 correct (728 pts), shapes quiz 5/5 correct (721 pts).

## test/ — offline tests

```bash
node test/harness.js    # 220 cases x 8 languages: flags both directions + shapes, all pick the right option
node test/negative.js   # general / math / capitals / sports-history / advanced regions / loading: 0 clicks
```

## Note

The site's **Fair play** rule states that scripted or assisted answers do not count, and a player caught cheating loses the rating gained that way and plays apart from others for a day. This repository is a technical exercise; use it at your own risk.

## License

[MIT](LICENSE) © 2026 reisen7
