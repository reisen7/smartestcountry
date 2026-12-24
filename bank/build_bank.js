// Build the complete flags / shapes question bank of smartestcountry.com.
// Question ids are deterministic: flag:<cc> / shape:<cc>. The cc set is the set of
// existing /flags/<cc>.svg and /shapes/<cc>.svg assets (verified: with every id in
// play.seen the server returns ids from this set only, and with only 7 left out it
// returns those 7 alone).
const fs = require('fs');
const path = require('path');
const LANGS = ['en','es','pt','fr','de','nl','tr','ru','ar','he','hi','id','ja','ko','it','zh-Hans','zh-Hant','pl','cs','sv','sr-Latn','hr','th','fa','uk','vi','mn'];
const readList = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8').trim().split(/\s+/).filter(Boolean).map((s) => s.toLowerCase()).sort();

function namesFor(cc) {
  const out = {};
  for (const l of LANGS) {
    try { out[l] = new Intl.DisplayNames([l], { type: 'region' }).of(cc) || cc; }
    catch { out[l] = cc; }
  }
  return out;
}

function build(dir, prefix, kinds, listFile) {
  const ccs = readList(listFile);
  return ccs.map((cc) => {
    const up = cc.toUpperCase();
    const imgPath = `/${dir}/${cc}.svg`;
    return {
      id: `${prefix}:${cc}`,
      cc: up,
      kind: kinds,
      img: `https://smartestcountry.com${imgPath}`,
      imgPath,
      answer: up,
      names: namesFor(up),
    };
  });
}

const flags = build('flags', 'flag', ['flag', 'flagpick'], 'cc_flags.txt');
const shapes = build('shapes', 'shape', ['shape'], 'cc_shapes.txt');
const write = (n, v) => fs.writeFileSync(path.join(__dirname, n), JSON.stringify(v, null, 1));
write('flags.json', flags);
write('shapes.json', shapes);
write('index.json', {
  generatedAt: new Date().toISOString(),
  source: 'https://smartestcountry.com',
  notes: {
    ids: 'flag:<cc> = flags quiz, both directions share one id (kind=flag: show flag pick country name; kind=flagpick: name a country pick its flag). shape:<cc> = shapes quiz.',
    answer: 'The right choice is always the one whose cc (or flag code) equals the cc inside the id.',
    pool: { flags: flags.length, shapes: shapes.length },
    languages: LANGS,
  },
  flags: flags.map((x) => ({ id: x.id, cc: x.cc, en: x.names.en })),
  shapes: shapes.map((x) => ({ id: x.id, cc: x.cc, en: x.names.en })),
});
console.log('flags', flags.length, 'shapes', shapes.length);
console.log(JSON.stringify(flags.find((x) => x.cc === 'CN'), null, 1).slice(0, 500));
