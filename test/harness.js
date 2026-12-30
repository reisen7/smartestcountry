// Simulated-DOM test for ext/content.js (current site protocol a4ceb468…:
// pictures delivered inline as data: URIs / inline #qsvg paths, plus an option
// for legacy /regions/... URLs).
//
// Verifies the resolver picks the right choice for:
//   flags quiz   kind=flag     inline SVG data URI (flag-icons-<cc>) & legacy URL
//   flags quiz   kind=flagpick inline flag data URIs & legacy option URLs
//   shapes quiz  kind=shape    inline #qsvg geometry (signature) & legacy URL
//   advanced     rflag/rshape  region hash in #qflag[data-pic], picture bytes
//                              digest, or inline #qsvg geometry -> localized name
//   advanced     rflagpick     region flag options as inline PNG data URIs
//   learning     unknown picture is skipped; after the reveal (.right) the
//                correct choice is remembered and clicked next time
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
const dataFiles = ['shape-digests.js', 'shape-sigs.js', 'region-digests.js', 'regions-data.js'].map((f) => ({
  name: f,
  src: fs.readFileSync(path.join(ROOT, 'ext', f), 'utf8'),
}));
const contentSrc = fs.readFileSync(path.join(ROOT, 'ext', 'content.js'), 'utf8');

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
const sha256 = (s) => nodeCrypto.createHash('sha256').update(s).digest('hex');
const md5 = (s) => nodeCrypto.createHash('md5').update(s).digest('hex');
const hash10 = (kind, cc) => md5(kind + ':' + cc).slice(0, 10);
const b64 = (buf) => Buffer.from(buf).toString('base64');
const svgDataUri = (svgText) => 'data:image/svg+xml;base64,' + b64(Buffer.from(svgText, 'utf8'));
const pngDataUri = (bytes) => 'data:image/png;base64,' + b64(bytes);
const flagSvg = (cc) => `<svg xmlns="http://www.w3.org/2000/svg" id="flag-icons-${cc}" viewBox="0 0 640 480"><path d="M0 0h1v1z"/></svg>`;
// unique synthetic shape geometry per subject key
const shapeGeom = (key) => ({ vb: '0 0 1000 1000', d: 'M0 0L' + (parseInt(md5(key).slice(0, 4), 16) % 997) + ' 500L1 1Z' });
const shapeSig = (g) => sha256(g.vb + '|' + g.d);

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
        const isPath = c.tag === 'path' && parts.some((p) => p === 'path');
        if (isBtn || isImg || isPath) out.push(c);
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

const setAttrSrc = (node, attrVal, resolved) => {
  node.attrs.src = attrVal;
  node.src = resolved || attrVal;
  node.currentSrc = resolved || attrVal;
};

// Build the page DOM + the data the resolver needs (new protocol structure).
function buildDom(c) {
  const lang = c.lang;
  const siteLang = lang;
  const fixtures = {};
  const extraSigs = {};
  const extraRegionDigests = {};
  const extraShapeDigests = {};
  const regionName = (r) => (r.names && (r.names[siteLang] || r.names.en)) || '';

  const choices = el('div');
  choices.children = c.options.map((o, i) => {
    const b = el('button', { classes: ['choice'] });
    b.rect = { left: 0, top: i * 100, width: 100, height: 40 };
    if (o.type === 'img') {
      const im = el('img');
      const h = hash10('flag', o.cc);
      const p = `/regions/flags/${h}.svg`;
      if (o.legacy) {
        setAttrSrc(im, p, 'https://smartestcountry.com' + p);
        fixtures[p] = flagSvg(o.cc.toLowerCase());
      } else {
        setAttrSrc(im, svgDataUri(flagSvg(o.cc.toLowerCase())));
      }
      b.children.push(im);
    } else if (o.type === 'rimg') {
      const im = el('img');
      if (o.legacy) {
        setAttrSrc(im, o.pic, 'https://smartestcountry.com' + o.pic);
        if (/\.svg$/i.test(o.pic)) fixtures[o.pic] = flagSvg('zz');
      } else {
        // inline PNG whose bytes digest maps back to the region id
        const bytes = Buffer.from('SCREGION:' + o.rid);
        extraRegionDigests[sha256(bytes)] = o.rid;
        setAttrSrc(im, pngDataUri(bytes));
      }
      b.children.push(im);
    } else {
      b.textContent = o.text;
    }
    return b;
  });

  const qbox = el('section');
  const qtext = el('p');
  const qflag = el('img', { hidden: true });
  const qsvg = el('svg', { hidden: true });
  const qcount = el('span', { textContent: c.qcount || '第 1 题，共 5 题' });
  const qcat = el('p', { hidden: true, textContent: '' });

  if (c.kind === 'flag') {
    const cc = c.subject.toLowerCase();
    const p = `/regions/flags/${hash10('flag', cc)}.svg`;
    qflag.hidden = false;
    qflag.attrs['data-pic'] = p;
    qflag.dataset = { pic: p };
    if (c.legacy) {
      setAttrSrc(qflag, p, 'https://smartestcountry.com' + p);
      fixtures[p] = flagSvg(cc);
    } else {
      setAttrSrc(qflag, svgDataUri(flagSvg(cc)));
    }
    qtext.textContent = TPL[lang].flag;
  } else if (c.kind === 'shape') {
    const cc = c.subject.toLowerCase();
    if (c.legacy) {
      const p = `/regions/shapes/${hash10('shape', cc)}.svg`;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000"><path fill="#f3f0e3" fill-rule="evenodd" d="M0 0L1 1Z"/></svg>`;
      qflag.hidden = false;
      qflag.attrs['data-pic'] = p;
      qflag.dataset = { pic: p };
      setAttrSrc(qflag, p, 'https://smartestcountry.com' + p);
      fixtures[p] = svg;
      extraShapeDigests[sha256(svg)] = cc;
    } else {
      const g = shapeGeom('shape:' + cc);
      extraSigs[shapeSig(g)] = cc;
      qsvg.hidden = false;
      qsvg.attrs.viewBox = g.vb;
      const pth = el('path');
      pth.attrs.d = g.d;
      qsvg.children.push(pth);
    }
    qtext.textContent = TPL[lang].shape;
  } else if (c.kind === 'rflag') {
    const r = c.subject;
    const dir = 'flags';
    qflag.hidden = false;
    if (c.mode === 'digest') {
      // no data-pic: identified by the bytes digest only
      const bytes = Buffer.from('SCREGION:' + r.id);
      extraRegionDigests[sha256(bytes)] = r.id;
      setAttrSrc(qflag, pngDataUri(bytes));
    } else {
      const p = `/regions/${dir}/${r.hash}.png`;
      qflag.attrs['data-pic'] = p;
      qflag.dataset = { pic: p };
      if (c.mode === 'svg') {
        const sp = `/regions/${dir}/${r.hash}.svg`;
        qflag.attrs['data-pic'] = sp;
        qflag.dataset = { pic: sp };
        setAttrSrc(qflag, svgDataUri(flagSvg('zz')));
      } else {
        setAttrSrc(qflag, pngDataUri(Buffer.from('SOMEUNKNOWNPNG:' + r.hash)));
      }
    }
    qtext.textContent = TPL[lang].flag;
  } else if (c.kind === 'rshape') {
    const r = c.subject;
    const g = shapeGeom(r.id);
    extraSigs[shapeSig(g)] = r.id;
    qsvg.hidden = false;
    qsvg.attrs.viewBox = g.vb;
    const pth = el('path');
    pth.attrs.d = g.d;
    qsvg.children.push(pth);
    qtext.textContent = TPL[lang].shape;
  } else if (c.kind === 'rflagpick') {
    qtext.textContent = TPL[lang].flagpick.replace('{0}', regionName(c.subject));
  } else {
    qtext.textContent = TPL[lang].flagpick.replace('{0}', nameIn(TAG[lang], c.subject));
  }

  const state = { lang: siteLang, tag: TAG[lang] };
  const document = {
    documentElement: { lang: state.tag, observe() {} },
    getElementById: (id) => ({ qbox, qtext, qflag, qsvg, choices, qcount, qcat }[id] || null),
    createElement: (t) => el(t),
  };
  return { document, choices, fixtures, extraSigs, extraRegionDigests, extraShapeDigests, state };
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
    TextDecoder,
    atob,
    crypto: nodeCrypto.webcrypto,
    localStorage: {
      getItem: (k) => (k in ls ? ls[k] : null),
      setItem: (k, v) => { ls[k] = String(v); },
    },
    fetch: (url) => {
      const p = String(url).replace(/^https?:\/\/[^/]+/i, '');
      if (p in dom.fixtures) return Promise.resolve({ ok: true, text: () => Promise.resolve(dom.fixtures[p]) });
      return Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve('') });
    },
    chrome: {
      storage: {
        local: {
          get(defaults, cb) {
            const out = { ...defaults };
            for (const k of Object.keys(defaults)) if (k in storage) out[k] = storage[k];
            if (cb) cb(out);
            return Promise.resolve(out);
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
  for (const f of dataFiles) vm.runInContext(f.src, ctx, { filename: f.name });
  ctx.__SC_SHAPE_SIGS = Object.assign({}, ctx.__SC_SHAPE_SIGS, dom.extraSigs);
  ctx.__SC_REGION_DIGESTS = Object.assign({}, ctx.__SC_REGION_DIGESTS, dom.extraRegionDigests);
  ctx.__SC_SHAPE_DIGESTS = Object.assign({}, ctx.__SC_SHAPE_DIGESTS, dom.extraShapeDigests);
  vm.runInContext(contentSrc, ctx, { filename: 'content.js' });
  return ctx;
}

function run(dom, storage = { _clicks: [] }, waitMs = 450) {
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

function makeCase(lang, kind, pool, legacy) {
  const subject = pool[Math.floor(Math.random() * pool.length)].cc;
  const distract = shuffled(pool.filter((x) => x.cc !== subject)).slice(0, 3).map((x) => x.cc);
  const order = shuffled([subject, ...distract]);
  const options =
    kind === 'flagpick'
      ? order.map((cc) => ({ type: 'img', cc, legacy }))
      : order.map((cc) => ({ type: 'text', text: nameIn(TAG[lang], cc) }));
  return { lang, kind, subject, options, correctIndex: order.indexOf(subject), legacy };
}

(async () => {
  const langs = Object.keys(TPL);
  const cases = [];
  for (let i = 0; i < 160; i++) {
    const lang = langs[i % langs.length];
    const legacy = i % 5 === 0; // 1/5 of country cases use the old URL form
    cases.push(makeCase(lang, i % 2 ? 'flag' : 'flagpick', flags, legacy));
  }
  for (let i = 0; i < 60; i++) {
    const lang = langs[i % langs.length];
    cases.push(makeCase(lang, 'shape', shapes, i % 6 === 0));
  }

  // region tests only for languages with harvested names in the bank
  const regionLangs = langs.filter((l) => regions.some((x) => x.quiz === 'flag' && x.names && x.names[l]));
  const regPool = (quiz) => regions.filter((r) => r.quiz === quiz && regionLangs.every((l) => r.names && r.names[l]));

  // rflag: hash in data-pic / bytes digest / svg
  {
    const pool = regPool('flag');
    const modes = [undefined, 'digest', 'svg'];
    for (let i = 0; i < 40 && pool.length >= 4; i++) {
      const subject = pool[Math.floor(Math.random() * pool.length)];
      const distract = shuffled(pool.filter((r) => r.id !== subject.id)).slice(0, 3);
      const order = shuffled([subject, ...distract]);
      const lang = regionLangs[i % regionLangs.length];
      cases.push({
        lang,
        kind: 'rflag',
        mode: modes[i % modes.length],
        subject,
        options: order.map((r) => ({ type: 'text', text: r.names[lang] })),
        correctIndex: order.indexOf(subject),
      });
    }
  }
  // rshape: inline #qsvg geometry
  {
    const pool = regPool('shape');
    for (let i = 0; i < 40 && pool.length >= 4; i++) {
      const subject = pool[Math.floor(Math.random() * pool.length)];
      const distract = shuffled(pool.filter((r) => r.id !== subject.id)).slice(0, 3);
      const order = shuffled([subject, ...distract]);
      const lang = regionLangs[i % regionLangs.length];
      cases.push({
        lang,
        kind: 'rshape',
        subject,
        options: order.map((r) => ({ type: 'text', text: r.names[lang] })),
        correctIndex: order.indexOf(subject),
      });
    }
  }
  // rflagpick: region flag options as inline PNG data URIs (digest) or legacy URLs
  {
    const pool = regPool('flag');
    for (let i = 0; i < 30 && pool.length >= 4; i++) {
      const subject = pool[Math.floor(Math.random() * pool.length)];
      const distract = shuffled(pool.filter((r) => r.id !== subject.id)).slice(0, 3);
      const order = shuffled([subject, ...distract]);
      const lang = regionLangs[i % regionLangs.length];
      const legacy = i % 4 === 0;
      cases.push({
        lang,
        kind: 'rflagpick',
        subject,
        options: order.map((r) => ({ type: 'rimg', pic: r.pic, rid: r.id, legacy })),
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

  // Learning test: an unknown inline picture must NOT be clicked; after the
  // site reveals the answer (.right) the choice text is stored and used next time.
  let learnOk = true;
  {
    const lang = 'zh';
    const texts = ['甲地区', '乙地区', '丙地区', '丁地区'];
    const order = shuffled([0, 1, 2, 3]);
    const correctIndex = 2;
    const opts = order.map((k) => ({ type: 'text', text: texts[k] }));
    // synthetic unknown flag picture: data URI, no data-pic, no known digest
    const mkDom = () => {
      const choices = el('div');
      choices.children = opts.map((o, i) => {
        const b = el('button', { classes: ['choice'] });
        b.rect = { left: 0, top: i * 100, width: 100, height: 40 };
        b.textContent = o.text;
        return b;
      });
      const qbox = el('section');
      const qtext = el('p', { textContent: '这是哪个地区的旗帜？' });
      const qflag = el('img', { hidden: false });
      setAttrSrc(qflag, pngDataUri(Buffer.from('COMPLETELY-UNKNOWN-PICTURE')));
      const qsvg = el('svg', { hidden: true });
      const qcount = el('span', { textContent: '第 4 题，共 5 题' });
      const qcat = el('p', { hidden: true, textContent: '' });
      const document = {
        documentElement: { lang: 'zh-Hans', observe() {} },
        getElementById: (id) => ({ qbox, qtext, qflag, qsvg, choices, qcount, qcat }[id] || null),
        createElement: (t) => el(t),
      };
      return { document, choices, fixtures: {}, extraSigs: {}, extraRegionDigests: {}, extraShapeDigests: {}, state: { lang, tag: 'zh-Hans' } };
    };
    const dom = mkDom();
    const storage = { _clicks: [] };
    await run(dom, storage, 500);
    const clickedFirst = pickedIndex(storage._clicks, dom.choices);
    dom.choices.children[correctIndex].classList.add('right');
    await new Promise((r) => setTimeout(r, 700));
    const learned = storage.learned && storage.learned.text && storage.learned.text[lang];
    const dom2 = mkDom();
    storage._clicks.length = 0;
    await run(dom2, storage, 450);
    const pickedSecond = pickedIndex(storage._clicks, dom2.choices);
    learnOk = clickedFirst === -1 && !!learned && Object.values(learned)[0] === texts[order[correctIndex]] && pickedSecond === correctIndex;
    if (!learnOk) fails.push({ kind: 'learn', clickedFirst, learned, pickedSecond, want: correctIndex });
    else pass++;
    cases.push({});
  }

  console.log(`pass ${pass}/${cases.length} (region languages: ${regionLangs.join(',')})`);
  for (const f of fails.slice(0, 10)) console.log('FAIL', JSON.stringify(f));
  process.exit(fails.length ? 1 : 0);
})();
