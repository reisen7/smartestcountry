// Content script for smartestcountry.com.
//
// Site question shapes (app.js onQuestion, current c=4/pic=1 protocol):
//   kind = flag     #qflag shows /regions/flags/<hex>.svg|png, #choices are
//                   country-name buttons (localized)
//   kind = flagpick #qflag hidden, #qtext is the "which is the flag of <name>?"
//                   prompt, #choices are buttons with <img src="/regions/flags/<hex>.svg">
//   kind = shape    #qflag shows /regions/shapes/<hex>.svg, #choices are country names
// Advanced mode adds the same shapes for sub-national regions (rflag:<hash> /
// rshape:<hash>): pictures under /regions/<flags|shapes>/<hash>.png|svg and
// localized region names as the choice text.
//
// How the right choice is identified:
//   flag picture   the SVG has id="flag-icons-<cc>" -> cc -> Intl.DisplayNames name
//   shape picture  the bytes equal the canonical /shapes/<cc>.svg -> sha256 ->
//                  __SC_SHAPE_DIGESTS -> cc -> name
//   region picture opaque <8 hex> hash -> __SC_REGION_NAMES (per interface language);
//                  region flag SVGs may also carry flag-icons-<cc>
//   flagpick       every option image is classified the same way and matched
//                  against the name in the prompt
//   unknown        nothing is clicked; when the site reveals the answer (.right)
//                  the correct choice is remembered per language in
//                  chrome.storage.local (learned) for next time. This covers
//                  region questions in languages we have no harvested names for,
//                  and any new picture hash the site introduces.
// Legacy /flags/<cc>.svg and /shapes/<cc>.svg urls are handled as well.

(() => {
  const TAG = '[SC-Auto]';
  const PREF = { enabled: true, delayMin: 450, delayMax: 1200 };
  let enabled = PREF.enabled;
  let delayMin = PREF.delayMin;
  let delayMax = PREF.delayMax;
  const num = (x, d) => {
    const n = Number(x);
    return Number.isFinite(n) && n >= 0 ? n : d;
  };

  const handled = new WeakSet();
  let timer = null;

  // ---- preferences -------------------------------------------------------
  chrome.storage.local.get(PREF, (v) => {
    enabled = v.enabled !== false;
    delayMin = num(v.delayMin, PREF.delayMin);
    delayMax = num(v.delayMax, PREF.delayMax);
    schedule();
  });
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    if (ch.enabled) enabled = ch.enabled.newValue !== false;
    if (ch.delayMin) delayMin = num(ch.delayMin.newValue, PREF.delayMin);
    if (ch.delayMax) delayMax = num(ch.delayMax.newValue, PREF.delayMax);
    if (ch.learned && ch.learned.newValue) learned = ch.learned.newValue;
    schedule();
  });

  // ---- small helpers -----------------------------------------------------
  const norm = (s) => String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
  const pathOf = (u) => String(u || '').replace(/^https?:\/\/[^/]+/i, '');

  // Site language code (localStorage.lang, e.g. en / zh / zt / ja).
  function pageLang() {
    try {
      const l = localStorage.getItem('lang');
      if (l) return String(l);
    } catch {}
    const h = String((document.documentElement && document.documentElement.lang) || 'en').toLowerCase();
    if (h.startsWith('zh-hant') || h.startsWith('zh-tw') || h.startsWith('zh-hk')) return 'zt';
    if (h.startsWith('zh')) return 'zh';
    return h.split('-')[0] || 'en';
  }

  // ---- country names, same source as the site ---------------------------
  let dn = null;
  let dnLang = '';
  function nameOf(cc) {
    const lang = (document.documentElement && document.documentElement.lang) || 'en';
    if (!dn || dnLang !== lang) {
      dnLang = lang;
      try {
        dn = new Intl.DisplayNames([lang], { type: 'region' });
      } catch {
        dn = null;
      }
    }
    const up = String(cc || '').toUpperCase();
    if (!dn) return up;
    try {
      return dn.of(up) || up;
    } catch {
      return up;
    }
  }

  // ---- sub-national regions (Advanced mode) ------------------------------
  // ids are rflag:<8 hex> / rshape:<8 hex>; the hash is opaque, so the
  // hash -> name table comes from regions-data.js (collected from the site,
  // localized names per language).
  function regionName(dir, hash) {
    const g = typeof globalThis !== 'undefined' ? globalThis : self;
    const map = (g && g.__SC_REGION_NAMES) || {};
    const key = (dir === 'flags' ? 'rflag:' : 'rshape:') + String(hash || '').toLowerCase();
    const v = map[key];
    if (!v) return '';
    if (typeof v === 'string') return pageLang() === 'en' ? v : '';
    const lang = pageLang();
    return v[lang] || v.en || '';
  }

  function shapeDigests() {
    const g = typeof globalThis !== 'undefined' ? globalThis : self;
    return (g && g.__SC_SHAPE_DIGESTS) || {};
  }

  // ---- picture fetching / identification --------------------------------
  const fetchCache = new Map();
  function fetchText(url) {
    if (!url) return Promise.resolve('');
    if (fetchCache.has(url)) return fetchCache.get(url);
    const p = (async () => {
      try {
        const r = await fetch(url, { credentials: 'same-origin' });
        if (!r || !r.ok) return '';
        return await r.text();
      } catch {
        return '';
      }
    })();
    fetchCache.set(url, p);
    return p;
  }

  async function sha256Hex(text) {
    try {
      const g = typeof globalThis !== 'undefined' ? globalThis : self;
      const c = g.crypto || (g.msCrypto);
      if (!c || !c.subtle) return '';
      const buf = await c.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      return '';
    }
  }

  // flag-icons SVGs carry id="flag-icons-<cc>" (subdivision ids contain a dash
  // and are rejected on purpose: only plain country codes resolve here).
  function flagCcFromSvg(text) {
    const m = /id="flag-icons-([a-z]{2})"/i.exec(String(text || ''));
    return m ? m[1].toLowerCase() : '';
  }

  // Candidate names (normalized) for a flag picture url, plus a learning key.
  async function namesForFlagPic(url) {
    const out = [];
    let key = '';
    const s = pathOf(url);
    const mr = /\/regions\/flags\/([0-9a-f]{6,20})\.(svg|png)(?:\?|$)/i.exec(s);
    if (mr) {
      const hex = mr[1].toLowerCase();
      key = 'flags:' + hex;
      const rn = regionName('flags', hex);
      if (rn) out.push(norm(rn));
      if (mr[2].toLowerCase() === 'svg') {
        const txt = await fetchText(url);
        const cc = flagCcFromSvg(txt);
        if (cc) out.push(norm(nameOf(cc)));
      }
      return { names: out, key };
    }
    const ml = /\/(flags)\/([a-z]{2})\.svg(?:\?|$)/i.exec(s);
    if (ml) return { names: [norm(nameOf(ml[2]))], key: 'flags:' + ml[2].toLowerCase() };
    return { names: [], key: '' };
  }

  async function namesForShapePic(url) {
    const out = [];
    const s = pathOf(url);
    const mr = /\/regions\/shapes\/([0-9a-f]{6,20})\.(svg|png)(?:\?|$)/i.exec(s);
    if (mr) {
      const hex = mr[1].toLowerCase();
      const key = 'shapes:' + hex;
      if (mr[2].toLowerCase() === 'svg') {
        const txt = await fetchText(url);
        if (txt) {
          const dg = await sha256Hex(txt);
          const cc = dg ? shapeDigests()[dg] : '';
          if (cc) out.push(norm(nameOf(cc)));
        }
      }
      if (!out.length) {
        const rn = regionName('shapes', hex);
        if (rn) out.push(norm(rn));
      }
      return { names: out, key };
    }
    const ml = /\/(shapes)\/([a-z]{2})\.svg(?:\?|$)/i.exec(s);
    if (ml) return { names: [norm(nameOf(ml[2]))], key: 'shapes:' + ml[2].toLowerCase() };
    return { names: [], key: '' };
  }

  // ---- learned fallback (from earlier reveals) ---------------------------
  let learned = { text: {}, pick: {} };
  function loadLearned() {
    try {
      chrome.storage.local.get({ learned: null }, (v) => {
        if (v && v.learned && typeof v.learned === 'object') {
          learned = { text: v.learned.text || {}, pick: v.learned.pick || {} };
        }
      });
    } catch {}
  }
  loadLearned();

  function learnedText(key) {
    if (!key) return '';
    const m = learned.text && learned.text[pageLang()];
    return (m && m[key]) || '';
  }
  function learnedPick(prompt) {
    const m = learned.pick && learned.pick[pageLang()];
    return (m && m[norm(prompt).slice(0, 160)]) || '';
  }
  function saveLearned(section, lang, key, value) {
    if (!section || !key || !value) return;
    if (!learned[section]) learned[section] = {};
    if (!learned[section][lang]) learned[section][lang] = {};
    const bucket = learned[section][lang];
    if (bucket[key] === value) return;
    if (Object.keys(bucket).length >= 1200 && !(key in bucket)) return;
    bucket[key] = value;
    try {
      chrome.storage.local.set({ learned });
    } catch {}
  }

  // ---- choose the button -------------------------------------------------
  function matchTextBtn(btns, wants) {
    const tb = btns.filter((b) => !b.querySelector('img'));
    for (const w of wants) {
      if (!w) continue;
      const exact = tb.find((b) => norm(b.textContent) === w);
      if (exact) return exact;
    }
    let best = null;
    let bestLen = 0;
    for (const w of wants) {
      if (!w) continue;
      for (const b of tb) {
        const t = norm(b.textContent);
        if (t.includes(w) && w.length > bestLen) {
          best = b;
          bestLen = w.length;
        }
      }
    }
    return best;
  }

  // Returns { btn, key, kind } — kind 'pic' or 'pick' for learning, key the
  // question key, btn the choice to click (or null).
  async function resolve() {
    const box = document.getElementById('qbox');
    if (!box || box.hidden) return { btn: null, key: '', kind: '' };
    const wrap = document.getElementById('choices');
    if (!wrap) return { btn: null, key: '', kind: '' };
    const btns = [...wrap.querySelectorAll('button.choice, .choice')];
    if (btns.length < 2) return { btn: null, key: '', kind: '' };

    const qimg = document.getElementById('qflag');
    const imgVisible = qimg && !qimg.hidden && qimg.getAttribute('src');
    const src = imgVisible ? qimg.currentSrc || qimg.src || qimg.getAttribute('src') || '' : '';
    const promptEl = document.getElementById('qtext');
    const prompt = promptEl ? promptEl.textContent : '';

    // 1) A picture is on screen (country or region flag / outline).
    if (src) {
      let info = null;
      if (/\/regions\/flags\/|\/flags\//i.test(src)) info = await namesForFlagPic(src);
      else if (/\/regions\/shapes\/|\/shapes\//i.test(src)) info = await namesForShapePic(src);
      if (info) {
        const wants = [...info.names];
        const lt = learnedText(info.key);
        if (lt) wants.push(norm(lt));
        const hit = matchTextBtn(btns, wants);
        return { btn: hit || null, key: info.key, kind: 'pic' };
      }
      return { btn: null, key: '', kind: '' };
    }

    // 2) flagpick: the prompt names a country (or a region), the choices are flags.
    const flagBtns = btns.filter((b) => b.querySelector('img'));
    if (flagBtns.length && prompt) {
      const np = norm(prompt);
      const wants = []; // { btn, names: [] }
      for (const b of flagBtns) {
        const im = b.querySelector('img');
        const s = im ? im.currentSrc || im.src || im.getAttribute('src') || '' : '';
        const info = await namesForFlagPic(s);
        if (info.names.length) wants.push({ b, names: info.names });
      }
      // learned pick: previous reveal stored the right option's image path
      const lp = learnedPick(prompt);
      if (lp) {
        const hit = flagBtns.find((b) => {
          const im = b.querySelector('img');
          const s = im ? pathOf(im.currentSrc || im.src || im.getAttribute('src')) : '';
          return s === lp;
        });
        if (hit) return { btn: hit, key: '', kind: '' };
      }
      let best = null;
      let bestLen = 0;
      for (const { b, names } of wants) {
        for (const nm of names) {
          if (!nm) continue;
          if (np.includes(nm) && nm.length > bestLen) {
            best = b;
            bestLen = nm.length;
          }
        }
      }
      if (best) return { btn: best, key: '', kind: '' };
      return { btn: null, key: norm(prompt).slice(0, 160), kind: 'pick' };
    }
    return { btn: null, key: '', kind: '' };
  }

  // ---- learn from a reveal when we had no answer -------------------------
  let learn = null; // { sig, kind, key }
  function currentSig() {
    const qimg = document.getElementById('qflag');
    const src = qimg && !qimg.hidden ? qimg.currentSrc || qimg.src || qimg.getAttribute('src') || '' : '';
    const promptEl = document.getElementById('qtext');
    const prompt = promptEl ? promptEl.textContent : '';
    return src ? 'p:' + pathOf(src) : 't:' + prompt;
  }
  function ensureLearn(sig, kind, key) {
    if (!kind || !key) return;
    if (learn && learn.sig === sig) return;
    learn = { sig, kind, key };
    const lang = pageLang();
    let tries = 0;
    const iv = setInterval(() => {
      tries++;
      if (!enabled || !learn || learn.sig !== sig || tries > 80) {
        clearInterval(iv);
        return;
      }
      if (currentSig() !== sig) {
        clearInterval(iv);
        return;
      }
      const wrap = document.getElementById('choices');
      if (!wrap) return;
      const right = [...wrap.querySelectorAll('button.choice, .choice')].find(
        (b) => b.classList && typeof b.classList.contains === 'function' && b.classList.contains('right'),
      );
      if (!right) return;
      clearInterval(iv);
      let val = '';
      if (kind === 'pic') val = String(right.textContent || '').trim();
      else {
        const im = right.querySelector('img');
        val = im ? pathOf(im.currentSrc || im.src || im.getAttribute('src')) : '';
      }
      if (val) saveLearned(kind === 'pic' ? 'text' : 'pick', lang, key, val);
      if (learn && learn.sig === sig) learn = null;
    }, 250);
  }

  // ---- click -------------------------------------------------------------
  function doClick(btn) {
    if (!enabled) return;
    if (!btn.isConnected || btn.disabled) return;
    try {
      btn.scrollIntoView({ block: 'center', inline: 'center' });
    } catch {}
    const r = btn.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    chrome.runtime.sendMessage({ type: 'click', x, y }, (resp) => {
      const failed = chrome.runtime.lastError || !resp || !resp.ok;
      if (failed) {
        // Fallback: call the site's own handler. It answers, but the site marks the
        // answer as coming from a script (f bit 2: no trusted press in the last 1.5s).
        console.warn(TAG, 'trusted click failed, falling back to direct handler', resp);
        try {
          if (typeof btn.onclick === 'function') btn.onclick();
          else btn.click();
        } catch (e) {
          console.warn(TAG, e);
        }
      }
      watchReveal(btn);
    });
  }

  function watchReveal(btn) {
    let tries = 0;
    const step = () => {
      tries++;
      if (!btn.isConnected) return;
      if (btn.classList.contains('right')) {
        chrome.runtime.sendMessage({ type: 'stat', ok: true });
        return;
      }
      if (btn.classList.contains('wrong') || btn.classList.contains('dim')) {
        chrome.runtime.sendMessage({ type: 'stat', ok: false });
        return;
      }
      if (tries < 60) setTimeout(step, 200);
    };
    setTimeout(step, 400);
  }

  // ---- watch for a new question -----------------------------------------
  let busy = false;
  async function tick() {
    if (!enabled || busy) return;
    busy = true;
    try {
      let res = null;
      try {
        res = await resolve();
      } catch (e) {
        console.warn(TAG, e);
      }
      const btn = res && res.btn;
      if (!btn) {
        if (res && res.kind && res.key) ensureLearn(currentSig(), res.kind, res.key);
        return;
      }
      if (handled.has(btn)) return;
      handled.add(btn);
      const lo = Math.min(delayMin, delayMax);
      const hi = Math.max(delayMin, delayMax);
      const delay = lo + Math.random() * Math.max(0, hi - lo);
      console.log(TAG, 'answer in', Math.round(delay), 'ms ->', btn.textContent.trim().slice(0, 40));
      const b = btn;
      setTimeout(() => doClick(b), delay);
    } finally {
      busy = false;
    }
  }

  function schedule() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      tick();
    }, 60);
  }

  const obs = new MutationObserver(schedule);
  obs.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['src', 'hidden', 'class', 'disabled'],
    characterData: true,
  });
  setInterval(tick, 400); // belt and braces (e.g. after the page was restored)
})();
