// Centre-screen alert: gift picture on the left; platform, gifter and ×count + gift name on the right.
(() => {
  const stage = document.getElementById('stage');
  const root = document.documentElement.style;
  const editTools = window.Glyphs.editTools();
  function style(v) {
    if (v.scale) root.setProperty('--s', String(v.scale));
    if (typeof v.bgOpacity === 'number') root.setProperty('--abg', String(v.bgOpacity));
  }
  const fmt = new Intl.NumberFormat('ro-RO');
  let current = null; // { id, el, parts }

  function picture(v) {
    if (v.item?.image) {
      const img = document.createElement('img');
      img.className = 'gift-img';
      img.alt = '';
      img.src = v.item.image;
      return img;
    }
    const g = window.Glyphs.GLYPHS[v.item?.icon] || window.Glyphs.GLYPHS.gift;
    const el = g();
    el.classList.add('gift-img');
    return el;
  }

  function amountText(v) {
    if (v.kind === 'bits') return `${fmt.format(v.count)} bits`;
    return `×${fmt.format(v.count)}`;
  }

  function nameText(v) {
    if (v.kind === 'bits') return 'Cheer';
    return v.item?.name || 'Cadou';
  }

  function build(v) {
    const card = document.createElement('div');
    card.className = `card ${v.platform} ${v.kind}`;
    const head = document.createElement('div');
    head.className = 'head';
    head.append(window.Glyphs.platformMark(v.platform, v.icons, 'plogo'));
    const pname = document.createElement('span');
    pname.textContent = v.label;
    head.append(pname);
    const user = document.createElement('div');
    user.className = 'user';
    const pic = document.createElement('div');
    pic.className = 'pic';
    const line = document.createElement('div');
    line.className = 'line';
    const amount = document.createElement('span');
    amount.className = 'amount';
    const item = document.createElement('span');
    item.className = 'item';
    line.append(amount, item);
    const detail = document.createElement('div');
    detail.className = 'detail';
    line.append(detail);
    // [gift picture] | platform / gifter / ×count gift (detail)
    const info = document.createElement('div');
    info.className = 'info';
    info.append(head, user, line);
    card.append(pic, info);
    return { card, user, pic, amount, item, detail };
  }

  function fill(parts, v, bump) {
    parts.user.textContent = v.user;
    parts.pic.textContent = '';
    parts.pic.append(picture(v));
    parts.amount.textContent = amountText(v);
    parts.item.textContent = nameText(v);
    parts.detail.textContent = v.detail || '';
    parts.detail.hidden = !v.detail;
    if (bump) {
      parts.amount.classList.remove('bump');
      void parts.amount.offsetWidth; // restart the animation
      parts.amount.classList.add('bump');
    }
  }

  window.layerApi.on('alert:show', v => {
    style(v);
    stage.textContent = '';
    const parts = build(v);
    fill(parts, v, false);
    stage.append(parts.card);
    current = { id: v.id, parts };
  });

  window.layerApi.on('alert:update', v => {
    if (!current || current.id !== v.id) return;
    fill(current.parts, v, true);
  });

  // Move mode: show a sample card (unless a real alert is on screen) so the window can be placed.
  const SAMPLE = { id: 'sample', platform: 'tiktok', label: 'TikTok', user: 'Previzualizare alertă', kind: 'gift',
    item: { name: 'Rose', image: null, icon: 'gift' }, count: 10, detail: null };
  window.layerApi.on('layer:edit', e => {
    style(e);
    document.body.classList.toggle('editing', !!e.on);
    if (e.on) {
      document.body.append(editTools);
      if (!current) {
        const parts = build({ ...SAMPLE, icons: e.icons });
        fill(parts, { ...SAMPLE, icons: e.icons }, false);
        stage.textContent = '';
        stage.append(parts.card);
        current = { id: 'sample', parts };
      }
    } else {
      editTools.remove();
      if (current?.id === 'sample') { stage.textContent = ''; current = null; }
    }
  });
  window.layerApi.on('layer:style', style);

  window.layerApi.on('alert:hide', id => {
    if (!current || current.id !== id) return;
    const card = current.parts.card;
    card.classList.add('out');
    setTimeout(() => card.remove(), 600);
    current = null;
  });
})();
