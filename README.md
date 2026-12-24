# Smartest Country — Flags / Shapes Question Bank + Auto-Answer Extension

**English** | [简体中文](README.zh-CN.md)

Tools for the flags and country-shapes quizzes on `https://smartestcountry.com/`, including the **Advanced** mode sub-national questions (states / provinces / regions / cantons / prefectures).

## Layout

```
bank/   Country banks (257 flags + 176 shapes), the Advanced region bank (221 regions),
        and the generator scripts
ext/    Chrome / Edge extension (MV3): detects flags / shapes / region questions and answers them
test/   Offline tests (simulated DOM): resolver correctness + other question types untouched
```

## Site protocol (what changed)

The site was updated while this repository was in progress (current `version.txt` `1a4ebccb4031053a`,
WS query `c=4&pic=1`). What matters for answering:

- Picture URLs are **hashed** and live under `/regions/`:
  - country flag: `/regions/flags/<10 hex>.svg` (the SVG contains `id="flag-icons-<cc>"`)
  - country outline: `/regions/shapes/<10 hex>.svg` (bytes identical to `/shapes/<cc>.svg`)
  - region flag / outline (Advanced): `/regions/<flags|shapes>/<8 hex>.png|svg`
- Question `id`s for picture questions are hashed too (`flag:<10 hex>`, `shape:<10 hex>`); `flagpick` keeps `flag:<cc>`.
- Answers are only accepted with the per-question nonce `qn` and choice id `cid`; the answer message also carries a behaviour vector (`p`: button offset, hold time, mouse moves, device type) and flag bits. The extension does **not** forge messages — it clicks the site's own buttons with trusted events, so the site's `answer()` fills all of that in.
- Choice texts for countries are localized by the browser-side site (`Intl.DisplayNames`); region names are localized **by the server** according to the session language (`lang`), so they differ per interface language.

## bank/ — the question banks

| File | Contents |
|---|---|
| `flags.json` | 257 entries: `id` (`flag:<cc>`), `cc`, `kind` (flag / flagpick), image URLs, answer, country names in 27 languages |
| `shapes.json` | 176 entries: `id` (`shape:<cc>`), `cc`, image URLs, answer, country names in 27 languages |
| `regions.json` | 221 Advanced-mode regions: `id` (`rflag:<hash>` / `rshape:<hash>`), `hash`, `sub` (state / province / region / canton / prefecture / ukc), `of`, picture path, `names` per language (`en`, `zh`, `zt`) |
| `index.json` | Compact index and metadata |
| `cc_flags.txt` / `cc_shapes.txt` | The country-code lists behind the country banks |
| `build_bank.js` | Rebuilds `flags.json` / `shapes.json` / `index.json`: `node bank/build_bank.js` |
| `build_digests.js` | Downloads `/shapes/<cc>.svg` and writes `ext/shape-digests.js` (sha256 → cc) |
| `build_regions.js` | Rebuilds `ext/regions-data.js` from `regions.json`; also merges new harvests (`import`, `names <lang> <file...>`) |

How the banks were established (verified live):

- Country cc sets are the site's static assets: `/flags/<cc>.svg` (257) and `/shapes/<cc>.svg` (176); putting every id into `play.seen` made the server return ids from that set only, and leaving just 7 out returned those 7 — no gaps.
- The Advanced region hashes are opaque `sha`-like values, so the hash → localized name table was harvested by playing Advanced friend matches (unranked, `priv:true`) with the `seen` list and reading the revealed correct choice in `lang=en`, `lang=zh` and `lang=zt` (221/221 for each).
- Region count harvested: 95 flags-quiz ids + 126 shapes-quiz ids; the full server-side region pool is not known, so any hash outside `regions.json` is skipped at runtime (and learned from the reveal, see below).
- While harvesting, the site rolled out the hashed-picture protocol above; the current pool was confirmed still to contain all 221 collected ids.

## ext/ — the browser extension

`chrome://extensions` (or `edge://extensions`) → enable Developer mode → **Load unpacked** → pick the `ext/` folder.

- `content.js` — only handles flags / shapes / region questions; everything else (general text, math, capitals, sports, history, loading state) is left alone:
  - flag picture: fetch the image text, read `id="flag-icons-<cc>"` → cc → localized name via `Intl.DisplayNames`
  - shape picture: fetch the image text, sha256 → `ext/shape-digests.js` → cc → localized name
  - region picture: opaque hash → `ext/regions-data.js` (`en` / `zh` / `zt` names); for region-flag SVGs the `flag-icons-<cc>` id is used as an extra hint
  - `flagpick`: fetch each option flag image, classify it the same way, pick the option whose name (or region name) appears in the prompt
  - unknown hash: **no click**; when the site reveals the answer (`.right`), the correct choice text / image path is saved per language in `chrome.storage.local.learned` and used the next time the same question appears (covers languages without harvested region names and any new hash the site adds)
- `background.js` — sends CDP input events through `chrome.debugger` (several `mouseMoved` with small gaps, `mousePressed`, then 45–130 ms hold, `mouseReleased`) so the click is `isTrusted === true`. The site's `answer()` drops untrusted clicks and scores the press timing / mouse movement (`f` bits, `p` vector); the CDP path passes these. If attach fails it falls back to `btn.onclick()` (answer still goes through, flagged as non-human).
- `shape-digests.js` / `regions-data.js` — generated data files loaded before `content.js`.
- `popup.html` / `popup.js` — on/off switch, answer delay range (default 450–1200 ms), answered / correct / accuracy stats.

Live-site results (Edge, Chinese UI, one match each): standard flags 5/5, standard shapes 5/5, **Advanced flags 5/5** (incl. 2 region questions), **Advanced shapes 5/5** (incl. 2 region questions).

## test/ — offline tests

```bash
node test/harness.js    # 351 cases: country flags / flagpick / shapes (9 languages) + regions rflag/rshape/rflagpick (en/zh/zt) + the learn-from-reveal path
node test/negative.js   # non-target questions, unknown region hashes, mismatched pictures/options: 0 clicks; 5 controls: 1 click each
```

## Note

The site's **Fair play** rule states that scripted or assisted answers do not count, and a player caught cheating loses the rating gained that way and plays apart from others for a day. This repository is a technical exercise; use it at your own risk.

## License

[MIT](LICENSE) © 2026 reisen7
