// Service worker: turns "click at (x, y)" messages from the content script into
// trusted input events (Input.dispatchMouseEvent over chrome.debugger), and keeps
// the on/off + statistics in chrome.storage.local.
//
// A plain element.click() from javascript is isTrusted === false and the site
// ignores it (answer() in app.js returns when e.isTrusted === false), so the
// click has to come from the browser's input pipeline. CDP is the only way an
// extension can do that.

const attached = new Set();
const attaching = new Map();

chrome.debugger.onDetach.addListener((source) => {
  if (source && source.tabId != null) attached.delete(source.tabId);
});
chrome.tabs.onRemoved.addListener((tabId) => attached.delete(tabId));

function attach(tabId) {
  if (attached.has(tabId)) return Promise.resolve(true);
  if (!attaching.has(tabId)) {
    const p = chrome.debugger
      .attach({ tabId }, '1.3')
      .then(() => {
        attached.add(tabId);
        return true;
      })
      .catch(() => false)
      .finally(() => attaching.delete(tabId));
    attaching.set(tabId, p);
  }
  return attaching.get(tabId);
}

async function trustedClick(tabId, x, y) {
  const ok = await attach(tabId);
  if (!ok) return { ok: false, reason: 'attach-failed' };
  const cmd = (method, params) => chrome.debugger.sendCommand({ tabId }, method, params);
  try {
    // The site counts trusted mousemove events since the question appeared (it wants
    // at least two), and remembers the last trusted press to tell a human click from
    // a scripted one. Move a little, then press and release.
    const jitter = () => (Math.random() - 0.5) * 6;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    await cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x - 24 + jitter(), y: y - 16 + jitter(), button: 'none', buttons: 0 });
    await sleep(12 + Math.random() * 18);
    await cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x - 8 + jitter(), y: y - 6 + jitter(), button: 'none', buttons: 0 });
    await sleep(12 + Math.random() * 18);
    await cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + jitter(), y: y + jitter(), button: 'none', buttons: 0 });
    await sleep(10 + Math.random() * 16);
    await cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
    await sleep(30 + Math.random() * 60);
    await cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
    // The site records how long the button was held (p[2]) and flags a click
    // that took no time at all.
    await sleep(45 + Math.random() * 85);
    await cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
    return { ok: true };
  } catch (e) {
    attached.delete(tabId);
    return { ok: false, reason: String(e && e.message ? e.message : e) };
  }
}

async function bumpStat(ok) {
  const { answered = 0, correct = 0 } = await chrome.storage.local.get({ answered: 0, correct: 0 });
  await chrome.storage.local.set({ answered: answered + 1, correct: correct + (ok ? 1 : 0) });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !sender || !sender.tab) return;
  const tabId = sender.tab.id;
  if (msg.type === 'click') {
    trustedClick(tabId, Math.round(msg.x), Math.round(msg.y)).then(sendResponse);
    return true; // async
  }
  if (msg.type === 'stat') {
    bumpStat(!!msg.ok).then(() => sendResponse({ ok: true }));
    return true;
  }
});
