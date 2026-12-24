// Ensure content.js does nothing on question types it does not own.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const contentSrc = fs.readFileSync(path.join(ROOT, 'ext', 'content.js'), 'utf8');

function el(tag, p = {}) {
  const n = {
    tag, children: [], hidden: false, disabled: false, textContent: '', src: '', currentSrc: '', attrs: {}, isConnected: true,
    rect: { left: 0, top: 0, width: 80, height: 40 },
    classes: ['choice'],
    classList: { contains: () => false, add() {}, remove() {} },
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
  return n;
}

function run(scenario) {
  const choices = el('div', {});
  choices.children = scenario.buttons.map((b, i) => {
    const btn = el('button', { classes: ['choice'] });
    btn.rect = { left: 0, top: i * 60, width: 80, height: 40 };
    if (b.img) { const im = el('img'); im.tag = 'img'; im.src = b.img; im.attrs.src = b.img; btn.children.push(im); }
    else btn.textContent = b.text;
    return btn;
  });
  const qbox = el('section');
  const qtext = el('p', { textContent: scenario.prompt || '' });
  const qflag = el('img', { hidden: true });
  if (scenario.qflag) { qflag.hidden = false; qflag.src = scenario.qflag; qflag.attrs.src = scenario.qflag; }
  const byId = { qbox, qtext, qflag, choices };
  const document = { documentElement: { lang: 'zh-Hans', observe() {} }, getElementById: (id) => byId[id] || null, createElement: (t) => el(t) };
  return new Promise((resolve) => {
    const clicks = [];
    const ctx = {
      document, console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {}, Intl,
      MutationObserver: class { observe() {} },
      chrome: {
        storage: { local: { get(d, cb) { const o = { ...d, enabled: true, delayMin: 0, delayMax: 0 }; if (cb) cb(o); return Promise.resolve(o); }, set() {} }, onChanged: { addListener() {} } },
        runtime: { lastError: null, sendMessage(m, cb) { if (m.type === 'click') { clicks.push(m); if (cb) cb({ ok: true }); } } },
      },
    };
    vm.createContext(ctx);
    vm.runInContext(contentSrc, ctx);
    setTimeout(() => resolve(clicks.length), 300);
  });
}

const cases = [
  { name: '通识文本题', prompt: '根据《圣经》，耶稣的母亲是谁？', qflag: '', buttons: [{ text: '撒拉' }, { text: '路得' }, { text: '以斯帖' }, { text: '马利亚' }] },
  { name: '数学题', prompt: '12 + 2 × 3 = ?', qflag: '', buttons: [{ text: '18' }, { text: '20' }, { text: '14' }, { text: '24' }] },
  { name: '首都题', prompt: 'What is the capital of Finland?', qflag: '', buttons: [{ text: 'Oslo' }, { text: 'Helsinki' }, { text: 'Stockholm' }, { text: 'Tallinn' }] },
  { name: '历史/体育文本题', prompt: 'In which year was the Berlin Wall built?', qflag: '', buttons: [{ text: '1953' }, { text: '1961' }, { text: '1968' }, { text: '1989' }] },
  { name: '进阶国旗（子行政区 hash 图）', prompt: 'Which province flies this flag?', qflag: 'https://smartestcountry.com/regions/flags/a8408d7e.svg', buttons: [{ text: '安大略' }, { text: '魁北克' }, { text: '不列颠哥伦比亚' }, { text: '阿尔伯塔' }] },
  { name: '进阶轮廓（子行政区 hash 图）', prompt: 'Which region is this?', qflag: 'https://smartestcountry.com/regions/shapes/dc7d0e0e.svg', buttons: [{ text: '瓦隆' }, { text: '佛兰德' }, { text: '布鲁塞尔' }, { text: '列日' }] },
  { name: '进阶国旗（地区名选题旗 hash）', prompt: 'Which is the flag of 安大略?', qflag: '', buttons: [{ img: 'https://smartestcountry.com/regions/flags/11111111.svg' }, { img: 'https://smartestcountry.com/regions/flags/22222222.svg' }, { img: 'https://smartestcountry.com/regions/flags/33333333.svg' }, { img: 'https://smartestcountry.com/regions/flags/44444444.svg' }] },
  { name: '空题干 + 无图（加载中）', prompt: '', qflag: '', buttons: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }] },
];

(async () => {
  let fail = 0;
  for (const c of cases) {
    const n = await run(c);
    console.log(`${n === 0 ? 'OK  ' : 'FAIL'} ${c.name} -> clicks=${n}`);
    if (n !== 0) fail++;
  }
  // control: a real flag question must still be answered
  const n = await run({ name: 'flag', prompt: '这是哪个国家的国旗？', qflag: 'https://smartestcountry.com/flags/kz.svg', buttons: [{ text: '乌克兰' }, { text: '以色列' }, { text: '巴拿马' }, { text: '哈萨克斯坦' }] });
  console.log(`${n === 1 ? 'OK  ' : 'FAIL'} 对照：国旗题 -> clicks=${n}`);
  if (n !== 1) fail++;
  process.exit(fail ? 1 : 0);
})();
