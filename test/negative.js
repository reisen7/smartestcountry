// Ensure content.js does nothing on question types it does not own, and still
// answers the current-protocol questions (inline data URIs / inline #qsvg).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeCrypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const contentSrc = fs.readFileSync(path.join(ROOT, 'ext', 'content.js'), 'utf8');
const dataFiles = ['shape-digests.js', 'shape-sigs.js', 'region-digests.js', 'regions-data.js'].map((f) => ({
  name: f,
  src: fs.readFileSync(path.join(ROOT, 'ext', f), 'utf8'),
}));
const regions = JSON.parse(fs.readFileSync(path.join(ROOT, 'bank', 'regions.json'), 'utf8')).regions;
const rflag = regions.find((r) => r.quiz === 'flag' && r.names && r.names.en);
const rshape = regions.find((r) => r.quiz === 'shape' && r.names && r.names.en);

const sha256 = (s) => nodeCrypto.createHash('sha256').update(s).digest('hex');
const md5 = (s) => nodeCrypto.createHash('md5').update(s).digest('hex');
const svgDataUri = (svgText) => 'data:image/svg+xml;base64,' + Buffer.from(svgText, 'utf8').toString('base64');
const pngDataUri = (bytes) => 'data:image/png;base64,' + Buffer.from(bytes).toString('base64');
const flagSvg = (cc) => `<svg xmlns="http://www.w3.org/2000/svg" id="flag-icons-${cc}" viewBox="0 0 640 480"><path d="M0 0h1v1z"/></svg>`;
const g = { vb: '0 0 1000 1000', d: 'M0 0L123 500L1 1Z' };
const sigKz = sha256(g.vb + '|' + g.d);
const gReg = { vb: '0 0 1000 1000', d: 'M0 0L456 500L1 1Z' };
const sigReg = sha256(gReg.vb + '|' + gReg.d);

function el(tag, p = {}) {
  const n = {
    tag, children: [], hidden: false, disabled: false, textContent: '', src: '', currentSrc: '', attrs: {}, isConnected: true,
    rect: { left: 0, top: 0, width: 80, height: 40 },
    classes: [],
    ...p,
  };
  n.classList = {
    contains: (c) => n.classes.includes(c),
    add: (c) => { if (!n.classes.includes(c)) n.classes.push(c); },
    remove: (c) => { n.classes = n.classes.filter((x) => x !== c); },
  };
  n.getAttribute = (k) => (n.attrs[k] == null ? null : n.attrs[k]);
  n.querySelector = (sel) => n.querySelectorAll(sel)[0] || null;
  n.querySelectorAll = (sel) => {
    const parts = sel.split(',').map((s) => s.trim());
    const out = [];
    const walk = (x) => {
      for (const c of x.children || []) {
        const isBtn = c.classes.includes('choice') && parts.some((p) => p.includes('.choice'));
        const isImg = c.tag === 'img' && parts.some((p) => p === 'img');
        const isPath = c.tag === 'path' && parts.some((p) => p === 'path');
        if (isBtn || isImg || isPath) out.push(c);
        walk(c);
      }
    };
    walk(n);
    return out;
  };
  n.scrollIntoView = () => {};
  n.getBoundingClientRect = () => n.rect;
  return n;
}

function run(scenario) {
  const fixtures = scenario.fixtures || {};
  const extraDigests = scenario.digests || {};
  const extraRegionDigests = scenario.regionDigests || {};
  const extraSigs = scenario.sigs || {};
  const choices = el('div', {});
  choices.children = scenario.buttons.map((b, i) => {
    const btn = el('button', { classes: ['choice'] });
    btn.rect = { left: 0, top: i * 60, width: 80, height: 40 };
    if (b.img) {
      const im = el('img', { tag: 'img' });
      im.attrs.src = b.img;
      im.src = b.img;
      im.currentSrc = b.img;
      btn.children.push(im);
    } else btn.textContent = b.text;
    return btn;
  });
  const qbox = el('section');
  const qtext = el('p', { textContent: scenario.prompt || '' });
  const qflag = el('img', { hidden: true });
  if (scenario.qflag) {
    qflag.hidden = false;
    qflag.attrs.src = scenario.qflag;
    qflag.src = scenario.qflag;
    qflag.currentSrc = scenario.qflag;
    if (scenario.dataPic) qflag.attrs['data-pic'] = scenario.dataPic;
  }
  const qsvg = el('svg', { hidden: true });
  if (scenario.qsvg) {
    qsvg.hidden = false;
    qsvg.attrs.viewBox = scenario.qsvg.vb;
    const pth = el('path', { tag: 'path' });
    pth.attrs.d = scenario.qsvg.d;
    qsvg.children.push(pth);
  }
  const qcount = el('span', { textContent: '第 1 题，共 5 题' });
  const qcat = el('p', { hidden: true, textContent: '' });
  const byId = { qbox, qtext, qflag, qsvg, choices, qcount, qcat };
  const document = { documentElement: { lang: scenario.tag || 'zh-Hans', observe() {} }, getElementById: (id) => byId[id] || null, createElement: (t) => el(t) };
  return new Promise((resolve) => {
    const clicks = [];
    const ls = { lang: scenario.lang || 'zh' };
    const ctx = {
      document, console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {}, Intl,
      TextEncoder, TextDecoder, atob, crypto: nodeCrypto.webcrypto,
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
    for (const f of dataFiles) vm.runInContext(f.src, ctx);
    ctx.__SC_SHAPE_SIGS = Object.assign({}, ctx.__SC_SHAPE_SIGS, extraSigs);
    ctx.__SC_REGION_DIGESTS = Object.assign({}, ctx.__SC_REGION_DIGESTS, extraRegionDigests);
    ctx.__SC_SHAPE_DIGESTS = Object.assign({}, ctx.__SC_SHAPE_DIGESTS, extraDigests);
    vm.runInContext(contentSrc, ctx);
    setTimeout(() => resolve(clicks.length), 500);
  });
}

const cases = [
  { name: '通识文本题', prompt: '根据《圣经》，耶稣的母亲是谁？', buttons: [{ text: '撒拉' }, { text: '路得' }, { text: '以斯帖' }, { text: '马利亚' }] },
  { name: '数学题', prompt: '12 + 2 × 3 = ?', buttons: [{ text: '18' }, { text: '20' }, { text: '14' }, { text: '24' }] },
  { name: '首都题', prompt: 'What is the capital of Finland?', buttons: [{ text: 'Oslo' }, { text: 'Helsinki' }, { text: 'Stockholm' }, { text: 'Tallinn' }] },
  { name: '历史/体育文本题', prompt: 'In which year was the Berlin Wall built?', buttons: [{ text: '1953' }, { text: '1961' }, { text: '1968' }, { text: '1989' }] },
  // unknown region flag (opaque hash + unknown bytes)
  { name: '进阶行政区旗（未收录 hash，跳过）', prompt: '这是哪个地区的旗帜？', dataPic: '/regions/flags/deadbeef.png', qflag: pngDataUri(Buffer.from('UNKNOWN-PNG-1')), buttons: [{ text: '甲' }, { text: '乙' }, { text: '丙' }, { text: '丁' }] },
  // unknown region outline (inline #qsvg whose geometry is not in the map)
  { name: '进阶轮廓（未收录几何，跳过）', prompt: '这是哪个地区？', qsvg: { vb: '0 0 999 999', d: 'M0 0L7 7Z' }, buttons: [{ text: '甲' }, { text: '乙' }, { text: '丙' }, { text: '丁' }] },
  // unknown country shape geometry
  { name: '轮廓图（未知几何，跳过）', prompt: '这是哪个国家？', qsvg: { vb: '0 0 1 1', d: 'M0 0Z' }, buttons: [{ text: '乌克兰' }, { text: '以色列' }, { text: '巴拿马' }, { text: '哈萨克斯坦' }] },
  // unknown region flagpick (options unknown pngs)
  { name: '进阶行政区选旗（未收录 hash，跳过）', prompt: '哪一面是 Nowhere 的旗帜？', buttons: [{ img: pngDataUri(Buffer.from('u1')) }, { img: pngDataUri(Buffer.from('u2')) }, { img: pngDataUri(Buffer.from('u3')) }, { img: pngDataUri(Buffer.from('u4')) }] },
  // flag picture whose data URI cannot be decoded / has no hint
  { name: '国旗图（无任何线索，跳过）', prompt: '这是哪个国家的国旗？', qflag: pngDataUri(Buffer.from('unknown-flag')), buttons: [{ text: '肯尼亚' }, { text: '埃塞俄比亚' }, { text: '莱索托' }, { text: '挪威' }] },
  // flag picture resolves to et but options do not include it -> skip
  { name: '国旗图（选项文字对不上，跳过）', prompt: '这是哪个国家的国旗？', qflag: svgDataUri(flagSvg('et')), buttons: [{ text: '肯尼亚' }, { text: '莱索托' }, { text: '挪威' }, { text: '瑞典' }] },
  // flagpick: target not among options -> skip
  { name: '选旗题（目标国不在选项里，跳过）', prompt: '哪一面是 Atlantis 的国旗？', buttons: [{ img: svgDataUri(flagSvg('cy')) }, { img: svgDataUri(flagSvg('bf')) }, { img: svgDataUri(flagSvg('so')) }, { img: svgDataUri(flagSvg('ma')) }] },
  { name: '空题干 + 无图（加载中）', prompt: '', buttons: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }] },
];

(async () => {
  let fail = 0;
  for (const c of cases) {
    const n = await run(c);
    console.log(`${n === 0 ? 'OK  ' : 'FAIL'} ${c.name} -> clicks=${n}`);
    if (n !== 0) fail++;
  }
  // control: inline country flag (data URI svg id=flag-icons-kz) -> 哈萨克斯坦
  {
    const n = await run({ prompt: '这是哪个国家的国旗？', qflag: svgDataUri(flagSvg('kz')), dataPic: '/regions/flags/1111222233.svg', buttons: [{ text: '乌克兰' }, { text: '以色列' }, { text: '巴拿马' }, { text: '哈萨克斯坦' }] });
    console.log(`${n === 1 ? 'OK  ' : 'FAIL'} 对照：国旗图（内联 data URI）-> clicks=${n}`);
    if (n !== 1) fail++;
  }
  // control: inline country outline (#qsvg geometry signature)
  {
    const n = await run({ prompt: '这是哪个国家？', qsvg: g, sigs: { [sigKz]: 'kz' }, buttons: [{ text: '乌克兰' }, { text: '以色列' }, { text: '巴拿马' }, { text: '哈萨克斯坦' }] });
    console.log(`${n === 1 ? 'OK  ' : 'FAIL'} 对照：轮廓图（内联 #qsvg）-> clicks=${n}`);
    if (n !== 1) fail++;
  }
  // control: flagpick with inline option flags
  {
    const buttons = ['cy', 'bf', 'so', 'ma'].map((cc) => ({ img: svgDataUri(flagSvg(cc)) }));
    const n = await run({ prompt: '哪一面是布基纳法索的国旗？', buttons });
    console.log(`${n === 1 ? 'OK  ' : 'FAIL'} 对照：选旗题（内联 data URI）-> clicks=${n}`);
    if (n !== 1) fail++;
  }
  // control: known region flag via data-pic hash (en)
  {
    const p = `/regions/flags/${rflag.hash}.png`;
    const n = await run({ lang: 'en', tag: 'en', prompt: 'Which region flies this flag?', qflag: pngDataUri(Buffer.from('SOMEPNG')), dataPic: p, buttons: [{ text: 'Nowhere' }, { text: rflag.names.en }, { text: 'Elsewhere' }, { text: 'Someplace' }] });
    console.log(`${n === 1 ? 'OK  ' : 'FAIL'} 对照：进阶行政区旗（已知 hash）-> clicks=${n}`);
    if (n !== 1) fail++;
  }
  // control: known region outline via inline #qsvg geometry
  {
    const n = await run({ lang: 'en', tag: 'en', prompt: 'Which region is this?', qsvg: gReg, sigs: { [sigReg]: rshape.id }, buttons: [{ text: 'Nowhere' }, { text: rshape.names.en }, { text: 'Elsewhere' }, { text: 'Someplace' }] });
    console.log(`${n === 1 ? 'OK  ' : 'FAIL'} 对照：进阶轮廓（内联 #qsvg）-> clicks=${n}`);
    if (n !== 1) fail++;
  }
  process.exit(fail ? 1 : 0);
})();
