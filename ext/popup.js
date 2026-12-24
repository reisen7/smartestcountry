const $ = (id) => document.getElementById(id);

function render(v) {
  $('enabled').checked = v.enabled !== false;
  $('delayMin').value = v.delayMin == null ? 450 : v.delayMin;
  $('delayMax').value = v.delayMax == null ? 1200 : v.delayMax;
  const a = Number(v.answered) || 0;
  const c = Number(v.correct) || 0;
  $('answered').textContent = String(a);
  $('correct').textContent = String(c);
  $('rate').textContent = a ? Math.round((c / a) * 100) + '%' : '–';
}

chrome.storage.local
  .get({ enabled: true, delayMin: 450, delayMax: 1200, answered: 0, correct: 0 })
  .then(render);

chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local') return;
  chrome.storage.local
    .get({ enabled: true, delayMin: 450, delayMax: 1200, answered: 0, correct: 0 })
    .then(render);
});

$('enabled').addEventListener('change', (e) => {
  chrome.storage.local.set({ enabled: e.target.checked });
});

for (const id of ['delayMin', 'delayMax']) {
  $(id).addEventListener('change', () => {
    let v = Math.max(0, Math.round(Number($(id).value) || 0));
    if (id === 'delayMin' && v > 10000) v = 10000;
    if (id === 'delayMax' && v > 10000) v = 10000;
    $(id).value = v;
    chrome.storage.local.set({ [id]: v });
  });
}

$('reset').addEventListener('click', () => {
  chrome.storage.local.set({ answered: 0, correct: 0 });
});
