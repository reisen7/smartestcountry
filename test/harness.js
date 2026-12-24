// Simulated-DOM test for ext/content.js (current site protocol: hashed picture
// urls under /regions/<flags|shapes>/<hex>.svg|png, localized choice texts).
//
// Verifies the resolver picks the right choice for:
//   flags quiz   kind=flag     flag SVG with id="flag-icons-<cc>" -> country name
//   flags quiz   kind=flagpick flag option SVGs -> names -> match prompt
//   shapes quiz  kind=shape    shape SVG -> sha256 -> __SC_SHAPE_DIGESTS -> cc
//   advanced     rflag/rshape  opaque region hash -> __SC_REGION_NAMES[lang]
//   advanced     rflagpick     region flags in the options, region name in prompt
//   learning     unknown region hash is skipped, and after the reveal (.right)
//                the correct choice text is remembered and clicked next time
// across several page languages. Each button gets a unique rect so the click
// coordinates identify which button the extension chose.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeCrypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const flags = JSON.parse(fs.readFileSync(path.join(ROOT, 'bank', 'flags.json'), 'utf8'));
const shapes = JSON.parse(fs.readFileSync(path.join(ROOT, 'bank', 'shapes.json'), 'utf8'));
const regions = JSON.parse(fs.readFileSync(path.join(ROOT, 'bank', 'regions.json'), 'utf8')).regions;
const digestsSrc = fs.readFileSync(path.join(ROOT, 'ext', 'shape-digests.js'), 'utf8');
const regionDataSrc = fs.readFileSync(path.join(ROOT, 'ext', 'regions-data.js'), 'utf8');
const contentSrc = fs.readFileSync(path.join(ROOT, 'ext', 'content.js'), 'utf8');

// Smartest Country wording of the three picture questions (from its i18n files).
const TPL = {
  en: { flagpick: 'Which is the flag of {0}?', flag: 'Which country flies this flag?', shape: 'Which country is this?' },
  zh: { flagpick: '哪一面是{0}的国旗？', flag: '这是哪个国家的国旗？', shape: '这是哪个国家？' },
  zt: { flagpick: '哪一面是{0}的國旗？', flag: '這是哪個國家的國旗？', shape: '這是哪個國家？' },
  ja: { flagpick: '次の国の国旗はどれ? {0}', flag: 'この国旗はどこの国のもの?', shape: 'この国はどこ?' },
  de: { flagpick: 'Welche Flagge gehört zu: {0}?', flag: 'Welches Land hat diese Flagge?', shape: 'Welches Land ist das?' },
  ru: { flagpick: 'Какой флаг у страны: {0}?', flag: 'Какой стране принадлежит этот флаг?', shape: 'Что это за страна?' },
  ar: { flagpick: 'أيّ هذه الأعلام هو علم: {0}؟', flag: 'أي بلد يرفع هذا العلم؟', shape: 'ما هذه الدولة؟' },
  tr: { flagpick: 'Hangi bayrak bu ülkeye ait: {0}?', flag: 'Bu bayrak hangi ülkeye ait?', shape: 'Bu hangi ülke?' },
  es: { flagpick: '¿Cuál es la bandera de {0}?', flag: '¿De qué país es esta bandera?', shape: '¿Qué país es este?' },
};
const TAG = { en: 'en', zh: 'zh-Hans', zt: 'zh-Hant', ja: 'ja', de: 'de', ru: 'ru', ar: 'ar', tr: 'tr', es: 'es' };

const nameIn = (l, cc) => {
  try {
    return new Intl.DisplayNames([l], { type: 'region' }).of(cc) || cc;
  } catch {
    return cc;
  }
};

// deterministic 10-hex "hash" for a country in a picture url
const hash10 = (kind, cc) => nodeCrypto.createHash('md5').update(kind + ':' + cc).digest('hex').slice(0, 10);
// deterministic 8-hex region hash
const hash8 = (key) => nodeCrypto.createHash('md5').update(key).digest('hex').slice(0, 8);
// synthetic shape svg bytes; its sha256 is registered in the digest map for the case
const shapeSvg = (cc) => `<svg data-test="${cc}"><path d="M0 0h1v1z"/></svg>`;
const sha256 = (s) => nodeCrypto.createHash('sha256').update(s).digest('hex');
const flagSvg = (cc) => `<svg xmlns="http://www.w3.org/2000/svg" id="flag-icons-${cc}" viewBox="0 0 640 480"></svg>`;

function el(tag, props = {}) {
  const node = {
    tag,
    children: [],
    hidden: false,
    disabled: false,
    textContent: '',
    src: '',
    currentSrc: '',
    attrs: {},
    isConnected: true,
    rect: { left: 0, top: 0, width: 10, height: 10 },
    classes: [],
    ...props,
  };
  if (!node.classList) {
    node.classList = {
      contains: (c) => node.classes.includes(c),
      add: (c) => { if (!node.classes.includes(c)) node.classes.push(c); },
      remove: (c) => { node.classes = node.classes.filter((x) => x !== c); },
    };
  }
  node.getAttribute = (k) => (node.attrs[k] == null ? null : node.attrs[k]);
  node.querySelector = (sel) => node.querySelectorAll(sel)[0] || null;
  node.querySelectorAll = (sel) => {
    const parts = sel.split(',').map((s) => s.trim());
    const out = [];
    const walk = (n) => {
      for (const c of n.children || []) {
        const isBtn = c.classes.includes('choice') && parts.some((p) => p.includes('.choice'));
        const isImg = c.tag === 'img' && parts.some((p) => p === 'img');
        if (isBtn || isImg) out.push(c);
        walk(c);
      }
    };
    walk(node);
    return out;
  };
  node.scrollIntoView = () => {};
  node.getBoundingClientRect = () => node.rect;
  return node;
}

const setImg = (node, pathUrl) => {
  const full = 'https://smartestcountry.com' + pathUrl;
  node.attrs.src = pathUrl;
  node.src = full;
  node.currentSrc = full;
};

// Build a page DOM + the fetch fixtures its resolver needs.
// c: { lang, kind, subject (cc string or region entry), options, prompt }
function buildDom(c) {
  const lang = c.lang;
  const siteLang = lang; // TPL keys are site lang codes
  const fixtures = {};
  const extraDigests = {};
  const regionNames = (r) => (r.names && (r.names[siteLang] || r.names.en)) || '';

  const choices = el('div');
  choices.children = c.options.map((o, i) => {
    const b = el('button', { classes: ['choice'] });
    b.rect = { left: 0, top: i * 100, width: 100, height: 40 }; // unique y per button
    if (o.type === 'img') {
      // country flag option (hashed picture)
      const h = hash10('flag', o.cc);
      const p = `/regions/flags/${h}.svg`;
      const im = el('img');
      setImg(im, p);
      fixtures[p] = flagSvg(o.cc.toLowerCase());
      b.children.push(im);
    } else if (o.type === 'rimg') {
      // region flag option (stored pic path)
      const im = el('img');
      setImg(im, o.pic);
      if (/\.svg$/i.test(o.pic)) fixtures[o.pic] = flagSvg((o.of || 'xx').toLowerCase());
      b.children.push(im);
    } else {
      b.textContent = o.text;
    }
    return b;
  });

  const qbox = el('section');
  const qtext = el('p');
  const qflag = el('img', { hidden: true });
  if (c.kind === 'flag') {
    const cc = c.subject.toLowerCase();
    const p = `/regions/flags/${hash10('flag', cc)}.svg`;
    qflag.hidden = false;
    setImg(qflag, p);
    fixtures[p] = flagSvg(cc);
    qtext.textContent = TPL[lang].flag;
  } else if (c.kind === 'shape') {
    const cc = c.subject.toLowerCase();
    const p = `/regions/shapes/${hash10('shape', cc)}.svg`;
    qflag.hidden = false;
    setImg(qflag, p);
    const svg = shapeSvg(cc);
    fixtures[p] = svg;
    extraDigests[sha256(svg)] = cc;
    qtext.textContent = TPL[lang].shape;
  } else if (c.kind === 'rflag' || c.kind === 'rshape') {
    // subject = region entry from bank/regions.json
    const r = c.subject;
    const p = r.pic;
    const dir = c.kind === 'rflag' ? 'flags' : 'shapes';
    const ext = /\.png$/i.test(p) ? 'png' : 'svg';
    const url = `/regions/${dir}/${r.hash}.${ext}`;
    qflag.hidden = false;
    setImg(qflag, url);
    if (ext === 'svg') {
      fixtures[url] = dir === 'flags' ? flagSvg((r.of || 'xx').toLowerCase()) : `<svg data-region="${r.hash}"><path d="M0 0h2v2z"/></svg>`;
    }
    qtext.textContent = c.kind === 'rflag' ? TPL[lang].flag : TPL[lang].shape;
  } else if (c.kind === 'rflagpick') {
    qtext.textContent = TPL[lang].flagpick.replace('{0}', regionNames(c.subject));
  } else {
    qtext.textContent = TPL[lang].flagpick.replace('{0}', nameIn(TAG[lang], c.subject));
  }

  const state = { lang: siteLang, tag: TAG[lang] };
  const document = {
    documentElement: { lang: state.tag, observe() {} },
    getElementById: (id) => ({ qbox, qtext, qflag, choices }[id] || null),
    createElement: (t) => el(t),
  };
  return { document, choices, fixtures, extraDigests, state, regionNames };
}

function makeCtx(dom, storage) {
  if (storage.enabled === undefined) { storage.enabled = true; storage.delayMin = 0; storage.delayMax = 0; }
  const ls = { lang: dom.state.lang };
  const ctx = {
    document: dom.document,
    console: { log() {}, warn() {}, error() {} },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    MutationObserver: class {
      observe() {}
    },
    Intl,
    TextEncoder,
    crypto: nodeCrypto.webcrypto,
    localStorage: {
      getItem: (k) => (k in ls ? ls[k] : null),
      setItem: (k, v) => { ls[k] = String(v); },
    },
    fetch: (url) => {
      const p = String(url).replace(/^https?:\/\/[^/]+/i, '');
      if (p in dom.fixtures) {
        return Promise.resolve({ ok: true, text: () => Promise.resolve(dom.fixtures[p]) });
      }
      return Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve('') });
    },
    chrome: {
      storage: {
        local: {
          get(defaults, cb) {
            const out = { ...defaults };
            if ('learned' in defaults) out.learned = storage.learned || null;
            const extra = {};
            for (const k of Object.keys(defaults)) if (k in storage) extra[k] = storage[k];
            const res = { ...out, ...extra };
            if (cb) cb(res);
            return Promise.resolve(res);
          },
          set(obj) {
            Object.assign(storage, obj);
          },
        },
        onChanged: { addListener() {} },
      },
      runtime: {
        lastError: null,
        sendMessage(msg, cb) {
          if (msg.type === 'click') {
            storage._clicks.push(msg);
            if (cb) cb({ ok: true });
          }
        },
      },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(digestsSrc, ctx, { filename: 'shape-digests.js' });
  ctx.__SC_SHAPE_DIGESTS = Object.assign({}, ctx.__SC_SHAPE_DIGESTS, dom.extraDigests);
  vm.runInContext(regionDataSrc, ctx, { filename: 'regions-data.js' });
  vm.runInContext(contentSrc, ctx, { filename: 'content.js' });
  return ctx;
}

function run(dom, storage = { _clicks: [] }, waitMs = 350) {
  makeCtx(dom, storage);
  return new Promise((resolve) => setTimeout(() => resolve(storage._clicks), waitMs));
}

function pickedIndex(clicks, choices) {
  if (clicks.length !== 1) return -1;
  const y = clicks[clicks.length - 1].y;
  return choices.children.findIndex((b) => b.rect.top < y && y < b.rect.top + b.rect.height);
}

function shuffled(a) {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

function makeCase(lang, kind, pool) {
  const subject = pool[Math.floor(Math.random() * pool.length)].cc;
  const distract = shuffled(pool.filter((x) => x.cc !== subject)).slice(0, 3).map((x) => x.cc);
  const order = shuffled([subject, ...distract]);
  const options =
    kind === 'flagpick'
      ? order.map((cc) => ({ type: 'img', cc }))
      : order.map((cc) => ({ type: 'text', text: nameIn(TAG[lang], cc) }));
  return { lang, kind, subject, options, correctIndex: order.indexOf(subject) };
}

(async () => {
  const langs = Object.keys(TPL);
  const cases = [];
  for (let i = 0; i < 160; i++) cases.push(makeCase(langs[i % langs.length], i % 2 ? 'flag' : 'flagpick', flags));
  for (let i = 0; i < 60; i++) cases.push(makeCase(langs[i % langs.length], 'shape', shapes));

  // Region tests only for languages that have harvested names in the bank.
  const regionLangs = langs.filter((l) => {
    const r = regions.find((x) => x.quiz === 'flag' && x.names && x.names[l]);
    return !!r;
  });

  // Advanced-mode sub-national picture questions: rflag / rshape
  for (const quiz of ['flag', 'shape']) {
    const pool = regions.filter((r) => r.quiz === quiz && regionLangs.every((l) => r.names && r.names[l]));
    for (let i = 0; i < 50 && pool.length >= 4; i++) {
      const subject = pool[Math.floor(Math.random() * pool.length)];
      const distract = shuffled(pool.filter((r) => r.id !== subject.id)).slice(0, 3);
      const order = shuffled([subject, ...distract]);
      const lang = regionLangs[i % regionLangs.length];
      cases.push({
        lang,
        kind: quiz === 'flag' ? 'rflag' : 'rshape',
        subject,
        options: order.map((r) => ({ type: 'text', text: r.names[lang] })),
        correctIndex: order.indexOf(subject),
      });
    }
  }
  // region flagpick variant (prompt names the region, choices are region flags)
  {
    const pool = regions.filter((r) => r.quiz === 'flag' && regionLangs.every((l) => r.names && r.names[l]));
    for (let i = 0; i < 30 && pool.length >= 4; i++) {
      const subject = pool[Math.floor(Math.random() * pool.length)];
      const distract = shuffled(pool.filter((r) => r.id !== subject.id)).slice(0, 3);
      const order = shuffled([subject, ...distract]);
      cases.push({
        lang: regionLangs[i % regionLangs.length],
        kind: 'rflagpick',
        subject,
        options: order.map((r) => ({ type: 'rimg', pic: r.pic })),
        correctIndex: order.indexOf(subject),
      });
    }
  }

  let pass = 0;
  const fails = [];
  for (const c of cases) {
    const dom = buildDom(c);
    const clicks = await run(dom);
    const picked = pickedIndex(clicks, dom.choices);
    if (picked === c.correctIndex) pass++;
    else fails.push({ lang: c.lang, kind: c.kind, subject: typeof c.subject === 'string' ? c.subject : c.subject.id, want: c.correctIndex, got: picked, clicks: clicks.length });
  }

  // Learning test: an unknown region hash must NOT be clicked; after the site
  // reveals the answer (.right) the choice text is stored and used next time.
  let learnOk = true;
  {
    const lang = 'zh';
    const region = { id: 'rflag:deadbeef', hash: 'deadbeef', quiz: 'flag', pic: '/regions/flags/deadbeef.png', names: { en: 'Nowhere', zh: '某地' } };
    const texts = ['甲地区', '乙地区', '丙地区', '丁地区'];
    const order = shuffled([0, 1, 2, 3]);
    const correctIndex = 2;
    const opts = order.map((k) => ({ type: 'text', text: texts[k] }));
    const c = { lang, kind: 'rflag', subject: region, options: opts, correctIndex };
    const dom = buildDom(c);
    const storage = { _clicks: [] };
    await run(dom, storage, 500); // first pass: unknown -> no click, learns after reveal below
    const clickedFirst = pickedIndex(storage._clicks, dom.choices);
    // simulate the reveal: site marks the right button
    dom.choices.children[correctIndex].classList.add('right');
    await new Promise((r) => setTimeout(r, 700));
    const learned = storage.learned && storage.learned.text && storage.learned.text[lang];
    // second pass: new page, same storage, same question
    const dom2 = buildDom(c);
    storage._clicks.length = 0;
    await run(dom2, storage, 400);
    const pickedSecond = pickedIndex(storage._clicks, dom2.choices);
    learnOk = clickedFirst === -1 && !!learned && learned['flags:deadbeef'] === texts[order[correctIndex]] && pickedSecond === correctIndex;
    if (!learnOk) fails.push({ kind: 'learn', clickedFirst, learned, pickedSecond, want: correctIndex });
    else pass++;
    cases.push(c);
  }

  console.log(`pass ${pass}/${cases.length} (region languages: ${regionLangs.join(',')})`);
  for (const f of fails.slice(0, 10)) console.log('FAIL', JSON.stringify(f));
  process.exit(fails.length ? 1 : 0);
})();
