// Ensure content.js does nothing on question types it does not own, and still
// answers the current-protocol flags/shapes/region questions (controls).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeCrypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const contentSrc = fs.readFileSync(path.join(ROOT, 'ext', 'content.js'), 'utf8');
const digestsSrc = fs.readFileSync(path.join(ROOT, 'ext', 'shape-digests.js'), 'utf8');
const regionDataSrc = fs.readFileSync(path.join(ROOT, 'ext', 'regions-data.js'), 'utf8');
const regions = JSON.parse(fs.readFileSync(path.join(ROOT, 'bank', 'regions.json'), 'utf8')).regions;
const rflag = regions.find((r) => r.quiz === 'flag' && r.names && r.names.en);
const rshape = regions.find((r) => r.quiz === 'shape' && r.names && r.names.en);
const sha256 = (s) => nodeCrypto.createHash('sha256').update(s).digest('hex');
const flagSvg = (cc) => `<svg xmlns="http://www.w3.org/2000/svg" id="flag-icons-${cc}" viewBox="0 0 640 480"></svg>`;

function el(tag, p = {}) {
  const n = {
    tag, children: [], hidden: false, disabled: false, textContent: '', src: '', currentSrc: '', attrs: {}, isConnected: true,
    rect: { left: 0, top: 0, width: 80, height: 40 },
    classes: [],
    getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (x) => { for (const c of x.children || []) { if ((sel.includes('img') && c.tag === 'img') || (sel.includes('.choice') && c.classes.includes('choice'))) out.push(c); walk(c); } };
      walk(this);
      return out;
    },
    scrollIntoView() {}, getBoundingClientRect() { return this.rect; },
    ...p,
  };
  n.classList = {
    contains: (c) => n.classes.includes(c),
    add: (c) => { if (!n.classes.includes(c)) n.classes.push(c); },
    remove: (c) => { n.classes = n.classes.filter((x) => x !== c); },
  };
  return n;
}

function run(scenario) {
  const fixtures = scenario.fixtures || {};
  const extraDigests = scenario.digests || {};
  const choices = el('div', {});
  choices.children = scenario.buttons.map((b, i) => {
    const btn = el('button', { classes: ['choice'] });
    btn.rect = { left: 0, top: i * 60, width: 80, height: 40 };
    if (b.img) { const im = el('img'); im.tag = 'img'; im.src = b.img; im.currentSrc = b.img; im.attrs.src = b.img; btn.children.push(im); }
    else btn.textContent = b.text;
    return btn;
  });
  const qbox = el('section');
  const qtext = el('p', { textContent: scenario.prompt || '' });
  const qflag = el('img', { hidden: true });
  if (scenario.qflag) { qflag.hidden = false; qflag.src = scenario.qflag; qflag.currentSrc = scenario.qflag; qflag.attrs.src = scenario.qflag; }
  const byId = { qbox, qtext, qflag, choices };
  const document = { documentElement: { lang: scenario.tag || 'zh-Hans', observe() {} }, getElementById: (id) => byId[id] || null, createElement: (t) => el(t) };
  return new Promise((resolve) => {
    const clicks = [];
    const ls = { lang: scenario.lang || 'zh' };
    const ctx = {
      document, console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {}, Intl,
      TextEncoder, crypto: nodeCrypto.webcrypto,
      localStorage: { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); } },
      fetch: (url) => {
        const p = String(url).replace(/^https?:\/\/[^/]+/i, '');
        if (p in fixtures) return Promise.resolve({ ok: true, text: () => Promise.resolve(fixtures[p]) });
        return Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve('') });
      },
      MutationObserver: class { observe() {} },
      chrome: {
        storage: { local: { get(d, cb) { const o = { ...d, enabled: true, delayMin: 0, delayMax: 0, learned: null }; if (cb) cb(o); return Promise.resolve(o); }, set() {} }, onChanged: { addListener() {} } },
        runtime: { lastError: null, sendMessage(m, cb) { if (m.type === 'click') { clicks.push(m); if (cb) cb({ ok: true }); } } },
      },
    };
    vm.createContext(ctx);
    vm.runInContext(digestsSrc, ctx);
    ctx.__SC_SHAPE_DIGESTS = Object.assign({}, ctx.__SC_SHAPE_DIGESTS, extraDigests);
    vm.runInContext(regionDataSrc, ctx);
    vm.runInContext(contentSrc, ctx);
    setTimeout(() => resolve(clicks.length), 450);
  });
}

const cases = [
  { name: '通识文本题', prompt: '根据《圣经》，耶稣的母亲是谁？', qflag: '', buttons: [{ text: '撒拉' }, { text: '路得' }, { text: '以斯帖' }, { text: '马利亚' }] },
  { name: '数学题', prompt: '12 + 2 × 3 = ?', qflag: '', buttons: [{ text: '18' }, { text: '20' }, { text: '14' }, { text: '24' }] },
  { name: '首都题', prompt: 'What is the capital of Finland?', qflag: '', buttons: [{ text: 'Oslo' }, { text: 'Helsinki' }, { text: 'Stockholm' }, { text: 'Tallinn' }] },
  { name: '历史/体育文本题', prompt: 'In which year was the Berlin Wall built?', qflag: '', buttons: [{ text: '1953' }, { text: '1961' }, { text: '1968' }, { text: '1989' }] },
  { name: '进阶行政区（未收录 hash，跳过）', prompt: 'Which region flies this flag?', qflag: 'https://smartestcountry.com/regions/flags/deadbeef.png', buttons: [{ text: 'A' }, { text: 'B' }, { text: 'C' }, { text: 'D' }] },
  { name: '进阶轮廓（未收录 hash，跳过）', prompt: 'Which region is this?', qflag: 'https://smartestcountry.com/regions/shapes/0badf00d.svg', buttons: [{ text: 'A' }, { text: 'B' }, { text: 'C' }, { text: 'D' }] },
  { name: '进阶行政区选旗（未收录 hash，跳过）', prompt: 'Which is the flag of Nowhere?', qflag: '', buttons: [{ img: 'https://smartestcountry.com/regions/flags/deadbeef.png' }, { img: 'https://smartestcountry.com/regions/flags/0badf00d.png' }, { img: 'https://smartestcountry.com/regions/flags/11111111.png' }, { img: 'https://smartestcountry.com/regions/flags/22222222.png' }] },
  { name: '国旗图（SVG 未取到，跳过）', prompt: '这是哪个国家的国旗？', qflag: 'https://smartestcountry.com/regions/flags/aaaaaaaaaa.svg', buttons: [{ text: '肯尼亚' }, { text: '埃塞俄比亚' }, { text: '莱索托' }, { text: '挪威' }] },
  { name: '国旗图（选项文字对不上，跳过）', prompt: '这是哪个国家的国旗？', qflag: 'https://smartestcountry.com/regions/flags/bbbbbbbbbb.svg', fixtures: { '/regions/flags/bbbbbbbbbb.svg': flagSvg('et') }, buttons: [{ text: '肯尼亚' }, { text: '莱索托' }, { text: '挪威' }, { text: '瑞典' }] },
  { name: '选旗题（目标国不在选项里，跳过）', prompt: '哪一面是 Atlantis 的国旗？', qflag: '', fixtures: { '/regions/flags/cccccccccc.svg': flagSvg('cy'), '/regions/flags/dddddddddd.svg': flagSvg('bf') }, buttons: [{ img: 'https://smartestcountry.com/regions/flags/cccccccccc.svg' }, { img: 'https://smartestcountry.com/regions/flags/dddddddddd.svg' }] },
  { name: '空题干 + 无图（加载中）', prompt: '', qflag: '', buttons: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }] },
];

(async () => {
  let fail = 0;
  for (const c of cases) {
    const n = await run(c);
    console.log(`${n === 0 ? 'OK  ' : 'FAIL'} ${c.name} -> clicks=${n}`);
    if (n !== 0) fail++;
  }
  // control: new-protocol country flag picture (svg id="flag-icons-kz") -> 哈萨克斯坦
  {
    const p = '/regions/flags/1111222233.svg';
    const n = await run({ name: 'flag', prompt: '这是哪个国家的国旗？', qflag: 'https://smartestcountry.com' + p, fixtures: { [p]: flagSvg('kz') }, buttons: [{ text: '乌克兰' }, { text: '以色列' }, { text: '巴拿马' }, { text: '哈萨克斯坦' }] });
    console.log(`${n === 1 ? 'OK  ' : 'FAIL'} 对照：国旗图（新协议 hashed svg）-> clicks=${n}`);
    if (n !== 1) fail++;
  }
  // control: new-protocol country shape picture (sha256 -> digest map)
  {
    const p = '/regions/shapes/4444555566.svg';
    const svg = '<svg data-test="kz"><path d="M0 0h1v1z"/></svg>';
    const n = await run({ name: 'shape', prompt: '这是哪个国家？', qflag: 'https://smartestcountry.com' + p, fixtures: { [p]: svg }, digests: { [sha256(svg)]: 'kz' }, buttons: [{ text: '乌克兰' }, { text: '以色列' }, { text: '巴拿马' }, { text: '哈萨克斯坦' }] });
    console.log(`${n === 1 ? 'OK  ' : 'FAIL'} 对照：轮廓图（新协议 hashed svg）-> clicks=${n}`);
    if (n !== 1) fail++;
  }
  // control: flagpick with hashed option flags
  {
    const imgs = { '/regions/flags/aaaa111111.svg': flagSvg('cy'), '/regions/flags/bbbb222222.svg': flagSvg('bf'), '/regions/flags/cccc333333.svg': flagSvg('so'), '/regions/flags/dddd444444.svg': flagSvg('ma') };
    const buttons = Object.keys(imgs).map((p) => ({ img: 'https://smartestcountry.com' + p }));
    const n = await run({ name: 'flagpick', prompt: '哪一面是布基纳法索的国旗？', qflag: '', fixtures: imgs, buttons });
    // expect exactly one click, on the second button (Burkina Faso)
    console.log(`${n === 1 ? 'OK  ' : 'FAIL'} 对照：选旗题（新协议 hashed svg）-> clicks=${n}`);
    if (n !== 1) fail++;
  }
  // control: collected advanced region picture (en names, lang=en)
  {
    const n = await run({ name: 'rflag', lang: 'en', tag: 'en', prompt: 'Which region flies this flag?', qflag: `https://smartestcountry.com${rflag.pic}`, buttons: [{ text: 'Nowhere' }, { text: rflag.names.en }, { text: 'Elsewhere' }, { text: 'Someplace' }] });
    console.log(`${n === 1 ? 'OK  ' : 'FAIL'} 对照：进阶行政区题（已知 hash）-> clicks=${n}`);
    if (n !== 1) fail++;
    const n3 = await run({ name: 'rshape', lang: 'en', tag: 'en', prompt: 'Which region is this?', qflag: `https://smartestcountry.com${rshape.pic}`, buttons: [{ text: 'Nowhere' }, { text: rshape.names.en }, { text: 'Elsewhere' }, { text: 'Someplace' }] });
    console.log(`${n3 === 1 ? 'OK  ' : 'FAIL'} 对照：进阶轮廓题（已知 hash）-> clicks=${n3}`);
    if (n3 !== 1) fail++;
  }
  process.exit(fail ? 1 : 0);
})();
