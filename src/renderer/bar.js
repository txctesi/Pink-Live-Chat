(() => {
  const bar = document.getElementById('bar');
  const fmt = new Intl.NumberFormat('ro-RO');
  const compact = new Intl.NumberFormat('ro-RO', { notation: 'compact', maximumFractionDigits: 1 });
  const viewers = n => (n == null ? '–' : n >= 10000 ? compact.format(n) : fmt.format(n));

  const editTools = window.Glyphs.editTools();
  let last = { items: [], icons: {}, scale: 1 };
  let editing = false;
  const SAMPLE = [{ platform: 'tiktok', viewers: 128 }, { platform: 'youtube', viewers: 42 },
    { platform: 'twitch', viewers: 17 }, { platform: 'kick', viewers: 5 }];

  window.layerApi.on('layer:edit', e => {
    editing = !!e.on;
    document.body.classList.toggle('editing', editing);
    if (editing) document.body.append(editTools); else editTools.remove();
    render({ ...last, scale: e.barScale || last.scale, icons: e.icons || last.icons });
  });
  window.layerApi.on('layer:style', e => render({ ...last, scale: e.barScale || last.scale }));
  window.layerApi.on('bar:data', data => { last = data; render(data); });

  function render({ items, icons, scale }) {
    if (editing && !(items || []).length) items = SAMPLE;
    document.documentElement.style.setProperty('--s', String(scale || 1));
    bar.textContent = '';
    for (const it of items || []) {
      const pill = document.createElement('div');
      pill.className = `pill ${it.platform}`;
      pill.title = `${window.Glyphs.NAME[it.platform] || it.platform}${it.handle ? ' · ' + it.handle : ''}`;
      pill.append(window.Glyphs.platformMark(it.platform, icons, 'picon'));
      const eye = document.createElement('span');
      eye.className = 'eye';
      eye.textContent = '👁';
      const n = document.createElement('span');
      n.className = 'count';
      n.textContent = viewers(it.viewers);
      pill.append(eye, n);
      bar.append(pill);
    }
  }
})();
