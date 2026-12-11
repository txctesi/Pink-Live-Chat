// Settings window. Everything shown comes from the main process; text is set with textContent only.
(() => {
  const pink = window.pink;
  const $ = id => document.getElementById(id);
  const NAME = { twitch: 'Twitch', youtube: 'YouTube', kick: 'Kick', tiktok: 'TikTok' };
  const LETTER = { twitch: 'Tw', youtube: 'YT', kick: 'K', tiktok: 'TT' };
  const CHAT_STATE = {
    connecting: 'se conectează la chat…', connected: 'chat conectat', waiting: 'aștept stream-ul',
    error: 'chat: reîncerc', stopped: 'chat oprit',
  };
  const CHAT_ERROR = {
    signing_limit: 'limită temporară TikTok, reîncerc în 5 min', offline: 'TikTok încă nu raportează live-ul',
    chat_disabled: 'chatul e dezactivat la acest live', chatroom_lookup_failed: 'nu găsesc camera de chat Kick',
    channel_not_found: 'canalul nu există', connector_missing: 'lipsește componenta TikTok',
    key_rotated: 'Kick a schimbat cheia de chat, o cer pe cea nouă',
  };
  let state = null;
  let selected = null;
  let claim = null;
  let editingField = null;

  // -------------------------------------------------------------- notices
  let noticeTimer = null;
  function notice(text, ok = true) {
    const n = $('notice');
    n.textContent = text;
    n.className = `notice ${ok ? 'ok' : 'err'}`;
    n.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { n.hidden = true; }, 6000);
  }

  async function call(promise, { okText = null } = {}) {
    const r = await promise;
    if (!r?.ok) notice(r?.error || 'Eroare', false);
    else if (okText) notice(okText, true);
    return r;
  }

  // -------------------------------------------------------------- rendering
  function mark(platform) {
    const icon = state?.icons?.[platform];
    if (icon) {
      const img = document.createElement('img');
      img.className = 'picon';
      img.alt = NAME[platform];
      img.src = icon;
      return img;
    }
    const b = document.createElement('div');
    b.className = `badge ${platform}`;
    b.textContent = LETTER[platform];
    b.title = NAME[platform];
    return b;
  }

  function accountLine(a) {
    if (a.error && a.live === null) return 'nu am putut verifica starea, reîncerc';
    if (a.live !== true) return 'offline';
    let s = 'LIVE';
    if (Number.isSafeInteger(a.viewers)) s += ` · ${new Intl.NumberFormat('ro-RO').format(a.viewers)} vieweri`;
    if (a.chat) s += ` · ${CHAT_ERROR[a.chat.error] || CHAT_STATE[a.chat.state] || a.chat.state}`;
    if (a.title) s += ` · ${a.title}`;
    return s;
  }

  function renderAccounts() {
    const ul = $('accounts');
    ul.textContent = '';
    $('no-accounts').hidden = state.accounts.length > 0;
    for (const a of state.accounts) {
      const li = document.createElement('li');
      li.className = `account${a.live === true ? ' live' : ''}`;
      li.append(mark(a.platform));
      const who = document.createElement('div');
      who.className = 'who';
      const name = document.createElement('div');
      name.className = 'name';
      const handle = a.platform === 'tiktok' ? `@${a.handle}` : a.handle;
      name.textContent = a.display_name && a.display_name !== a.handle ? `${a.display_name} (${handle})` : handle;
      const st = document.createElement('div');
      st.className = 'state';
      if (a.live === true) {
        const dot = document.createElement('span');
        dot.className = 'live-dot';
        st.append(dot);
      }
      st.append(document.createTextNode(`${NAME[a.platform]} · ${accountLine(a)}`));
      who.append(name, st);
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'ghost danger';
      rm.textContent = 'Scoate';
      rm.addEventListener('click', async () => {
        if (!confirm(`Scoți contul ${NAME[a.platform]} ${handle}? Va trebui verificat din nou dacă îl adaugi iar.`)) return;
        rm.disabled = true;
        await call(pink.removeAccount(a.id), { okText: 'Cont scos.' });
      });
      li.append(who, rm);
      ul.append(li);
    }
  }

  function renderServer() {
    const el = $('server');
    const sv = state.server;
    if (sv.ok === true) {
      const live = state.accounts.filter(a => a.live === true).length;
      el.textContent = live ? `LIVE pe ${live} ${live === 1 ? 'cont' : 'conturi'}` : 'Conectat · offline';
      el.className = 'pill ok';
      el.title = '';
    } else if (sv.ok === false) {
      el.textContent = 'Server indisponibil';
      el.className = 'pill err';
      el.title = sv.error || '';
    } else {
      el.textContent = 'Se conectează…';
      el.className = 'pill';
    }
  }

  const fmt = {
    bgOpacity: v => `${Math.round(v * 100)}%`,
    fontSize: v => `${v}px`, width: v => `${v}px`, height: v => `${v}px`,
    maxMessages: v => String(v), lifetime: v => (Number(v) === 0 ? 'mereu' : `${v}s`),
    barScale: v => `${Math.round(v * 100)}%`, alertBgOpacity: v => `${Math.round(v * 100)}%`, alertScale: v => `${Math.round(v * 100)}%`, alertDuration: v => `${v}s`,
  };

  function renderSettings() {
    const s = state.settings;
    for (const el of document.querySelectorAll('[data-key]')) {
      const k = el.dataset.key;
      if (el === editingField) continue;
      if (el.type === 'checkbox') el.checked = !!s[k];
      else el.value = s[k] ?? '';
    }
    for (const o of document.querySelectorAll('output[data-for]')) o.textContent = fmt[o.dataset.for](s[o.dataset.for]);
    $('autostart-row').hidden = !state.packaged;
    $('move').textContent = state.editMode ? 'Gata cu mutarea' : 'Mută ferestrele';
    $('move-layers').textContent = state.editMode ? 'Gata cu mutarea' : 'Mută ferestrele';
    const he = $('hotkey-error');
    he.hidden = !state.hotkeyErrors.length;
    he.textContent = state.hotkeyErrors.length
      ? `Combinația ${state.hotkeyErrors.join(', ')} e deja folosită de alt program. Alege alta.` : '';
  }

  function renderAdd() {
    for (const b of document.querySelectorAll('.platforms button')) b.setAttribute('aria-selected', String(b.dataset.platform === selected));
    const oauth = selected === 'twitch' || selected === 'kick';
    $('add-oauth').hidden = !oauth;
    $('add-code').hidden = !selected || oauth;
    for (const el of document.querySelectorAll('.pname')) el.textContent = NAME[selected] || '';
    if (oauth) {
      const waiting = state.pendingOAuth === selected;
      $('oauth-wait').hidden = !waiting;
      $('oauth-go').disabled = waiting;
      $('oauth-go').textContent = `Conectează cu ${NAME[selected]}`;
    } else if (selected) {
      $('claim-handle').placeholder = selected === 'youtube' ? '@canalul_tau sau link-ul canalului' : 'username-ul TikTok, ex. dj.pinkie';
      const mine = claim && claim.platform === selected;
      $('claim-box').hidden = !mine;
      if (mine) {
        $('claim-code').textContent = claim.code;
        $('claim-where').textContent = selected === 'youtube'
          ? 'Pune-l în descrierea canalului: YouTube Studio → Personalizare → Informații de bază → Descriere → Publică.'
          : 'Pune-l în bio: TikTok → Profil → Editează profilul → Bio → Salvează.';
      }
    }
  }

  function render() {
    if (!state) return;
    renderServer();
    renderAccounts();
    renderSettings();
    renderAdd();
    $('version').textContent = `Versiunea ${state.version}`;
    $('source').hidden = !state.sourceUrl;
  }

  // -------------------------------------------------------------- settings inputs
  const timers = {};
  function save(key, value) {
    clearTimeout(timers[key]);
    timers[key] = setTimeout(async () => {
      const r = await call(pink.setSettings({ [key]: value }));
      if (r?.ok && r.restartNeeded) notice('Serverul nou se folosește după repornirea aplicației.');
    }, 250);
  }

  for (const el of document.querySelectorAll('[data-key]')) {
    const k = el.dataset.key;
    if (el.type === 'checkbox') {
      el.addEventListener('change', () => save(k, el.checked));
    } else if (el.type === 'range') {
      el.addEventListener('input', () => {
        const v = Number(el.value);
        const o = document.querySelector(`output[data-for="${k}"]`);
        if (o) o.textContent = fmt[k](v);
        save(k, v);
      });
    } else {
      el.addEventListener('focus', () => { editingField = el; });
      el.addEventListener('blur', () => { editingField = null; save(k, el.value.trim()); });
      el.addEventListener('keydown', e => { if (e.key === 'Enter') el.blur(); });
    }
  }

  // -------------------------------------------------------------- add account
  for (const b of document.querySelectorAll('.platforms button')) {
    b.addEventListener('click', () => {
      selected = selected === b.dataset.platform ? null : b.dataset.platform;
      $('claim-result').hidden = true;
      renderAdd();
      if (selected === 'youtube' || selected === 'tiktok') $('claim-handle').focus();
    });
  }

  $('oauth-go').addEventListener('click', async () => {
    $('oauth-go').disabled = true;
    const r = await call(pink.connectOAuth(selected));
    if (!r?.ok) $('oauth-go').disabled = false;
  });
  $('oauth-cancel').addEventListener('click', () => pink.cancelOAuth());

  $('claim-form').addEventListener('submit', async e => {
    e.preventDefault();
    const handle = $('claim-handle').value.trim();
    if (!handle) return;
    const r = await call(pink.claim(selected, handle));
    if (r?.ok) {
      claim = r.claim;
      $('claim-result').hidden = true;
      renderAdd();
    }
  });

  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(claim.code); notice('Cod copiat.'); }
    catch {
      const range = document.createRange();
      range.selectNodeContents($('claim-code'));
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      notice('Apasă Ctrl+C pentru a copia codul.');
    }
  });

  $('open-profile').addEventListener('click', () => {
    if (!claim) return;
    const url = claim.platform === 'youtube' ? 'https://studio.youtube.com/'
      : `https://www.tiktok.com/@${encodeURIComponent(claim.handle)}`;
    pink.open(url);
  });

  $('verify').addEventListener('click', async () => {
    if (!claim) return;
    const btn = $('verify');
    const out = $('claim-result');
    btn.disabled = true;
    out.hidden = false;
    out.className = 'small';
    out.textContent = 'Verific…';
    const r = await pink.verify(claim.claim_id);
    btn.disabled = false;
    if (r?.ok) {
      out.className = 'small ok';
      out.textContent = r.message || 'Verificat.';
      notice(`Contul ${NAME[claim.platform]} a fost verificat. Poți șterge codul din ${claim.platform === 'youtube' ? 'descriere' : 'bio'}.`);
      claim = null;
      $('claim-handle').value = '';
      setTimeout(renderAdd, 2500);
    } else {
      out.className = 'small err';
      out.textContent = r?.error || 'Eroare';
      if (r?.code === 'claim_expired' || r?.code === 'too_many_attempts') { claim = null; setTimeout(renderAdd, 2500); }
    }
  });

  // -------------------------------------------------------------- misc buttons
  $('refresh').addEventListener('click', () => call(pink.refresh()));
  $('test').addEventListener('click', () => call(pink.test()));
  $('test-alert').addEventListener('click', () => call(pink.testAlert()));
  $('move-layers').addEventListener('click', () => call(pink.edit()));
  $('reset-layers').addEventListener('click', () => call(pink.resetLayers(), { okText: 'Chatul, alerta și bara au revenit la pozițiile implicite.' }));
  $('move').addEventListener('click', () => call(pink.edit()));
  $('source').addEventListener('click', e => { e.preventDefault(); if (state?.sourceUrl) pink.open(state.sourceUrl); });

  pink.onState(s => { state = s; render(); });
  pink.onNotice(n => notice(n.text, n.ok));
  pink.getState().then(r => { if (r?.ok) { state = r; render(); } });
})();
