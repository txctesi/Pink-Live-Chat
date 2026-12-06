(() => {
  const bar = document.getElementById('bar');
  const fmt = new Intl.NumberFormat('ro-RO');
  const compact = new Intl.NumberFormat('ro-RO', { notation: 'compact', maximumFractionDigits: 1 });
  const viewers = n => (n == null ? '–' : n >= 10000 ? compact.format(n) : fmt.format(n));

  window.layerApi.on('bar:data', ({ items, icons, scale }) => {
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
  });
})();
