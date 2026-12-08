// Small built-in pictures (no external files): platform badges and generic gift / sub / coin / bits glyphs.
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const LETTER = { twitch: 'Tw', youtube: 'YT', kick: 'K', tiktok: 'TT' };
  const NAME = { twitch: 'Twitch', youtube: 'YouTube', kick: 'Kick', tiktok: 'TikTok' };

  function svg(viewBox, parts) {
    const el = document.createElementNS(NS, 'svg');
    el.setAttribute('viewBox', viewBox);
    el.setAttribute('aria-hidden', 'true');
    for (const [tag, attrs] of parts) {
      const child = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) child.setAttribute(k, v);
      el.append(child);
    }
    return el;
  }

  const GLYPHS = {
    gift: () => svg('0 0 64 64', [
      ['rect', { x: 8, y: 26, width: 48, height: 32, rx: 4, fill: '#ff5cb8' }],
      ['rect', { x: 5, y: 17, width: 54, height: 12, rx: 3, fill: '#ff8fd0' }],
      ['rect', { x: 28, y: 17, width: 8, height: 41, fill: '#ffe27a' }],
      ['path', { d: 'M32 17c-6-10-18-10-16-2 1 4 9 4 16 2zm0 0c6-10 18-10 16-2-1 4-9 4-16 2z', fill: '#ffe27a' }],
    ]),
    star: () => svg('0 0 64 64', [
      ['circle', { cx: 32, cy: 32, r: 29, fill: '#2a1838', stroke: '#ff5cb8', 'stroke-width': 3 }],
      ['path', { d: 'M32 12l6 13 14 2-10 10 2.5 14L32 44l-12.5 7L22 37 12 27l14-2z', fill: '#ffe27a' }],
    ]),
    coin: () => svg('0 0 64 64', [
      ['circle', { cx: 32, cy: 32, r: 28, fill: '#53fc18' }],
      ['circle', { cx: 32, cy: 32, r: 21, fill: 'none', stroke: '#0b0b0b', 'stroke-width': 3, opacity: 0.35 }],
      ['path', { d: 'M24 20h7v9l8-9h9l-10 11 10 13h-9l-8-10v10h-7z', fill: '#0b0b0b' }],
    ]),
    bits: () => svg('0 0 64 64', [
      ['path', { d: 'M32 4l22 20-22 36L10 24z', fill: '#b48cff' }],
      ['path', { d: 'M32 4l22 20H10z', fill: '#d9c6ff' }],
      ['path', { d: 'M10 24h44L32 60z', fill: '#8a5cff', opacity: 0.85 }],
    ]),
  };

  function platformMark(platform, icons, cls) {
    if (icons && icons[platform]) {
      const img = document.createElement('img');
      img.className = cls;
      img.alt = '';
      img.src = icons[platform];
      return img;
    }
    const b = document.createElement('span');
    b.className = `${cls} badge ${platform}`;
    b.textContent = LETTER[platform] || '?';
    return b;
  }

  // "Drag to move / Done" box shown in move mode (the button ends move mode for every window).
  function editTools() {
    const box = document.createElement('div');
    box.className = 'edit-tools';
    const hint = document.createElement('span');
    hint.textContent = 'Trage pentru a muta';
    const done = document.createElement('button');
    done.type = 'button';
    done.textContent = 'Gata';
    done.addEventListener('click', () => window.layerApi.editDone());
    box.append(hint, done);
    document.addEventListener('keydown', e => {
      if (document.body.classList.contains('editing') && (e.key === 'Escape' || e.key === 'Enter')) window.layerApi.editDone();
    });
    return box;
  }

  window.Glyphs = { GLYPHS, NAME, platformMark, editTools };
})();
