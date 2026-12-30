// Content script for smartestcountry.com.
//
// Site question shapes (app.js onQuestion, version a4ceb468… / protocol c=4&pic=1):
//   The site now delivers pictures INLINE: the question image is a data: URI
//   (m.picData) set as #qflag.src, #qflag[data-pic] keeps the /regions/... path,
//   and country/region outlines are rendered as inline SVG paths in #qsvg
//   (m.shapeSvg = { vb, d: [...] }, #qflag hidden). Choice flags in flagpick are
//   also data: URIs (img.src). Older rooms sent plain URLs.
//
//   kind = flag     #qflag picture (flag) + text name choices
//   kind = flagpick #qtext names a country (or region), #choices are flag <img>
//   kind = shape    #qsvg (inline outline) or #qflag picture + text name choices
//   Advanced mode (rflag / rshape): same shapes with /regions/... and localized
//   region names (server-side per `lang`).
//
// How the right choice is identified:
//   flag picture   the SVG has id="flag-icons-<cc>" -> cc -> Intl.DisplayNames name
//   shape picture  inline #qsvg geometry -> sha256(viewBox|path d...) ->
//                  __SC_SHAPE_SIGS -> cc (or a region id)
//   region picture opaque hash in #qflag[data-pic] -> __SC_REGION_NAMES[lang];
//                  or sha256 of the inline picture bytes -> __SC_REGION_DIGESTS -> id
//   flagpick       every option image is classified the same way (data URI svg
//                  flag-icons id, bytes digest, or legacy URL) and matched against
//                  the name in the prompt
//   unknown        nothing is clicked; when the site reveals the answer (.right)
//                  the correct choice is remembered per language in
//                  chrome.storage.local (learned) for next time.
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
  const G = () => (typeof globalThis !== 'undefined' ? globalThis : self);
  function mapOf(name) {
    const g = G();
    return (g && g[name]) || {};
  }
  function shortHash(s) {
    let h = 0x811c9dc5;
    const str = String(s || '');
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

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
  function regionNameById(id) {
    const map = mapOf('__SC_REGION_NAMES');
    const v = map[id];
    if (!v) return '';
    if (typeof v === 'string') return pageLang() === 'en' ? v : '';
    const lang = pageLang();
    return v[lang] || v.en || '';
  }
  function regionName(dir, hash) {
    const key = (dir === 'flags' ? 'rflag:' : 'rshape:') + String(hash || '').toLowerCase();
    return regionNameById(key);
  }
  function regionIdFromDigest(dg) {
    return dg ? mapOf('__SC_REGION_DIGESTS')[dg] || '' : '';
  }
  function shapeDigestCc(dg) {
    return dg ? mapOf('__SC_SHAPE_DIGESTS')[dg] || '' : '';
  }
  function isRegionId(s) {
    return /^r(flag|shape):/.test(String(s || ''));
  }

  // ---- bytes / hashing ---------------------------------------------------
  function bytesText(bytes) {
    try {
      return new TextDecoder().decode(bytes);
    } catch {
      let s = '';
      for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
      return s;
    }
  }
  function dataUriBytes(src) {
    const m = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)?(;[^,]*)?,([\s\S]*)$/i.exec(String(src || ''));
    if (!m) return null;
    const mime = (m[1] || '').toLowerCase();
    const meta = (m[2] || '').toLowerCase();
    const body = m[3];
    try {
      if (meta.includes('base64')) {
        const bin = atob(body);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return { mime, bytes };
      }
      const txt = decodeURIComponent(body);
      return { mime, bytes: new TextEncoder().encode(txt) };
    } catch {
      return null;
    }
  }
  async function sha256Bytes(bytes) {
    try {
      const c = G().crypto || G().msCrypto;
      if (!c || !c.subtle) return '';
      const buf = await c.subtle.digest('SHA-256', bytes);
      return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      return '';
    }
  }
  async function sha256Text(text) {
    return sha256Bytes(new TextEncoder().encode(String(text || '')));
  }

  // ---- picture fetching / identification (legacy URLs) ------------------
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

  // flag-icons SVGs carry id="flag-icons-<cc>" (subdivision ids contain a dash
  // and are rejected on purpose: only plain country codes resolve here).
  function flagCcFromSvg(text) {
    const m = /id="flag-icons-([a-z]{2})"/i.exec(String(text || ''));
    return m ? m[1].toLowerCase() : '';
  }

  function wantsForPicUrl(url) {
    const out = [];
    let key = '';
    const s = pathOf(url);
    const mr = /\/regions\/(flags|shapes)\/([0-9a-f]{6,20})\.(svg|png)(?:\?|$)/i.exec(s);
    if (mr) {
      const dir = mr[1].toLowerCase();
      const hex = mr[2].toLowerCase();
      key = dir + ':' + hex;
      const rn = regionName(dir, hex);
      if (rn) out.push(norm(rn));
      return { names: out, key, dir, hex, ext: mr[3].toLowerCase() };
    }
    const ml = /\/(flags)\/([a-z]{2})\.svg(?:\?|$)/i.exec(s);
    if (ml) return { names: [norm(nameOf(ml[2]))], key: 'flags:' + ml[2].toLowerCase(), dir: 'flags', hex: ml[2].toLowerCase(), ext: 'svg' };
    const ms = /\/(shapes)\/([a-z]{2})\.svg(?:\?|$)/i.exec(s);
    if (ms) return { names: [norm(nameOf(ms[2]))], key: 'shapes:' + ms[2].toLowerCase(), dir: 'shapes', hex: ms[2].toLowerCase(), ext: 'svg' };
    return { names: [], key: '', dir: '', hex: '', ext: '' };
  }

  // async extra hints for a picture URL (legacy rooms / inline svg fallback)
  async function extraNamesForUrl(url, info) {
    const out = [];
    if (!url || !/\.svg(?:\?|$)/i.test(url)) return out;
    if (info && info.dir === 'flags' && info.ext === 'svg') {
      const txt = await fetchText(url);
      const cc = flagCcFromSvg(txt);
      if (cc) out.push(norm(nameOf(cc)));
      if (txt && !cc) {
        const dg = await sha256Text(txt);
        const id = regionIdFromDigest(dg);
        if (id) {
          const rn = regionNameById(id);
          if (rn) out.push(norm(rn));
        } else {
          const cc2 = shapeDigestCc(dg);
          if (cc2) out.push(norm(nameOf(cc2)));
        }
      }
    } else if (info && info.dir === 'shapes' && info.ext === 'svg') {
      const txt = await fetchText(url);
      if (txt) {
        const dg = await sha256Text(txt);
        const id = regionIdFromDigest(dg);
        if (id) {
          const rn = regionNameById(id);
          if (rn) out.push(norm(rn));
        } else {
          const cc = shapeDigestCc(dg);
          if (cc) out.push(norm(nameOf(cc)));
        }
      }
    }
    return out;
  }

  // ---- current question DOM ---------------------------------------------
  function isShown(el) {
    return !!el && !el.hidden;
  }
  function questionInfo() {
    const qf = document.getElementById('qflag');
    const qs = document.getElementById('qsvg');
    const promptEl = document.getElementById('qtext');
    const prompt = promptEl ? promptEl.textContent : '';
    let picUrl = '';
    let dataSrc = '';
    if (isShown(qf)) {
      dataSrc = qf.currentSrc || qf.src || qf.getAttribute('src') || '';
      let dp = qf.getAttribute('data-pic') || (qf.dataset && qf.dataset.pic) || '';
      if (!/^\/(regions\/(flags|shapes)\/|flags\/|shapes\/)/.test(dp)) dp = '';
      if (!dp && /^\/(regions\/(flags|shapes)\/|flags\/|shapes\/)/.test(dataSrc)) dp = dataSrc;
      picUrl = dp;
    }
    let shape = null;
    if (isShown(qs)) {
      const vb = String(qs.getAttribute('viewBox') || '').trim().replace(/\s+/g, ' ');
      const ds = [...qs.querySelectorAll('path')].map((p) => p.getAttribute('d') || '').filter(Boolean);
      if (vb && ds.length) shape = { vb, ds };
    }
    return { picUrl, dataSrc, shape, prompt };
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

  function imgKey(im) {
    const s = im ? im.currentSrc || im.src || im.getAttribute('src') || '' : '';
    const dp = im ? im.getAttribute('data-pic') || '' : '';
    if (/^\/(regions\/|flags\/|shapes\/)/.test(dp)) return 'p:' + dp;
    if (s && !/^data:/i.test(s)) return 'p:' + pathOf(s);
    if (s) return 'd:' + shortHash(s);
    return '';
  }

  // ---- classify an option image (flagpick) -------------------------------
  async function classifyImg(im) {
    const out = [];
    const s = im ? im.currentSrc || im.src || im.getAttribute('src') || '' : '';
    const dp = im ? im.getAttribute('data-pic') || '' : '';
    const urlPath = /^\/(regions\/|flags\/|shapes\/)/.test(dp) ? dp : /^\/|^https?:/i.test(s) ? s : '';
    if (/^data:/i.test(s)) {
      const du = dataUriBytes(s);
      if (du) {
        if (du.mime.includes('svg') || (!du.mime && du.bytes[0] === 0x3c)) {
          const txt = bytesText(du.bytes);
          const cc = flagCcFromSvg(txt);
          if (cc) out.push(norm(nameOf(cc)));
        }
        const dg = await sha256Bytes(du.bytes);
        if (dg) {
          const id = regionIdFromDigest(dg);
          if (id) {
            const rn = regionNameById(id);
            if (rn) out.push(norm(rn));
          } else {
            const cc2 = shapeDigestCc(dg);
            if (cc2) out.push(norm(nameOf(cc2)));
          }
        }
      }
    }
    if (urlPath) {
      const info = wantsForPicUrl(urlPath);
      out.push(...info.names);
      if (!out.length || (info.dir === 'flags' && info.ext === 'svg')) {
        out.push(...(await extraNamesForUrl(urlPath, info)));
      }
    }
    return out;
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

  // Returns { btn, key, kind } — kind 'pic' or 'pick' for learning.
  async function resolve() {
    const box = document.getElementById('qbox');
    if (!box || box.hidden) return { btn: null, key: '', kind: '' };
    const wrap = document.getElementById('choices');
    if (!wrap) return { btn: null, key: '', kind: '' };
    const btns = [...wrap.querySelectorAll('button.choice, .choice')];
    if (btns.length < 2) return { btn: null, key: '', kind: '' };

    const qi = questionInfo();

    // 1) A picture (or inline shape) is on screen.
    if (qi.picUrl || qi.dataSrc || qi.shape) {
      const wants = [];
      let key = '';

      // 1a) inline shape geometry (#qsvg)
      if (qi.shape) {
        const sig = qi.shape.vb + '|' + qi.shape.ds.join('|');
        const sigHash = await sha256Text(sig);
        key = 's:' + sigHash.slice(0, 32);
        const hit = sigHash ? mapOf('__SC_SHAPE_SIGS')[sigHash] : '';
        if (hit) {
          if (isRegionId(hit)) {
            const rn = regionNameById(hit);
            if (rn) wants.push(norm(rn));
          } else {
            wants.push(norm(nameOf(hit)));
          }
        }
      }

      // 1b) #qflag (data URI and/or URL)
      if (qi.picUrl || qi.dataSrc) {
        let dataDg = '';
        if (qi.picUrl) {
          const info = wantsForPicUrl(qi.picUrl);
          wants.push(...info.names);
          if (info.key) key = info.key;
        }
        if (/^data:/i.test(qi.dataSrc)) {
          const du = dataUriBytes(qi.dataSrc);
          if (du) {
            if (du.mime.includes('svg') || (!du.mime && du.bytes[0] === 0x3c)) {
              const txt = bytesText(du.bytes);
              const cc = flagCcFromSvg(txt);
              if (cc) wants.push(norm(nameOf(cc)));
            }
            dataDg = await sha256Bytes(du.bytes);
            if (dataDg) {
              const id = regionIdFromDigest(dataDg);
              if (id) {
                const rn = regionNameById(id);
                if (rn) wants.push(norm(rn));
              } else {
                const cc2 = shapeDigestCc(dataDg);
                if (cc2) wants.push(norm(nameOf(cc2)));
              }
            }
          }
        } else if (qi.dataSrc && /^\/|^https?:/i.test(qi.dataSrc)) {
          // legacy URL picture: try fetching when the url itself did not resolve
          const info = wantsForPicUrl(qi.dataSrc);
          wants.push(...info.names);
          if (info.key && !key) key = info.key;
          if (!wants.length || (info.dir === 'flags' && info.ext === 'svg')) {
            wants.push(...(await extraNamesForUrl(qi.dataSrc, info)));
          }
        }
        if (!key && dataDg) key = 'd:' + dataDg.slice(0, 32);
      }

      const lt = learnedText(key);
      if (lt) wants.push(norm(lt));
      const hit = matchTextBtn(btns, wants);
      return { btn: hit || null, key, kind: 'pic' };
    }

    // 2) flagpick: the prompt names a country (or a region), the choices are flags.
    const flagBtns = btns.filter((b) => b.querySelector('img'));
    if (flagBtns.length && qi.prompt) {
      const np = norm(qi.prompt);
      const lp = learnedPick(qi.prompt);
      if (lp) {
        const hit = flagBtns.find((b) => {
          const im = b.querySelector('img');
          return imgKey(im) === lp;
        });
        if (hit) return { btn: hit, key: '', kind: '' };
      }
      let best = null;
      let bestLen = 0;
      for (const b of flagBtns) {
        const im = b.querySelector('img');
        const names = await classifyImg(im);
        for (const nm of names) {
          if (!nm) continue;
          if (np.includes(nm) && nm.length > bestLen) {
            best = b;
            bestLen = nm.length;
          }
        }
      }
      if (best) return { btn: best, key: '', kind: '' };
      return { btn: null, key: norm(qi.prompt).slice(0, 160), kind: 'pick' };
    }
    return { btn: null, key: '', kind: '' };
  }

  // ---- learn from a reveal when we had no answer -------------------------
  let learn = null; // { sig, kind, key }
  function currentSig() {
    const qi = questionInfo();
    const qc = document.getElementById('qcount');
    const qcat = document.getElementById('qcat');
    const wrap = document.getElementById('choices');
    const first = wrap && wrap.firstElementChild ? wrap.firstElementChild : null;
    return [
      qc ? qc.textContent : '',
      qcat ? qcat.textContent : '',
      qi.prompt,
      qi.picUrl,
      qi.shape ? qi.shape.vb + ':' + qi.shape.ds.length + ':' + shortHash(qi.shape.ds.join('|')) : '',
      first ? norm(first.textContent) : '',
    ].join('|');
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
        val = imgKey(im);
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
    attributeFilter: ['src', 'hidden', 'class', 'disabled', 'viewBox', 'd', 'data-pic'],
    characterData: true,
  });
  setInterval(tick, 400); // belt and braces (e.g. after the page was restored)
})();
