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

The site changed again while this repository was in progress (current `version.txt` `a4ceb4687a753b7d`,
WS query `c=4&pic=1`). What matters for answering:

- **Pictures are now delivered inline** (to make URL scraping pointless):
  - flag question: `#qflag.src` is a `data:image/svg+xml;base64,…` URI (`m.picData`), while
    `#qflag[data-pic]` still records the `/regions/flags/<hex>.svg` path;
  - outline question (country or region): rendered as inline SVG paths in `#qsvg`
    (`m.shapeSvg = { vb, d: [...] }`, `#qflag` hidden);
  - `flagpick` option flags: each choice `<img src="data:image/svg+xml;base64,…">` (`c.picData`).
- The `/regions/...` assets and their hashes are unchanged from the previous update
  (flags quiz `flag:<10 hex>` / shape `shape:<10 hex>` picture ids; region `rflag:` / `rshape:` ids), and older rooms still send plain URLs.
- Answers only count with the per-question nonce `qn` and choice id `cid`; the answer message also carries a behaviour vector (`p`) and flag bits. The extension does **not** forge messages — it clicks the site's own buttons with trusted events, so the site's `answer()` fills all of that in.
- Ranked matches additionally require a Cloudflare Turnstile pass (the site's own verification sheet; unranked casual play does not). That is between the player and the site and is unrelated to this extension.

## bank/ — the question banks

| File | Contents |
|---|---|
| `flags.json` | 257 entries: `id` (`flag:<cc>`), `cc`, `kind` (flag / flagpick), image URLs, answer, country names in 27 languages |
| `shapes.json` | 176 entries: `id` (`shape:<cc>`), `cc`, image URLs, answer, country names in 27 languages |
| `regions.json` | 221 Advanced-mode regions: `id` (`rflag:<hash>` / `rshape:<hash>`), `hash`, `sub`, `of`, picture path, `names` per language (`en`, `zh`, `zt`) |
| `index.json` | Compact index and metadata |
| `cc_flags.txt` / `cc_shapes.txt` | The country-code lists behind the country banks |
| `build_bank.js` | Rebuilds `flags.json` / `shapes.json` / `index.json`: `node bank/build_bank.js` |
| `build_regions.js` | Rebuilds `ext/regions-data.js` from `regions.json`; merges harvests (`import`, `names <lang> <file...>`) |
| `build_digests.js` | Writes `ext/shape-digests.js`: sha256 of `/shapes/<cc>.svg` bytes → cc |
| `build_assets.js` | Writes `ext/shape-sigs.js` (302 outline geometry signatures → cc / region id) and `ext/region-digests.js` (221 region picture byte digests → region id) |

How the banks were established (verified live):

- Country cc sets are the site's static assets: `/flags/<cc>.svg` (257) and `/shapes/<cc>.svg` (176); `play.seen` enumeration showed no gaps.
- The Advanced region hashes are opaque, so the hash → localized name table was harvested from Advanced friend matches in `lang=en`, `lang=zh` and `lang=zt` (221/221 each; 95 flags-quiz + 126 shapes-quiz ids). Hashes outside `regions.json` are skipped at runtime and learned from the reveal.

## ext/ — the browser extension

`chrome://extensions` (or `edge://extensions`) → enable Developer mode → **Load unpacked** → pick the `ext/` folder.

- `content.js` — only handles flags / shapes / region questions; everything else is left alone:
  - flag picture: decode the inline SVG data URI and read `id="flag-icons-<cc>"` → cc → localized name via `Intl.DisplayNames` (legacy URL rooms: fetch the URL instead)
  - outline picture: hash the `#qsvg` geometry (`<viewBox>|<path d>...`) → `ext/shape-sigs.js` → cc (or region id)
  - region picture: opaque hash in `#qflag[data-pic]` → `ext/regions-data.js` (`en`/`zh`/`zt` names); or sha256 of the decoded picture bytes → `ext/region-digests.js` → region id; region flag SVGs also carry `flag-icons-<cc>`
  - `flagpick`: classify every option image the same way (inline data URI / digest / legacy URL) and pick the option whose name appears in the prompt
  - unknown picture: **no click**; when the site reveals the answer (`.right`), the correct choice is saved per language in `chrome.storage.local.learned` and used next time
- `background.js` — sends CDP input events through `chrome.debugger` (moves with gaps, `mousePressed`, 45–130 ms hold, `mouseReleased`) so the click is `isTrusted === true`. Falls back to `btn.onclick()` if attach fails.
- `shape-digests.js`, `shape-sigs.js`, `region-digests.js`, `regions-data.js` — generated data files loaded before `content.js`.
- `popup.html` / `popup.js` — on/off switch, answer delay range (default 450–1200 ms), answered / correct / accuracy stats.

Verification: offline tests below all pass; in addition an Edge integration check on the live page with the site's current DOM structure (inline data URIs and inline `#qsvg`) verified 7/7 scenarios produce trusted clicks on the right button (country flag, flagpick, country outline, region flag by hash, region outline, region flagpick, learn-from-reveal). A full ranked match could not be replayed automatically from this machine because the site's Turnstile pass verification does not complete here; earlier ranked matches (before the Turnstile requirement) scored 5/5 in all four modes.

## test/ — offline tests

```bash
node test/harness.js    # 331 cases: inline data-URI flags/flagpick/shapes (9 languages), legacy URLs, regions rflag/rshape/rflagpick (en/zh/zt), learn-from-reveal
node test/negative.js   # 12 non-target / unknown / mismatched scenarios: 0 clicks; 5 controls: 1 click each
```

## Note

The site's **Fair play** rule states that scripted or assisted answers do not count, and a player caught cheating loses the rating gained that way and plays apart from others for a day. This repository is a technical exercise; use it at your own risk.

## License

[MIT](LICENSE) © 2026 reisen7
