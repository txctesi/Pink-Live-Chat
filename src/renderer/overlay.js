// Overlay renderer: shows the merged chat. Text is only ever inserted with textContent.
(() => {
  const api = window.overlayApi;
  const chat = document.getElementById('chat');
  const edit = document.getElementById('edit');
  const LETTER = { twitch: 'Tw', youtube: 'YT', kick: 'K', tiktok: 'TT' };
  const NAME = { twitch: 'Twitch', youtube: 'YouTube', kick: 'Kick', tiktok: 'TikTok' };
  let cfg = { bgOpacity: 0.55, fontSize: 17, maxMessages: 10, lifetime: 45, showIcons: true, useColors: true };
  let icons = {};

  function applySettings(s) {
    cfg = { ...cfg, ...s };
    const root = document.documentElement.style;
    root.setProperty('--bg-alpha', String(cfg.bgOpacity));
    root.setProperty('--font-size', `${cfg.fontSize}px`);
    document.body.classList.toggle('no-icons', !cfg.showIcons);
    trim();
  }

  function platformMark(platform) {
    if (icons[platform]) {
      const img = document.createElement('img');
      img.className = 'icon';
      img.alt = NAME[platform] || platform;
      img.src = icons[platform];
      return img;
    }
    const b = document.createElement('span');
    b.className = `badge ${platform}`;
    b.textContent = LETTER[platform] || '?';
    b.title = NAME[platform] || platform;
    return b;
  }

  function remove(li) {
    if (!li.isConnected || li.classList.contains('out')) return;
    li.classList.add('out');
    setTimeout(() => li.remove(), 650);
  }

  function trim() {
    const items = [...chat.children].filter(li => !li.classList.contains('out'));
    const extra = items.length - cfg.maxMessages;
    for (let i = 0; i < extra; i++) items[i].remove();
  }

  function add(m, { animate = true } = {}) {
    if (!m || typeof m.text !== 'string') return;
    const li = document.createElement('li');
    li.className = `msg ${m.platform}${m.kind === 'super' ? ' super' : ''}`;
    if (!animate) li.style.animation = 'none';
    li.append(platformMark(m.platform));
    const body = document.createElement('div');
    body.className = 'body';
    const author = document.createElement('span');
    author.className = 'author';
    author.textContent = m.author;
    if (cfg.useColors && m.color) author.style.color = m.color;
    body.append(author);
    if (m.amount) {
      const amount = document.createElement('span');
      amount.className = 'amount';
      amount.textContent = m.amount;
      body.append(amount);
    }
    body.append(document.createTextNode(m.text));
    li.append(body);
    chat.append(li);
    trim();
    if (cfg.lifetime > 0) {
      const left = cfg.lifetime * 1000 - (Date.now() - (m.ts || Date.now()));
      if (left <= 0) li.remove(); else setTimeout(() => remove(li), left);
    }
  }

  api.on('overlay:settings', applySettings);
  api.on('overlay:icons', i => { icons = i || {}; });
  api.on('overlay:message', m => add(m));
  api.on('overlay:history', list => { chat.textContent = ''; (list || []).forEach(m => add(m, { animate: false })); });
  api.on('overlay:edit', on => {
    document.body.classList.toggle('editing', !!on);
    edit.hidden = !on;
  });
  document.getElementById('done').addEventListener('click', () => api.editDone());
  document.addEventListener('keydown', e => { if (e.key === 'Escape' || e.key === 'Enter') api.editDone(); });
})();
