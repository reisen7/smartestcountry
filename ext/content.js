// Content script for smartestcountry.com.
//
// What the flags / shapes questions look like in the page (app.js onQuestion):
//   kind = flag      #qflag shows /flags/<cc>.svg, #choices are country-name buttons
//   kind = prefix    #qflag hidden, #qtext is the "which is the flag of <name>?" prompt,
//                    #choices are buttons with <img src="/flags/<cc>.svg">
//   kind = shape     #qflag shows /shapes/<cc>.svg, #choices are country-name buttons
//
// In every case the country code in the image url (or in the prompt) is the
// answer: the right choice is the one whose name / flag is that country. Country
// names on the page come from Intl.DisplayNames([document.documentElement.lang]),
// which is what the site itself uses (cname() in app.js), so we compute them the
// same way instead of shipping a name table.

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
    schedule();
  });

  // ---- country names, same source as the site ---------------------------
  let dn = null;
  let dnLang = '';
  function nameOf(cc) {
    const lang = document.documentElement.lang || 'en';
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
  const norm = (s) => String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

  // ---- find the right button --------------------------------------------
  function resolve() {
    const box = document.getElementById('qbox');
    if (!box || box.hidden) return null;
    const wrap = document.getElementById('choices');
    if (!wrap) return null;
    const btns = [...wrap.querySelectorAll('button.choice, .choice')];
    if (btns.length < 2) return null;

    const qimg = document.getElementById('qflag');
    const imgVisible = qimg && !qimg.hidden && qimg.getAttribute('src');
    const src = imgVisible ? qimg.currentSrc || qimg.src || qimg.getAttribute('src') || '' : '';
    const promptEl = document.getElementById('qtext');
    const prompt = promptEl ? promptEl.textContent : '';

    // 1) A country flag or outline is on screen: its cc is in the url.
    const m = src.match(/\/(flags|shapes)\/([a-z]{2})\.svg(?:\?|$)/i);
    if (m) {
      const cc = m[2];
      const want = norm(nameOf(cc));
      const textBtns = btns.filter((b) => !b.querySelector('img'));
      let hit = textBtns.find((b) => norm(b.textContent) === want);
      if (!hit && want) hit = textBtns.find((b) => norm(b.textContent).includes(want));
      if (hit) return hit;
      return null;
    }

    // 2) flagpick: the prompt names a country, the choices are flags.
    const flagBtns = btns.filter((b) => b.querySelector('img'));
    if (flagBtns.length && prompt) {
      const np = norm(prompt);
      let best = null;
      let bestLen = 0;
      for (const b of flagBtns) {
        const im = b.querySelector('img');
        const s = im ? im.currentSrc || im.src || im.getAttribute('src') || '' : '';
        const mm = s.match(/\/flags\/([a-z]{2})\.svg/i);
        if (!mm) continue;
        const nm = norm(nameOf(mm[1]));
        if (!nm) continue;
        if (np.includes(nm) && nm.length > bestLen) {
          best = b;
          bestLen = nm.length;
        }
      }
      if (best) return best;
    }

    return null;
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
  function tick() {
    if (!enabled) return;
    let btn = null;
    try {
      btn = resolve();
    } catch (e) {
      console.warn(TAG, e);
    }
    if (!btn || handled.has(btn)) return;
    handled.add(btn);
    const lo = Math.min(delayMin, delayMax);
    const hi = Math.max(delayMin, delayMax);
    const delay = lo + Math.random() * Math.max(0, hi - lo);
    console.log(TAG, 'answer in', Math.round(delay), 'ms ->', btn.textContent.trim().slice(0, 40));
    const b = btn;
    setTimeout(() => doClick(b), delay);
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
