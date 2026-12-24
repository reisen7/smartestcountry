// Simulated-DOM test for ext/content.js.
// Verifies the resolver picks the right choice for:
//   flags quiz kind=flag     (country name buttons, flag image on screen)
//   flags quiz kind=flagpick (flag buttons, country named in the prompt)
//   shapes quiz kind=shape   (country name buttons, outline on screen)
// across several page languages. Each button gets a unique rect so the click
// coordinates identify which button the extension chose.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const flags = JSON.parse(fs.readFileSync(path.join(ROOT, 'bank', 'flags.json'), 'utf8'));
const shapes = JSON.parse(fs.readFileSync(path.join(ROOT, 'bank', 'shapes.json'), 'utf8'));

// Smartest Country wording of the three picture questions (from its i18n files).
const TPL = {
  en: { flagpick: 'Which is the flag of {0}?', flag: 'Which country flies this flag?', shape: 'Which country is this?' },
  zh: { flagpick: '哪一面是{0}的国旗？', flag: '这是哪个国家的国旗？', shape: '这是哪个国家？' },
  ja: { flagpick: '次の国の国旗はどれ? {0}', flag: 'この国旗はどこの国のもの?', shape: 'この国はどこ?' },
  de: { flagpick: 'Welche Flagge gehört zu: {0}?', flag: 'Welches Land hat diese Flagge?', shape: 'Welches Land ist das?' },
  ru: { flagpick: 'Какой флаг у страны: {0}?', flag: 'Какой стране принадлежит этот флаг?', shape: 'Что это за страна?' },
  ar: { flagpick: 'أيّ هذه الأعلام هو علم: {0}؟', flag: 'أي بلد يرفع هذا العلم؟', shape: 'ما هذه الدولة؟' },
  tr: { flagpick: 'Hangi bayrak bu ülkeye ait: {0}?', flag: 'Bu bayrak hangi ülkeye ait?', shape: 'Bu hangi ülke?' },
  es: { flagpick: '¿Cuál es la bandera de {0}?', flag: '¿De qué país es esta bandera?', shape: '¿Qué país es este?' },
};
const TAG = { en: 'en', zh: 'zh-Hans', ja: 'ja', de: 'de', ru: 'ru', ar: 'ar', tr: 'tr', es: 'es' };

const nameIn = (l, cc) => {
  try {
    return new Intl.DisplayNames([l], { type: 'region' }).of(cc) || cc;
  } catch {
    return cc;
  }
};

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
    classList: { contains: () => false, add() {}, remove() {} },
    getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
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
      walk(this);
      return out;
    },
    scrollIntoView() {},
    getBoundingClientRect() { return this.rect; },
    ...props,
  };
  return node;
}

function buildDom({ lang, kind, subject, options }) {
  const choices = el('div');
  choices.children = options.map((o, i) => {
    const b = el('button', { classes: ['choice'] });
    b.rect = { left: 0, top: i * 100, width: 100, height: 40 }; // unique y per button
    if (o.type === 'img') {
      const im = el('img');
      im.src = `https://smartestcountry.com/flags/${o.cc.toLowerCase()}.svg`;
      im.currentSrc = im.src;
      im.attrs.src = im.src;
      b.children.push(im);
    } else {
      b.textContent = o.text;
    }
    return b;
  });
  const qbox = el('section');
  const qtext = el('p');
  const qflag = el('img', { hidden: true });
  if (kind === 'flag' || kind === 'shape') {
    const dir = kind === 'flag' ? 'flags' : 'shapes';
    const url = `https://smartestcountry.com/${dir}/${subject.toLowerCase()}.svg`;
    qflag.hidden = false;
    qflag.attrs.src = `/${dir}/${subject.toLowerCase()}.svg`;
    qflag.src = url;
    qflag.currentSrc = url;
    qtext.textContent = kind === 'flag' ? TPL[lang].flag : TPL[lang].shape;
  } else {
    qtext.textContent = TPL[lang].flagpick.replace('{0}', nameIn(TAG[lang], subject));
  }
  const byId = { qbox, qtext, qflag, choices };
  const document = {
    documentElement: { lang: TAG[lang], observe() {} },
    getElementById: (id) => byId[id] || null,
    createElement: (t) => el(t),
  };
  return { document, choices };
}

function run(contentSrc, document) {
  return new Promise((resolve) => {
    const clicks = [];
    const storage = { enabled: true, delayMin: 0, delayMax: 0 };
    const ctx = {
      document,
      console: { log() {}, warn() {}, error() {} },
      setTimeout,
      clearTimeout,
      setInterval: () => 0,
      clearInterval: () => {},
      MutationObserver: class {
        observe() {}
      },
      Intl,
      chrome: {
        storage: {
          local: {
            get(defaults, cb) {
              const out = { ...defaults, ...storage };
              if (cb) cb(out);
              return Promise.resolve(out);
            },
            set() {},
          },
          onChanged: { addListener() {} },
        },
        runtime: {
          lastError: null,
          sendMessage(msg, cb) {
            if (msg.type === 'click') {
              clicks.push(msg);
              if (cb) cb({ ok: true });
            }
          },
        },
      },
    };
    vm.createContext(ctx);
    vm.runInContext(contentSrc, ctx, { filename: 'content.js' });
    setTimeout(() => resolve(clicks), 300);
  });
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
  const contentSrc = fs.readFileSync(path.join(ROOT, 'ext', 'content.js'), 'utf8');
  const langs = Object.keys(TPL);
  const cases = [];
  for (let i = 0; i < 160; i++) cases.push(makeCase(langs[i % langs.length], i % 2 ? 'flag' : 'flagpick', flags));
  for (let i = 0; i < 60; i++) cases.push(makeCase(langs[i % langs.length], 'shape', shapes));

  let pass = 0;
  const fails = [];
  for (const c of cases) {
    const dom = buildDom(c);
    const clicks = await run(contentSrc, dom.document);
    let picked = -1;
    if (clicks.length === 1) {
      const y = clicks[0].y;
      picked = dom.choices.children.findIndex((b) => b.rect.top < y && y < b.rect.top + b.rect.height);
    }
    if (picked === c.correctIndex) pass++;
    else fails.push({ lang: c.lang, kind: c.kind, subject: c.subject, want: c.correctIndex, got: picked, clicks: clicks.length });
  }
  console.log(`pass ${pass}/${cases.length}`);
  for (const f of fails.slice(0, 10)) console.log('FAIL', JSON.stringify(f));
  process.exit(fails.length ? 1 : 0);
})();
