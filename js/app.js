/* ==========================================================
   Repertoar – logika aplikacije
   Vse pesmi se shranijo v localStorage na napravi.
   ========================================================== */
(() => {
  'use strict';

  const { normKey, parseVideoTitle, fetchVideoInfo } = window.RepertoarYT;
  const { storage: audioStore, analyze: analyzeAudio, createPlayer } = window.RepertoarAudio;

  const STORAGE_KEY = 'repertoar.songs.v1';
  const PREFS_KEY = 'repertoar.prefs.v1';
  const FILE_APP_ID = 'repertoar';
  const FILE_VERSION = 1;

  const SOURCES = {
    sola: { label: 'Glasbena šola', short: 'Glasbena', color: 'var(--sola)' },
    sam: { label: 'Sam', short: 'Sam', color: 'var(--sam)' },
    drugo: { label: 'Drugo', short: 'Drugo', color: 'var(--drugo)' },
  };
  const STATUSES = { znam: 'Znam', ucim: 'Se učim' };
  const CATEGORIES = ['polka', 'valček', 'instrumental', 'koračnica', 'ljudska', 'zabavna'];
  const KEYS = ['C', 'F', 'B', 'Es', 'As', 'Des', 'Ges', 'G', 'D', 'A', 'E', 'H'].map((k) => `${k}-dur`)
    .concat(['a', 'd', 'g', 'c', 'f', 'b', 'es', 'e', 'h', 'fis', 'cis', 'gis'].map((k) => `${k}-mol`));
  const TEMPO_MIN = 30, TEMPO_MAX = 300;
  // Uglasitev harmonike na posnetku -> za koliko poltonov posnetek premaknem na svojo B-Es-As
  const TUNINGS = { ADG: 1, BEsAs: 0, HEA: -1, CFB: -2, CisFisH: -3, DGC: -4 };
  const SHIFT_MAX = 12;               // poltoni
  const RATE_MIN = 0.5, RATE_MAX = 1.5; // hitrost predvajanja
  const AUDIO_TYPES = 'audio/*,.mp3,.m4a,.wav';
  const SORTS = {
    title: 'Po naslovu (A–Ž)',
    artist: 'Po izvajalcu',
    newest: 'Najnovejše najprej',
    source: 'Po tem, kje sem se naučil',
    tuning: 'Po uglasitvi',
  };

  const collator = new Intl.Collator('sl', { sensitivity: 'base', numeric: true });

  /* ---------------- Stanje ---------------- */
  let songs = loadSongs();
  const prefs = Object.assign({ sort: 'title', pool: 'all' }, loadJSON(PREFS_KEY, {}));
  const ui = {
    query: '',
    filter: 'all',
    category: '',
    selecting: false,
    selected: new Set(),
    lastRandomId: null,
    sheetOpen: false,
    pendingImport: null,
    player: null,
    audioIds: new Set(), // pesmi, ki imajo shranjen posnetek
  };

  /* ---------------- Pomožne ---------------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function loadSongs() {
    const data = loadJSON(STORAGE_KEY, []);
    return Array.isArray(data) ? data.map(normalizeSong).filter(Boolean) : [];
  }
  function saveSongs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(songs));
    } catch (err) {
      toast('Shranjevanje ni uspelo – zmanjkalo je prostora.');
      console.error(err);
    }
  }
  function savePrefs() {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  }

  function uid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[c]);
  }

  const dupeKey = (s) => normKey(s.title) + '|' + normKey(s.artist);

  function slugify(s) {
    return normKey(s).replace(/\s+/g, '-').slice(0, 40) || 'pesem';
  }

  /** Iz poljubnega YouTube linka izlušči ID videa. */
  function youtubeId(url) {
    if (!url) return null;
    const s = String(url).trim();
    if (/^[\w-]{11}$/.test(s)) return s;
    try {
      const u = new URL(s.startsWith('http') ? s : 'https://' + s);
      const host = u.hostname.replace(/^www\.|^m\.|^music\./, '');
      if (host === 'youtu.be') return valid(u.pathname.slice(1).split('/')[0]);
      if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
        if (u.searchParams.get('v')) return valid(u.searchParams.get('v'));
        const m = u.pathname.match(/\/(?:embed|shorts|live|v)\/([\w-]{11})/);
        if (m) return m[1];
      }
    } catch { /* ni veljaven URL */ }
    return null;
    function valid(id) { return /^[\w-]{11}$/.test(id || '') ? id : null; }
  }
  const ytWatch = (id) => `https://www.youtube.com/watch?v=${id}`;
  const ytThumb = (id, q = 'mqdefault') => `https://i.ytimg.com/vi/${id}/${q}.jpg`;

  function fixUrl(url) {
    const s = String(url || '').trim();
    if (!s) return '';
    return /^https?:\/\//i.test(s) ? s : 'https://' + s;
  }

  /** Tempo v BPM ali null, če ni vpisan oz. ni smiseln. */
  function parseTempo(v) {
    const n = Math.round(Number(v));
    return n >= TEMPO_MIN && n <= TEMPO_MAX ? n : null;
  }

  const TONES = {
    c: 0, his: 0, cis: 1, des: 1, d: 2, dis: 3, es: 3, e: 4, fes: 4, f: 5, eis: 5, fis: 6, ges: 6,
    g: 7, gis: 8, as: 8, a: 9, b: 10, bb: 10, ais: 10, h: 11, ces: 11,
  };
  const MAJOR_NAMES = ['C', 'Des', 'D', 'Es', 'E', 'F', 'Ges', 'G', 'As', 'A', 'B', 'H'];
  const MINOR_NAMES = ['c', 'cis', 'd', 'es', 'e', 'f', 'fis', 'g', 'gis', 'a', 'b', 'h'];
  /** »B-dur« + 2 poltona = »C-dur«. Če tonalitete ne prepozna, vrne null. */
  function transposeKey(key, shift) {
    const m = String(key || '').trim().match(/^([a-h](?:is|es|s|b)?)(?:[\s-]*(dur|mol))?$/i);
    const tone = m && TONES[m[1].toLowerCase()];
    if (tone == null) return null;
    const minor = m[2] ? m[2].toLowerCase() === 'mol' : m[1][0] === m[1][0].toLowerCase();
    const i = (tone + shift + 120) % 12;
    return minor ? `${MINOR_NAMES[i]}-mol` : `${MAJOR_NAMES[i]}-dur`;
  }
  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }

  const signed = (n) => (n > 0 ? `+${n}` : String(n).replace('-', '−'));
  const tuningLabel = (tuning) => `${tuning} (${signed(TUNINGS[tuning])})`;

  /** Kategorije so v polju genre ločene z vejico, npr. »polka, instrumental«. */
  function splitCategories(genre) {
    const seen = new Set();
    return String(genre || '').split(',').map((c) => c.trim()).filter((c) => {
      const k = normKey(c);
      return k && !seen.has(k) && seen.add(k);
    });
  }
  /** Vse uporabljene kategorije, najprej privzete. */
  function usedCategories() {
    const used = splitCategories(songs.map((s) => s.genre).join(','));
    const isDefault = (c) => CATEGORIES.some((d) => normKey(d) === normKey(c));
    return CATEGORIES.filter((d) => used.some((c) => normKey(c) === normKey(d)))
      .concat(used.filter((c) => !isDefault(c)).sort(collator.compare));
  }

  /** Poskrbi, da ima pesem vsa polja in pravilne tipe (tudi za uvoz). */
  function normalizeSong(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const title = String(raw.title ?? raw.naslov ?? '').trim();
    if (!title) return null;
    const now = Date.now();
    const source = SOURCES[raw.source] ? raw.source : 'drugo';
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : uid(),
      title: title.slice(0, 200),
      artist: String(raw.artist ?? raw.izvajalec ?? '').trim().slice(0, 200),
      youtube: String(raw.youtube ?? raw.link ?? '').trim().slice(0, 500),
      source,
      learnedNote: String(raw.learnedNote ?? '').trim().slice(0, 200),
      key: String(raw.key ?? '').trim().slice(0, 40),
      genre: String(raw.genre ?? '').trim().slice(0, 60),
      tuning: raw.tuning in TUNINGS ? raw.tuning : '',
      tempo: parseTempo(raw.tempo),
      shift: clamp(Math.round(Number(raw.shift)) || 0, -SHIFT_MAX, SHIFT_MAX), // moja nastavitev pri vaji
      rate: clamp(Number(raw.rate) || 1, RATE_MIN, RATE_MAX),
      status: STATUSES[raw.status] ? raw.status : 'znam',
      favorite: Boolean(raw.favorite),
      notes: String(raw.notes ?? '').slice(0, 5000),
      createdAt: Number(raw.createdAt) || now,
      updatedAt: Number(raw.updatedAt) || now,
    };
  }

  function formatDate(ts) {
    return new Date(ts).toLocaleDateString('sl-SI', { day: 'numeric', month: 'long', year: 'numeric' });
  }
  function plural(n, one, two, few, many) {
    const m = n % 100;
    if (m === 1) return one;
    if (m === 2) return two;
    if (m === 3 || m === 4) return few;
    return many;
  }
  const songsWord = (n) => `${n} ${plural(n, 'pesem', 'pesmi', 'pesmi', 'pesmi')}`;

  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2600);
  }

  /* ---------------- Ikone ---------------- */
  const ICON = {
    note: '<svg viewBox="0 0 24 24"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    star: '<svg viewBox="0 0 24 24"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><path d="M7 5h3v14H7zM14 5h3v14h-3z"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4"/></svg>',
    share: '<svg viewBox="0 0 24 24"><path d="M12 15V3m0 0-4 4m4-4 4 4M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M9 7V4h6v3"/></svg>',
    info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/></svg>',
    shuffle: '<svg viewBox="0 0 24 24"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>',
    yt: '<svg viewBox="0 0 24 24"><path d="M23 12s0-3.6-.5-5.3a2.8 2.8 0 0 0-2-2C18.8 4.2 12 4.2 12 4.2s-6.8 0-8.5.5a2.8 2.8 0 0 0-2 2C1 8.4 1 12 1 12s0 3.6.5 5.3a2.8 2.8 0 0 0 2 2c1.7.5 8.5.5 8.5.5s6.8 0 8.5-.5a2.8 2.8 0 0 0 2-2c.5-1.7.5-5.3.5-5.3zM9.8 15.5v-7l6 3.5z"/></svg>',
  };

  function badges(song, { withStatus = true } = {}) {
    let html = splitCategories(song.genre).map((c) => `<span class="badge badge--plain">${esc(c)}</span>`).join('');
    html += `<span class="badge badge--${song.source}">${esc(SOURCES[song.source].label)}</span>`;
    if (withStatus && song.status === 'ucim') html += `<span class="badge badge--ucim">Se učim</span>`;
    return html;
  }

  /* ==========================================================
     SEZNAM PESMI
     ========================================================== */
  function filteredSongs() {
    const q = normKey(ui.query);
    let list = songs.filter((s) => {
      switch (ui.filter) {
        case 'sola': case 'sam': case 'drugo': if (s.source !== ui.filter) return false; break;
        case 'ucim': if (s.status !== 'ucim') return false; break;
        case 'fav': if (!s.favorite) return false; break;
      }
      if (ui.category && !splitCategories(s.genre).some((c) => normKey(c) === ui.category)) return false;
      if (!q) return true;
      const hay = normKey([s.title, s.artist, s.tuning, s.key, s.genre, s.learnedNote, s.notes].join(' '));
      return q.split(' ').every((w) => hay.includes(w));
    });
    return sortSongs(list, prefs.sort);
  }

  function sortSongs(list, sort) {
    const byTitle = (a, b) => collator.compare(a.title, b.title);
    const arr = list.slice();
    switch (sort) {
      case 'artist':
        return arr.sort((a, b) => collator.compare(a.artist || '\uffff', b.artist || '\uffff') || byTitle(a, b));
      case 'newest':
        return arr.sort((a, b) => b.createdAt - a.createdAt);
      case 'source': {
        const order = Object.keys(SOURCES);
        return arr.sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source) || byTitle(a, b));
      }
      case 'tuning': {
        const order = [...Object.keys(TUNINGS), ''];
        return arr.sort((a, b) => order.indexOf(a.tuning) - order.indexOf(b.tuning) || byTitle(a, b));
      }
      default:
        return arr.sort(byTitle);
    }
  }

  function groupLabel(song) {
    switch (prefs.sort) {
      case 'title': {
        const c = song.title.trim().charAt(0).toLocaleUpperCase('sl');
        return /[A-ZČŠŽĆĐ]/.test(c) ? c : '#';
      }
      case 'artist': return song.artist || 'Brez izvajalca';
      case 'source': return SOURCES[song.source].label;
      case 'tuning': return song.tuning ? tuningLabel(song.tuning) : 'Brez uglasitve';
      default: return null;
    }
  }

  function renderCategoryChips() {
    const cats = usedCategories();
    if (!cats.some((c) => normKey(c) === ui.category)) ui.category = '';
    const el = $('#category-chips');
    el.hidden = cats.length === 0;
    el.innerHTML = cats.map((c) => {
      const active = normKey(c) === ui.category;
      return `<button class="chip chip--small${active ? ' is-active' : ''}" data-category="${esc(normKey(c))}" aria-pressed="${active}">${esc(c)}</button>`;
    }).join('');
  }

  function renderList() {
    renderCategoryChips();
    const list = filteredSongs();
    const listEl = $('#song-list');
    $('#song-count').textContent = songs.length;
    $('#empty-state').hidden = songs.length > 0;
    $('#no-results').hidden = songs.length === 0 || list.length > 0;
    $('#view-songs').classList.toggle('is-selecting', ui.selecting);

    let html = '';
    let lastGroup = null;
    for (const s of list) {
      const g = groupLabel(s);
      if (g !== null && g !== lastGroup) {
        html += `<div class="letter">${esc(g)}</div>`;
        lastGroup = g;
      }
      const id = youtubeId(s.youtube);
      const thumb = id
        ? `<img src="${ytThumb(id, 'default')}" alt="" loading="lazy" onerror="this.remove()"><span class="play-badge">${ICON.play}</span>`
        : ICON.note;
      const meta = [];
      if (s.artist) meta.push(`<span>${esc(s.artist)}</span>`);
      if (s.tuning) meta.push(`<span>${esc(tuningLabel(s.tuning))}</span>`);
      if (s.key) meta.push(`<span>${esc(s.key)}</span>`);
      if (s.tempo) meta.push(`<span>${s.tempo} BPM</span>`);
      const metaHtml = meta.join('<span class="sep">·</span>');
      const badgeHtml = badges(s);
      const selected = ui.selected.has(s.id);
      html += `
        <button class="song${selected ? ' is-selected' : ''}" data-id="${esc(s.id)}">
          ${ui.selecting ? `<span class="song__check">${ICON.check}</span>` : ''}
          <span class="song__thumb">${thumb}</span>
          <span class="song__body">
            <span class="song__title">${esc(s.title)}</span>
            ${metaHtml ? `<span class="song__sub">${metaHtml}</span>` : ''}
            <span class="song__meta">${badgeHtml}</span>
          </span>
          ${s.favorite ? '<span class="song__fav" aria-label="Priljubljena">★</span>' : ''}
        </button>`;
    }
    listEl.innerHTML = html;
    renderSelectBar();
  }

  /* ---------------- Izbira več pesmi ---------------- */
  function setSelecting(on) {
    ui.selecting = on;
    if (!on) ui.selected.clear();
    $('#selectbar').hidden = !on;
    $('#select-btn').classList.toggle('is-active', on);
    renderList();
  }

  function renderSelectBar() {
    if (!ui.selecting) return;
    const n = ui.selected.size;
    $('#select-count').textContent = n === 0 ? 'Izberi pesmi' : `${n} ${plural(n, 'izbrana', 'izbrani', 'izbrane', 'izbranih')}`;
    $('#select-export').disabled = n === 0;
    $('#select-delete').disabled = n === 0;
    const visible = filteredSongs();
    const allSelected = visible.length > 0 && visible.every((s) => ui.selected.has(s.id));
    $('#select-all').textContent = allSelected ? 'Nič' : 'Vse';
  }

  function toggleSelected(id) {
    if (ui.selected.has(id)) ui.selected.delete(id);
    else ui.selected.add(id);
    const el = $(`.song[data-id="${CSS.escape(id)}"]`);
    if (el) el.classList.toggle('is-selected', ui.selected.has(id));
    renderSelectBar();
  }

  /* ==========================================================
     SHEET (spodnje okno)
     ========================================================== */
  function openSheet(html, { onMount } = {}) {
    const sheet = $('#sheet');
    // Vsakič nov notranji element, da se poslušalci dogodkov ne nabirajo
    stopPlayer();
    const content = $('#sheet-content');
    const inner = document.createElement('div');
    inner.innerHTML = html;
    content.replaceChildren(inner);
    content.scrollTop = 0;
    if (!ui.sheetOpen) {
      ui.sheetOpen = true;
      sheet.hidden = false;
      $('#sheet-backdrop').hidden = false;
      document.body.style.overflow = 'hidden';
      history.pushState({ sheet: true }, '');
    }
    sheet.style.transform = '';
    if (onMount) onMount(inner);
  }

  function stopPlayer() {
    if (ui.player) ui.player.close();
    ui.player = null;
  }

  function hideSheet() {
    stopPlayer();
    ui.sheetOpen = false;
    $('#sheet').hidden = true;
    $('#sheet-backdrop').hidden = true;
    $('#sheet-content').innerHTML = '';
    document.body.style.overflow = '';
    ui.pendingImport = null;
  }

  function closeSheet() {
    if (!ui.sheetOpen) return;
    if (history.state && history.state.sheet) history.back();
    else hideSheet();
  }

  window.addEventListener('popstate', () => {
    if (ui.sheetOpen) hideSheet();
  });

  // Povleci navzdol za zapiranje
  (() => {
    const sheet = $('#sheet');
    let startY = null, dy = 0;
    sheet.addEventListener('touchstart', (e) => {
      const content = $('#sheet-content');
      const onHandle = e.target.closest('.sheet__handle, .sheet__header');
      if (!onHandle && content.scrollTop > 0) return;
      if (e.target.closest('input, textarea, select, iframe, .import-list')) return;
      startY = e.touches[0].clientY; dy = 0;
    }, { passive: true });
    sheet.addEventListener('touchmove', (e) => {
      if (startY === null) return;
      dy = Math.max(0, e.touches[0].clientY - startY);
      if (dy > 0) sheet.style.transform = `translate(-50%, ${dy}px)`;
    }, { passive: true });
    sheet.addEventListener('touchend', () => {
      if (startY === null) return;
      startY = null;
      if (dy > 110) closeSheet();
      else sheet.style.transform = '';
    });
  })();

  /* ==========================================================
     PODROBNOSTI PESMI
     ========================================================== */
  function showDetail(songId) {
    const s = songs.find((x) => x.id === songId);
    if (!s) return;
    const id = youtubeId(s.youtube);
    const link = id ? ytWatch(id) : fixUrl(s.youtube);
    const hasAudio = ui.audioIds.has(s.id);

    const rows = [
      ['Kje sem se naučil', SOURCES[s.source].label + (s.learnedNote ? ` – ${s.learnedNote}` : '')],
      ['Status', STATUSES[s.status]],
      ['Original uglasitev', s.tuning ? tuningLabel(s.tuning) : 'Ni vpisana'],
      ['Original tonaliteta', s.key || 'Ni vpisana'],
      s.genre && ['Kategorija', splitCategories(s.genre).join(', ')],
      ['Dodano', formatDate(s.createdAt)],
    ].filter(Boolean);

    openSheet(`
      <div class="sheet__header">
        <span class="badge badge--plain">${s.status === 'ucim' ? 'Se učim' : 'V repertoarju'}</span>
        <div style="display:flex;gap:8px">
          <button class="icon-action${s.favorite ? ' is-on' : ''}" data-act="fav" aria-label="Priljubljena">${ICON.star}</button>
          <button class="icon-action" data-act="close" aria-label="Zapri">${ICON.close}</button>
        </div>
      </div>
      ${id ? `
        <div class="detail__media" id="detail-media">
          <img src="${ytThumb(id, 'hqdefault')}" alt="" onerror="this.remove()">
          <button class="play" data-act="embed" aria-label="Predvajaj tukaj"><span>${ICON.play}</span></button>
        </div>` : ''}
      <h2 class="detail__title">${esc(s.title)}</h2>
      <p class="detail__artist">${s.artist ? esc(s.artist) : '<span style="color:var(--faint)">Izvajalec ni vpisan</span>'}</p>
      <div class="detail__badges">${badges(s, { withStatus: false })}</div>
      ${hasAudio ? playerHtml(s) : ''}
      <dl class="info">
        ${rows.map(([k, v]) => `<div class="info__row"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}
        <div class="info__row">
          <dt><label for="d-tempo">Original tempo (BPM)</label></dt>
          <dd class="stepper">
            <button type="button" data-act="tempo" data-step="-1" aria-label="Počasneje">−</button>
            <input id="d-tempo" type="number" inputmode="numeric" min="${TEMPO_MIN}" max="${TEMPO_MAX}" value="${s.tempo ?? ''}" placeholder="–">
            <button type="button" data-act="tempo" data-step="1" aria-label="Hitreje">+</button>
          </dd>
        </div>
      </dl>
      ${s.notes ? `<div class="notes">${esc(s.notes)}</div>` : ''}
      <div class="actions-grid">
        ${link ? `<a class="btn btn--yt" href="${esc(link)}" target="_blank" rel="noopener">${ICON.yt} Odpri na YouTubu</a>` : ''}
        ${hasAudio ? '' : `<label class="btn btn--primary btn--file">${ICON.note} <span>Dodaj MP3 iz telefona</span><input type="file" accept="${AUDIO_TYPES}" data-audio></label>`}
        <button class="btn btn--ghost" data-act="edit">${ICON.edit} Uredi</button>
        <button class="btn btn--ghost" data-act="share">${ICON.share} Izvozi</button>
        <button class="btn btn--danger" data-act="delete" style="grid-column:1/-1">${ICON.trash} Izbriši pesem</button>
      </div>
    `, {
      onMount(root) {
        if (hasAudio) mountPlayer(root, s.id);
        $$('[data-audio]', root).forEach((input) => input.addEventListener('change', () => {
          if (input.files[0]) addAudioFromDetail(root, s.id, input.files[0]);
        }));
        const tempoInput = $('#d-tempo', root);
        const setTempo = (value) => {
          const tempo = value === '' ? null : parseTempo(clamp(Number(value), TEMPO_MIN, TEMPO_MAX));
          tempoInput.value = tempo ?? '';
          updateSong(s.id, { tempo });
          if (hasAudio) renderPlayerSettings(root, s.id);
        };
        tempoInput.addEventListener('change', () => setTempo(tempoInput.value));
        root.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-act]');
          if (!btn) return;
          switch (btn.dataset.act) {
            case 'close': closeSheet(); break;
            case 'embed': {
              $('#detail-media').innerHTML =
                `<iframe src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen title="${esc(s.title)}"></iframe>`;
              break;
            }
            case 'fav': {
              const favorite = !songs.find((x) => x.id === s.id).favorite;
              updateSong(s.id, { favorite });
              btn.classList.toggle('is-on', favorite);
              break;
            }
            case 'tempo':
              setTempo(tempoInput.value === '' ? 120 : Number(tempoInput.value) + Number(btn.dataset.step));
              break;
            case 'remove-audio':
              if (confirm('Odstranim posnetek iz aplikacije? Datoteka na telefonu ostane.')) {
                removeAudio([s.id]);
                showDetail(s.id);
              }
              break;
            case 'edit': showForm(s.id); break;
            case 'share': exportSongs(songs.filter((x) => x.id === s.id)); break;
            case 'delete':
              if (confirm(`Izbrišem pesem »${s.title}«?`)) {
                songs = songs.filter((x) => x.id !== s.id);
                removeAudio([s.id]);
                saveSongs(); renderAll(); closeSheet();
                toast('Pesem izbrisana');
              }
              break;
          }
        });
      },
    });
  }

  function updateSong(id, patch) {
    const i = songs.findIndex((x) => x.id === id);
    if (i < 0) return;
    songs[i] = { ...songs[i], ...patch, updatedAt: Date.now() };
    saveSongs();
    renderAll();
  }

  /* ==========================================================
     POSNETEK (MP3) IN PREDVAJALNIK
     ========================================================== */
  async function saveAudio(songId, file) {
    try {
      await audioStore.put(songId, file);
      ui.audioIds.add(songId);
      return true;
    } catch (err) {
      console.error(err);
      toast('Posnetka ni bilo mogoče shraniti – morda zmanjkuje prostora.');
      return false;
    }
  }
  function removeAudio(ids) {
    for (const id of ids) {
      if (ui.audioIds.delete(id)) audioStore.remove(id).catch(console.error);
    }
  }

  /** Oceno vpiše v shranjeno pesem, a samo v polja, ki so še prazna. */
  function fillFromAnalysis(songId, result) {
    const song = songs.find((x) => x.id === songId);
    if (!song) return;
    const patch = {};
    if (!song.key) patch.key = result.key;
    if (!song.tempo) patch.tempo = parseTempo(result.tempo);
    if (Object.keys(patch).length) updateSong(songId, patch);
  }

  async function addAudioFromDetail(root, songId, file) {
    toast('Berem posnetek …');
    try {
      const result = await analyzeAudio(file);
      if (!songs.some((x) => x.id === songId) || !await saveAudio(songId, file)) return;
      fillFromAnalysis(songId, result);
      toast(`Ocena posnetka: ${result.key}, ${result.tempo} BPM`);
      if (root.isConnected) showDetail(songId);
    } catch (err) {
      toast(err.message);
    }
  }

  const formatTime = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

  function playerHtml(s) {
    return `
      <div class="player">
        <div class="player__row">
          <button class="player__play" data-play aria-label="Predvajaj posnetek">${ICON.play}</button>
          <input type="range" id="p-seek" min="0" max="1" step="0.1" value="0" aria-label="Položaj v posnetku" disabled>
          <span class="player__time" id="p-time">0:00</span>
        </div>
        <div class="player__label"><span>Tonaliteta</span><strong id="p-key"></strong></div>
        <div class="player__row">
          <button data-shift="-1" aria-label="Pol tona nižje">−</button>
          <input type="range" id="p-shift" min="${-SHIFT_MAX}" max="${SHIFT_MAX}" step="1" value="${s.shift}" aria-label="Tonaliteta v poltonih">
          <button data-shift="1" aria-label="Pol tona višje">+</button>
        </div>
        <div class="player__label"><span>Tempo</span><strong id="p-tempo"></strong></div>
        <div class="player__row">
          <button data-rate="-1" aria-label="Počasneje">−</button>
          <input type="range" id="p-rate" min="${RATE_MIN * 100}" max="${RATE_MAX * 100}" step="1" value="${Math.round(s.rate * 100)}" aria-label="Hitrost v odstotkih">
          <button data-rate="1" aria-label="Hitreje">+</button>
        </div>
        <div class="player__links">
          <button class="link-btn" data-reset>Ponastavi na original</button>
          <label class="link-btn btn--file">Zamenjaj MP3<input type="file" accept="${AUDIO_TYPES}" data-audio></label>
          <button class="link-btn" data-act="remove-audio">Odstrani</button>
        </div>
      </div>`;
  }

  const readPlayerSettings = (root) => ({
    shift: Number($('#p-shift', root).value),
    rate: Number($('#p-rate', root).value) / 100,
  });

  function renderPlayerSettings(root, songId) {
    const s = songs.find((x) => x.id === songId);
    const { shift, rate } = readPlayerSettings(root);
    const steps = signed(shift);
    const key = transposeKey(s.key, shift);
    const percent = `${Math.round(rate * 100)} %`;
    $('#p-key', root).textContent = key ? `${key}${shift ? ` (${steps})` : ''}` : `${steps} poltonov`;
    $('#p-tempo', root).textContent = s.tempo ? `${Math.round(s.tempo * rate)} BPM (${percent})` : percent;
  }

  function mountPlayer(root, songId) {
    const song = songs.find((x) => x.id === songId);
    const seek = $('#p-seek', root), playBtn = $('[data-play]', root);
    let seeking = false;

    const player = createPlayer(() => audioStore.get(songId), {
      semitones: song.shift,
      rate: song.rate,
      onUpdate({ time, duration, playing }) {
        playBtn.innerHTML = playing ? ICON.pause : ICON.play;
        playBtn.setAttribute('aria-label', playing ? 'Premor' : 'Predvajaj posnetek');
        seek.disabled = false;
        seek.max = duration;
        if (!seeking) seek.value = time;
        $('#p-time', root).textContent = `${formatTime(time)} / ${formatTime(duration)}`;
      },
    });
    ui.player = player;

    const apply = (save) => {
      const { shift, rate } = readPlayerSettings(root);
      player.set({ semitones: shift, rate });
      renderPlayerSettings(root, songId);
      if (save) updateSong(songId, { shift, rate });
    };
    renderPlayerSettings(root, songId);

    playBtn.addEventListener('click', async () => {
      playBtn.disabled = true;
      try { await player.toggle(); } catch (err) { toast(err.message); }
      playBtn.disabled = false;
    });
    seek.addEventListener('input', () => { seeking = true; });
    seek.addEventListener('change', () => { seeking = false; player.seek(Number(seek.value)); });
    for (const name of ['shift', 'rate']) {
      const slider = $(`#p-${name}`, root);
      slider.addEventListener('input', () => apply(false));
      slider.addEventListener('change', () => apply(true));
      $$(`[data-${name}]`, root).forEach((b) => b.addEventListener('click', () => {
        slider.value = Number(slider.value) + Number(b.dataset[name]);
        apply(true);
      }));
    }
    $('[data-reset]', root).addEventListener('click', () => {
      $('#p-shift', root).value = 0;
      $('#p-rate', root).value = 100;
      apply(true);
    });
  }

  /* ==========================================================
     OBRAZEC (dodaj / uredi)
     ========================================================== */
  const YT_HELP = 'Prilepi link in podatki se izpolnijo sami.';

  function showForm(songId) {
    const editing = songId ? songs.find((x) => x.id === songId) : null;
    const s = editing || { title: '', artist: '', youtube: '', source: 'sola', learnedNote: '', tuning: '', key: '', tempo: null, genre: '', status: 'znam', favorite: false, notes: '' };
    const seg = (name, options, value) => `
      <div class="segmented" role="radiogroup">
        ${Object.entries(options).map(([k, v]) => `
          <input type="radio" name="${name}" id="${name}-${k}" value="${k}" ${value === k ? 'checked' : ''}>
          <label for="${name}-${k}">${esc(typeof v === 'string' ? v : v.short)}</label>`).join('')}
      </div>`;

    const categories = [...new Set([...CATEGORIES, ...usedCategories()])];
    const artists = [...new Set(songs.map((x) => x.artist).filter(Boolean))].sort(collator.compare);

    openSheet(`
      <div class="sheet__header">
        <h2>${editing ? 'Uredi pesem' : 'Nova pesem'}</h2>
        <button class="icon-action" data-act="close" aria-label="Zapri">${ICON.close}</button>
      </div>
      <form id="song-form" novalidate autocomplete="off">
        <div class="field">
          <label for="f-yt">YouTube link</label>
          <input id="f-yt" name="youtube" type="url" inputmode="url" maxlength="500" value="${esc(s.youtube)}" placeholder="https://youtu.be/…">
          <div class="help" id="yt-help" role="status">${YT_HELP}</div>
        </div>
        <div class="field">
          <span class="label">Posnetek (MP3)</span>
          <label class="btn btn--ghost btn--block btn--file">
            ${ICON.note} <span id="audio-name">${editing && ui.audioIds.has(editing.id) ? 'Zamenjaj MP3' : 'Izberi MP3 iz telefona'}</span>
            <input type="file" accept="${AUDIO_TYPES}" id="f-audio">
          </label>
          <div class="help" id="audio-help" role="status">Iz posnetka se ocenita tonaliteta in tempo, pri vaji pa ju lahko spreminjaš.</div>
        </div>
        <div class="field">
          <label for="f-title">Naslov *</label>
          <input id="f-title" name="title" required maxlength="200" value="${esc(s.title)}" placeholder="npr. Na Golici" enterkeyhint="next">
        </div>
        <div class="field">
          <label for="f-artist">Izvajalec / avtor</label>
          <input id="f-artist" name="artist" maxlength="200" value="${esc(s.artist)}" placeholder="npr. Ansambel bratov Avsenik" list="artist-list">
          <datalist id="artist-list">${artists.map((a) => `<option value="${esc(a)}">`).join('')}</datalist>
        </div>
        <div class="field">
          <label for="f-genre">Kategorija</label>
          <div class="chips chips--wrap" id="genre-chips">
            ${categories.map((c) => `<button type="button" class="chip chip--small" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}
          </div>
          <input id="f-genre" name="genre" maxlength="60" value="${esc(s.genre)}" placeholder="Izberi zgoraj ali vpiši svojo">
        </div>
        <div class="field">
          <label for="f-tuning">Original uglasitev harmonike</label>
          <select id="f-tuning" name="tuning">
            <option value="">Ni vpisana</option>
            ${Object.keys(TUNINGS).map((k) => `<option value="${k}" ${s.tuning === k ? 'selected' : ''}>${tuningLabel(k)}</option>`).join('')}
          </select>
          <div class="help">Številka pove, za koliko poltonov se posnetek premakne na B-Es-As.</div>
        </div>
        <div class="row">
          <div class="field">
            <label for="f-key">Original tonaliteta</label>
            <input id="f-key" name="key" maxlength="40" value="${esc(s.key)}" placeholder="npr. B-dur" list="key-list">
            <datalist id="key-list">${KEYS.map((k) => `<option value="${k}">`).join('')}</datalist>
          </div>
          <div class="field">
            <label for="f-tempo">Tempo (BPM)</label>
            <input id="f-tempo" name="tempo" type="number" inputmode="numeric" min="${TEMPO_MIN}" max="${TEMPO_MAX}" value="${s.tempo ?? ''}" placeholder="npr. 120">
            <div class="tempo-tools">
              <button type="button" data-tempo="tap">Tapkaj</button>
              <button type="button" data-tempo="half" aria-label="Razpolovi tempo">÷2</button>
              <button type="button" data-tempo="double" aria-label="Podvoji tempo">×2</button>
            </div>
          </div>
        </div>
        <div class="field">
          <span class="label">Kje sem se naučil</span>
          ${seg('source', SOURCES, s.source)}
        </div>
        <div class="field">
          <label for="f-learned">Podrobnosti (neobvezno)</label>
          <input id="f-learned" name="learnedNote" maxlength="200" value="${esc(s.learnedNote)}" placeholder="npr. 3. letnik, za nastop">
        </div>
        <div class="field">
          <span class="label">Status</span>
          ${seg('status', STATUSES, s.status)}
        </div>
        <div class="field">
          <label for="f-notes">Opombe</label>
          <textarea id="f-notes" name="notes" maxlength="5000" placeholder="Akordi, uglasitev, kaj še vaditi …">${esc(s.notes)}</textarea>
        </div>
        <div class="field">
          <label class="toggle">
            <span>★ Priljubljena</span>
            <input type="checkbox" name="favorite" ${s.favorite ? 'checked' : ''}>
          </label>
        </div>
        <div class="sheet__footer">
          <button type="button" class="btn btn--ghost" data-act="close">Prekliči</button>
          <button type="submit" class="btn btn--primary">${editing ? 'Shrani' : 'Dodaj pesem'}</button>
        </div>
      </form>
    `, {
      onMount(root) {
        const form = $('#song-form', root);
        const ytInput = $('#f-yt', root);
        const ytHelp = $('#yt-help', root);
        const genreInput = $('#f-genre', root);
        const tempoInput = $('#f-tempo', root);

        /* Samodejno vpiše vrednost, ne povozi pa tega, kar je uporabnik vpisal sam. */
        const autofill = (input, value) => {
          if (!value || (input.value && input.value !== input.dataset.auto)) return;
          input.value = value;
          input.dataset.auto = input.value;
        };

        const updateChips = () => {
          const on = splitCategories(genreInput.value).map(normKey);
          $$('#genre-chips .chip', root).forEach((c) => {
            const active = on.includes(normKey(c.dataset.cat));
            c.classList.toggle('is-active', active);
            c.setAttribute('aria-pressed', active);
          });
        };
        updateChips();
        genreInput.addEventListener('input', updateChips);
        $('#genre-chips', root).addEventListener('click', (e) => {
          const chip = e.target.closest('[data-cat]');
          if (!chip) return;
          const list = splitCategories(genreInput.value);
          const rest = list.filter((c) => normKey(c) !== normKey(chip.dataset.cat));
          genreInput.value = (rest.length < list.length ? rest : [...list, chip.dataset.cat]).join(', ');
          updateChips();
        });

        // Tapkanje: povprečje zadnjih udarcev, po 2 s premora se začne znova
        let taps = [];
        $('.tempo-tools', root).addEventListener('click', (e) => {
          const b = e.target.closest('[data-tempo]');
          if (!b) return;
          if (b.dataset.tempo === 'tap') {
            if (taps.length && e.timeStamp - taps[taps.length - 1] > 2000) taps = [];
            taps = [...taps, e.timeStamp].slice(-8);
            if (taps.length < 2) return;
            const interval = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
            tempoInput.value = parseTempo(60000 / interval) ?? tempoInput.value;
          } else {
            const factor = b.dataset.tempo === 'half' ? 0.5 : 2;
            tempoInput.value = parseTempo(Number(tempoInput.value) * factor) ?? tempoInput.value;
          }
        });

        const setHelp = (text, isError) => {
          ytHelp.className = isError ? 'error' : 'help';
          ytHelp.textContent = text;
        };

        let currentId = null;
        async function loadFromLink(id) {
          const stale = () => currentId !== id || !root.isConnected;

          setHelp('Berem podatke …');
          try {
            const info = await fetchVideoInfo(id);
            if (stale()) return;
            const parsed = parseVideoTitle(info.title, info.author_name, artists);
            autofill($('#f-title', root), parsed.title);
            autofill($('#f-artist', root), parsed.artist);
            autofill(genreInput, parsed.categories.join(', '));
            updateChips();
            setHelp('✓ Naslov in izvajalec prebrana – preveri, ali se ujemata.');
          } catch {
            if (!stale()) setHelp('Podatkov o videu ni bilo mogoče prebrati, vpiši jih ročno.', true);
          }
        }

        /* Posnetek: analiza lahko še teče, ko je pesem že shranjena, zato takrat dopolni njo. */
        let audioFile = null;
        let savedId = null;
        $('#f-audio', root).addEventListener('change', async (e) => {
          const file = e.target.files[0];
          if (!file) return;
          const help = $('#audio-help', root);
          const setAudioHelp = (text, isError) => {
            help.className = isError ? 'error' : 'help';
            help.textContent = text;
          };
          audioFile = file;
          $('#audio-name', root).textContent = file.name;
          setAudioHelp('Določam tonaliteto in tempo …');

          // Brez linka naslov in izvajalca preberemo iz imena datoteke
          if (!currentId) {
            const parsed = parseVideoTitle(file.name.replace(/\.\w{2,4}$/, '').replace(/_/g, ' '), '', artists);
            autofill($('#f-title', root), parsed.title);
            autofill($('#f-artist', root), parsed.artist);
            autofill(genreInput, parsed.categories.join(', '));
            updateChips();
          }
          try {
            const result = await analyzeAudio(file);
            if (audioFile !== file) return;
            if (savedId) return fillFromAnalysis(savedId, result);
            autofill($('#f-key', root), result.key);
            autofill(tempoInput, parseTempo(result.tempo));
            setAudioHelp(`✓ Ocena posnetka: ${result.key}, ${result.tempo} BPM. Preveri na posluh.`);
          } catch (err) {
            if (audioFile === file) setAudioHelp(err.message, true);
          }
        });

        let linkTimer;
        ytInput.addEventListener('input', () => {
          const v = ytInput.value.trim();
          const id = youtubeId(v);
          if (id && id === currentId) return;
          clearTimeout(linkTimer);
          currentId = id;
          if (!v) setHelp(YT_HELP);
          else if (!id) setHelp('To ni YouTube link – shranil se bo kot navaden link.', true);
          else linkTimer = setTimeout(() => loadFromLink(id), 300);
        });
        root.addEventListener('click', (e) => {
          if (e.target.closest('[data-act="close"]')) closeSheet();
        });
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(form);
          const data = {
            title: String(fd.get('title') || '').trim(),
            artist: String(fd.get('artist') || '').trim(),
            youtube: String(fd.get('youtube') || '').trim(),
            source: fd.get('source'),
            learnedNote: String(fd.get('learnedNote') || '').trim(),
            status: fd.get('status'),
            key: String(fd.get('key') || '').trim(),
            tuning: fd.get('tuning'),
            tempo: parseTempo(fd.get('tempo')),
            genre: splitCategories(fd.get('genre')).join(', '),
            notes: String(fd.get('notes') || ''),
            favorite: fd.get('favorite') === 'on',
          };
          if (!data.title) {
            const t = $('#f-title', root);
            t.focus();
            t.style.borderColor = 'var(--danger)';
            toast('Vpiši naslov pesmi');
            return;
          }
          // Nova uglasitev nastavi tudi premik v predvajalniku
          if (data.tuning && data.tuning !== s.tuning) data.shift = TUNINGS[data.tuning];
          if (editing) {
            savedId = editing.id;
            updateSong(editing.id, data);
            if (audioFile) await saveAudio(editing.id, audioFile);
            showDetail(editing.id);
            toast('Spremembe shranjene');
          } else {
            const dupe = songs.find((x) => dupeKey(x) === dupeKey(data));
            if (dupe && !confirm(`Pesem »${dupe.title}« že imaš. Jo vseeno dodam?`)) return;
            savedId = uid();
            songs.push(normalizeSong({ ...data, id: savedId, createdAt: Date.now() }));
            saveSongs(); renderAll(); closeSheet();
            toast('Pesem dodana');
            if (audioFile) await saveAudio(savedId, audioFile);
          }
        });
        if (!editing) setTimeout(() => ytInput.focus(), 300);
      },
    });
  }

  /* ==========================================================
     RAZVRŠČANJE
     ========================================================== */
  function showSortMenu() {
    openSheet(`
      <div class="sheet__header">
        <h2>Razvrsti</h2>
        <button class="icon-action" data-act="close" aria-label="Zapri">${ICON.close}</button>
      </div>
      <div class="option-list">
        ${Object.entries(SORTS).map(([k, v]) => `
          <button class="option${prefs.sort === k ? ' is-active' : ''}" data-sort="${k}">
            ${esc(v)} ${prefs.sort === k ? ICON.check : ''}
          </button>`).join('')}
      </div>
    `, {
      onMount(root) {
        root.addEventListener('click', (e) => {
          if (e.target.closest('[data-act="close"]')) return closeSheet();
          const b = e.target.closest('[data-sort]');
          if (!b) return;
          prefs.sort = b.dataset.sort;
          savePrefs(); renderList(); closeSheet();
        });
      },
    });
  }

  /* ==========================================================
     NAKLJUČNA PESEM
     ========================================================== */
  function randomPool() {
    return songs.filter((s) => {
      switch (prefs.pool) {
        case 'sola': return s.source === 'sola';
        case 'sam': return s.source === 'sam';
        case 'znam': return s.status === 'znam';
        case 'fav': return s.favorite;
        default: return true;
      }
    });
  }

  function updateRandomHint() {
    const n = randomPool().length;
    $('#random-hint').textContent = n ? `V izboru: ${songsWord(n)}` : 'V tem izboru ni nobene pesmi.';
    $('#shuffle-btn').disabled = n === 0;
    $$('#random-chips .chip').forEach((c) => c.classList.toggle('is-active', c.dataset.pool === prefs.pool));
  }

  function pickRandom() {
    const pool = randomPool();
    if (!pool.length) return;
    let candidates = pool.length > 1 ? pool.filter((s) => s.id !== ui.lastRandomId) : pool;
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    ui.lastRandomId = pick.id;

    const card = $('#random-card');
    card.classList.remove('is-rolling');
    void card.offsetWidth;
    card.classList.add('is-rolling');
    if (navigator.vibrate) navigator.vibrate(15);

    const id = youtubeId(pick.youtube);
    const link = id ? ytWatch(id) : fixUrl(pick.youtube);
    card.innerHTML = `
      <div class="pick">
        <div class="pick__media">${id ? `<img src="${ytThumb(id, 'hqdefault')}" alt="" onerror="this.remove()">` : ICON.note}</div>
        <div class="pick__body">
          <h2 class="pick__title">${esc(pick.title)}</h2>
          <p class="pick__artist">${esc(pick.artist || ' ')}</p>
          <div class="pick__badges">${badges(pick)}${pick.key ? `<span class="badge badge--plain">${esc(pick.key)}</span>` : ''}</div>
          <div class="pick__actions">
            ${link ? `<a class="btn btn--yt" href="${esc(link)}" target="_blank" rel="noopener">${ICON.yt} Predvajaj</a>` : ''}
            <button class="btn btn--ghost" data-detail="${esc(pick.id)}">${ICON.info} Podrobnosti</button>
          </div>
        </div>
      </div>`;
    $('#shuffle-btn').lastChild.textContent = ' Še ena';
  }

  /* ==========================================================
     STATISTIKA
     ========================================================== */
  function renderStats() {
    const total = songs.length;
    const count = (fn) => songs.filter(fn).length;
    const znam = count((s) => s.status === 'znam');
    const ucim = total - znam;
    const fav = count((s) => s.favorite);
    const withYt = count((s) => youtubeId(s.youtube));
    const bySource = Object.keys(SOURCES).map((k) => [k, count((s) => s.source === k)]);

    $('#stats').innerHTML = `
      <div class="stat"><div class="stat__value">${total}</div><div class="stat__label">vseh pesmi</div></div>
      <div class="stat"><div class="stat__value">${znam}</div><div class="stat__label">znam</div></div>
      <div class="stat"><div class="stat__value">${ucim}</div><div class="stat__label">se učim</div></div>
      <div class="stat"><div class="stat__value">${fav}</div><div class="stat__label">priljubljenih</div></div>
      <div class="stat stat--wide">
        <div class="stat__label">Kje sem se naučil</div>
        <div class="bar">
          ${total ? bySource.filter(([, n]) => n).map(([k, n]) => `<span style="width:${(n / total) * 100}%;background:${SOURCES[k].color}"></span>`).join('') : ''}
        </div>
        <div class="legend">
          ${bySource.map(([k, n]) => `<span><i style="background:${SOURCES[k].color}"></i>${esc(SOURCES[k].label)}: <strong>${n}</strong></span>`).join('')}
        </div>
      </div>
      <div class="stat stat--wide">
        <div class="stat__label">Z YouTube posnetkom</div>
        <div class="bar"><span style="width:${total ? (withYt / total) * 100 : 0}%;background:#ff0033"></span></div>
        <div class="legend"><span>${withYt} od ${total}</span></div>
      </div>`;
  }

  /* ==========================================================
     IZVOZ
     ========================================================== */
  function toExportObject(list) {
    return {
      app: FILE_APP_ID,
      version: FILE_VERSION,
      exportedAt: new Date().toISOString(),
      count: list.length,
      songs: list.map(({ id, ...rest }) => rest), // ID-jev ne izvažamo, pri uvozu dobijo nove
    };
  }

  function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  async function exportSongs(list, { backup = false } = {}) {
    if (!list.length) return;
    const today = new Date().toISOString().slice(0, 10);
    const filename = list.length === 1 && !backup
      ? `pesem-${slugify(list[0].title)}.json`
      : backup
        ? `repertoar-varnostna-kopija-${today}.json`
        : `repertoar-${list.length}-pesmi-${today}.json`;
    const json = JSON.stringify(toExportObject(list), null, 2);
    const label = list.length === 1 ? `»${list[0].title}«` : songsWord(list.length);

    // Na telefonu najprej poskusi z menijem za deljenje (Viber, WhatsApp, Drive, e-pošta …)
    try {
      const file = new File([json], filename, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: `Repertoar: ${label}` });
        toast(`Izvoženo: ${label}`);
        return true;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return false;
      console.warn('Deljenje ni uspelo, prenašam datoteko.', err);
    }

    saveBlob(new Blob([json], { type: 'application/json' }), filename);
    toast(`Shranjeno: ${filename}`);
    return true;
  }

  /* ==========================================================
     UVOZ
     ========================================================== */
  /** Prebere vsebino datoteke: JSON iz aplikacije, navaden seznam pesmi ali besedilo. */
  function parseImport(text, defaultSource = 'drugo') {
    const trimmed = text.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      let data;
      try { data = JSON.parse(trimmed); } catch { throw new Error('Datoteka ni veljaven JSON.'); }
      let arr;
      if (Array.isArray(data)) arr = data;
      else if (Array.isArray(data.songs)) arr = data.songs;
      else if (data.title) arr = [data];
      else throw new Error('V datoteki ni pesmi.');
      return arr.map((s) => normalizeSong({ ...s, id: null })).filter(Boolean);
    }
    return parseText(text, defaultSource);
  }

  /** Iz besedila (npr. iz Beležk) naredi pesmi: ena vrstica = ena pesem. */
  function parseText(text, source) {
    const out = [];
    for (let line of text.split(/\r?\n/)) {
      line = line.replace(/^\s*(?:[-*•·▪◦–—]|\d+[.)]|[☐☑✓✔✅□■]|\[[ xX]?\])\s*/, '').trim();
      if (!line) continue;
      let youtube = '';
      const urlMatch = line.match(/(https?:\/\/\S+|(?:www\.)?(?:youtube\.com|youtu\.be)\/\S+)/i);
      if (urlMatch) {
        youtube = urlMatch[0];
        line = line.replace(urlMatch[0], '').replace(/[\s\-–—|:,]+$/, '').trim();
      }
      if (!line) continue;
      let title = line, artist = '';
      const parts = line.split(/\s+[-–—|]\s+/);
      if (parts.length >= 2) {
        title = parts[0].trim();
        artist = parts.slice(1).join(' – ').trim();
      }
      const song = normalizeSong({ title, artist, youtube, source, status: 'znam' });
      if (song) out.push(song);
    }
    return out;
  }

  function showImportText() {
    openSheet(`
      <div class="sheet__header">
        <h2>Uvozi seznam</h2>
        <button class="icon-action" data-act="close" aria-label="Zapri">${ICON.close}</button>
      </div>
      <p style="color:var(--muted);margin:0 0 14px;font-size:15px">
        Kopiraj seznam iz Beležk in ga prilepi spodaj. Vsaka vrstica je ena pesem.
        Za izvajalca uporabi pomišljaj, link pa lahko dodaš kar na konec vrstice.
      </p>
      <div class="field">
        <textarea id="import-text" rows="9" placeholder="Na Golici – Avsenik&#10;Slovenija, od kod lepote – Avsenik https://youtu.be/…&#10;Šuštarska polka"></textarea>
      </div>
      <div class="field">
        <span class="label">Kje sem se jih naučil</span>
        <div class="segmented" role="radiogroup">
          ${Object.entries(SOURCES).map(([k, v]) => `
            <input type="radio" name="imp-source" id="imp-${k}" value="${k}" ${k === 'sam' ? 'checked' : ''}>
            <label for="imp-${k}">${esc(v.short)}</label>`).join('')}
        </div>
        <div class="help">Pozneje lahko vsako pesem še posebej urediš.</div>
      </div>
      <div class="sheet__footer">
        <button class="btn btn--ghost" data-act="close">Prekliči</button>
        <button class="btn btn--primary" data-act="next">Naprej</button>
      </div>
    `, {
      onMount(root) {
        root.addEventListener('click', (e) => {
          const b = e.target.closest('[data-act]');
          if (!b) return;
          if (b.dataset.act === 'close') return closeSheet();
          if (b.dataset.act === 'next') {
            const text = $('#import-text', root).value;
            const source = $('input[name="imp-source"]:checked', root).value;
            const list = parseText(text, source);
            if (!list.length) return toast('Ni najdenih pesmi – prilepi vsaj eno vrstico.');
            showImportPreview(list, 'seznama');
          }
        });
      },
    });
  }

  function importFile(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return toast('Datoteka je prevelika.');
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const list = parseImport(String(reader.result), 'drugo');
        if (!list.length) return toast('V datoteki ni pesmi.');
        showImportPreview(list, 'datoteke');
      } catch (err) {
        toast(err.message || 'Datoteke ni bilo mogoče prebrati.');
      }
    };
    reader.onerror = () => toast('Datoteke ni bilo mogoče prebrati.');
    reader.readAsText(file);
  }

  /** Pokaže seznam pesmi za uvoz – uporabnik izbere, katere doda. */
  function showImportPreview(list, fromLabel) {
    const existing = new Map(songs.map((s) => [dupeKey(s), s]));
    const items = list.map((s, i) => ({ i, song: s, dupe: existing.has(dupeKey(s)) }));
    ui.pendingImport = items;
    const newCount = items.filter((x) => !x.dupe).length;
    const dupeCount = items.length - newCount;

    openSheet(`
      <div class="sheet__header">
        <h2>Uvoz iz ${esc(fromLabel)}</h2>
        <button class="icon-action" data-act="close" aria-label="Zapri">${ICON.close}</button>
      </div>
      <div class="import-summary">
        <span class="badge badge--sam">${newCount} ${plural(newCount, 'nova', 'novi', 'nove', 'novih')}</span>
        ${dupeCount ? `<span class="badge badge--ucim">${dupeCount} že ${plural(dupeCount, 'obstaja', 'obstajata', 'obstajajo', 'obstaja')}</span>` : ''}
      </div>
      ${dupeCount ? `<p class="help" style="color:var(--muted);font-size:13px;margin:0 0 4px">Pesmi, ki jih že imaš, so privzeto izključene. Če jih označiš, se obstoječe posodobijo s podatki iz datoteke.</p>` : ''}
      <div class="import-toolbar">
        <span id="imp-count"></span>
        <button class="link-btn" data-act="toggle-all">Izberi vse</button>
      </div>
      <div class="import-list">
        ${items.map(({ i, song, dupe }) => `
          <label class="import-item${dupe ? ' is-dupe' : ''}">
            <input type="checkbox" data-i="${i}" ${dupe ? '' : 'checked'}>
            <span class="import-item__body">
              <span class="import-item__title">${esc(song.title)}</span>
              <span class="import-item__meta">${esc([song.artist, song.tuning, SOURCES[song.source].label, youtubeId(song.youtube) ? 'YouTube ✓' : ''].filter(Boolean).join(' · '))}</span>
            </span>
          </label>`).join('')}
      </div>
      <div class="sheet__footer">
        <button class="btn btn--ghost" data-act="close">Prekliči</button>
        <button class="btn btn--primary" data-act="import" id="imp-go">Uvozi</button>
      </div>
    `, {
      onMount(root) {
        const boxes = $$('input[type="checkbox"]', root);
        const update = () => {
          const n = boxes.filter((b) => b.checked).length;
          $('#imp-count', root).textContent = `Izbrano: ${n} od ${boxes.length}`;
          $('#imp-go', root).textContent = n ? `Uvozi (${n})` : 'Uvozi';
          $('#imp-go', root).disabled = n === 0;
          $('[data-act="toggle-all"]', root).textContent = n === boxes.length ? 'Počisti izbiro' : 'Izberi vse';
        };
        update();
        root.addEventListener('change', update);
        root.addEventListener('click', (e) => {
          const b = e.target.closest('[data-act]');
          if (!b) return;
          if (b.dataset.act === 'close') return closeSheet();
          if (b.dataset.act === 'toggle-all') {
            const all = boxes.every((x) => x.checked);
            boxes.forEach((x) => { x.checked = !all; });
            update();
          }
          if (b.dataset.act === 'import') {
            const chosen = boxes.filter((x) => x.checked).map((x) => items[Number(x.dataset.i)]);
            applyImport(chosen);
          }
        });
      },
    });
  }

  function applyImport(chosen) {
    let added = 0, updated = 0;
    const now = Date.now();
    for (const { song } of chosen) {
      const idx = songs.findIndex((s) => dupeKey(s) === dupeKey(song));
      if (idx >= 0) {
        // Prazna polja iz datoteke (npr. starejša kopija brez tempa) ne izbrišejo obstoječih
        const { id, createdAt, ...rest } = song;
        const filled = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== '' && v !== null));
        songs[idx] = { ...songs[idx], ...filled, updatedAt: now };
        updated++;
      } else {
        songs.push({ ...song, id: uid(), createdAt: song.createdAt || now, updatedAt: now });
        added++;
      }
    }
    saveSongs();
    renderAll();
    closeSheet();
    const parts = [];
    if (added) parts.push(`dodanih ${added}`);
    if (updated) parts.push(`posodobljenih ${updated}`);
    toast(parts.length ? `Uvoz končan: ${parts.join(', ')}` : 'Nič ni bilo uvoženo');
    switchView('view-songs');
  }

  /* ==========================================================
     NAVIGACIJA IN DOGODKI
     ========================================================== */
  function switchView(id) {
    $$('.view').forEach((v) => v.classList.toggle('is-active', v.id === id));
    $$('.tab').forEach((t) => t.classList.toggle('is-active', t.dataset.view === id));
    if (id !== 'view-songs' && ui.selecting) setSelecting(false);
    if (id === 'view-random') updateRandomHint();
    if (id === 'view-more') renderStats();
    window.scrollTo({ top: 0 });
  }

  function renderAll() {
    renderList();
    renderStats();
    updateRandomHint();
  }

  function runAction(action) {
    switch (action) {
      case 'add': showForm(); break;
      case 'import-text': showImportText(); break;
      case 'import-json': $('#json-file').click(); break;
      case 'select-mode':
        if (!songs.length) return toast('Najprej dodaj kakšno pesem.');
        switchView('view-songs');
        setSelecting(true);
        toast('Označi pesmi in pritisni Izvozi');
        break;
      case 'export-all':
        if (!songs.length) return toast('Ni pesmi za izvoz.');
        exportSongs(sortSongs(songs, 'title'), { backup: true });
        break;
      case 'wipe':
        if (!songs.length) return toast('Seznam je že prazen.');
        if (confirm(`Res izbrišem vseh ${songsWord(songs.length)}? Priporočam, da prej narediš varnostno kopijo.`)) {
          songs = []; saveSongs(); renderAll();
          ui.audioIds.clear();
          audioStore.clear().catch(console.error);
          toast('Vse pesmi izbrisane');
        }
        break;
    }
  }

  function bindEvents() {
    // Zavihki
    $$('.tab').forEach((t) => t.addEventListener('click', () => switchView(t.dataset.view)));

    // Gumbi z data-action
    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]');
      if (el) runAction(el.dataset.action);
    });

    // Iskanje
    $('#search').addEventListener('input', (e) => { ui.query = e.target.value; renderList(); });

    // Filtri
    $('#filter-chips').addEventListener('click', (e) => {
      const c = e.target.closest('.chip');
      if (!c) return;
      ui.filter = c.dataset.filter;
      $$('#filter-chips .chip').forEach((x) => x.classList.toggle('is-active', x === c));
      renderList();
    });

    $('#category-chips').addEventListener('click', (e) => {
      const c = e.target.closest('[data-category]');
      if (!c) return;
      ui.category = ui.category === c.dataset.category ? '' : c.dataset.category;
      renderList();
    });

    $('#sort-btn').addEventListener('click', showSortMenu);

    // Seznam: klik in dolg pritisk
    const listEl = $('#song-list');
    let pressTimer = null, longPressed = false;
    listEl.addEventListener('pointerdown', (e) => {
      const item = e.target.closest('.song');
      if (!item) return;
      longPressed = false;
      pressTimer = setTimeout(() => {
        longPressed = true;
        if (navigator.vibrate) navigator.vibrate(20);
        if (!ui.selecting) setSelecting(true);
        toggleSelected(item.dataset.id);
      }, 500);
    });
    const cancelPress = () => clearTimeout(pressTimer);
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => listEl.addEventListener(ev, cancelPress));
    listEl.addEventListener('scroll', cancelPress, { passive: true });
    window.addEventListener('scroll', cancelPress, { passive: true });
    listEl.addEventListener('contextmenu', (e) => { if (e.target.closest('.song')) e.preventDefault(); });
    listEl.addEventListener('click', (e) => {
      const item = e.target.closest('.song');
      if (!item) return;
      if (longPressed) { longPressed = false; return; }
      if (ui.selecting) toggleSelected(item.dataset.id);
      else showDetail(item.dataset.id);
    });

    // Izbira več
    $('#select-btn').addEventListener('click', () => {
      if (!songs.length) return toast('Najprej dodaj kakšno pesem.');
      setSelecting(!ui.selecting);
    });
    $('#select-cancel').addEventListener('click', () => setSelecting(false));
    $('#select-all').addEventListener('click', () => {
      const visible = filteredSongs();
      const all = visible.every((s) => ui.selected.has(s.id));
      visible.forEach((s) => (all ? ui.selected.delete(s.id) : ui.selected.add(s.id)));
      renderList();
    });
    $('#select-export').addEventListener('click', async () => {
      const list = sortSongs(songs.filter((s) => ui.selected.has(s.id)), 'title');
      const done = await exportSongs(list);
      if (done) setSelecting(false);
    });
    $('#select-delete').addEventListener('click', () => {
      const n = ui.selected.size;
      if (!n) return;
      if (!confirm(`Izbrišem ${songsWord(n)}?`)) return;
      songs = songs.filter((s) => !ui.selected.has(s.id));
      removeAudio([...ui.selected]);
      saveSongs();
      setSelecting(false);
      renderAll();
      toast(`Izbrisano: ${songsWord(n)}`);
    });

    // Uvoz datoteke
    $('#json-file').addEventListener('change', (e) => {
      importFile(e.target.files[0]);
      e.target.value = '';
    });

    // Naključna
    $('#shuffle-btn').addEventListener('click', pickRandom);
    $('#random-chips').addEventListener('click', (e) => {
      const c = e.target.closest('.chip');
      if (!c) return;
      prefs.pool = c.dataset.pool;
      savePrefs();
      updateRandomHint();
    });
    $('#random-card').addEventListener('click', (e) => {
      const b = e.target.closest('[data-detail]');
      if (b) showDetail(b.dataset.detail);
    });

    // Sheet
    $('#sheet-backdrop').addEventListener('click', closeSheet);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (ui.sheetOpen) closeSheet();
        else if (ui.selecting) setSelecting(false);
      }
    });

    // Sinhronizacija med zavihki brskalnika
    window.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEY) { songs = loadSongs(); renderAll(); }
    });
  }

  /* ==========================================================
     ZAGON
     ========================================================== */
  bindEvents();
  renderAll();
  audioStore.ids().then((ids) => { ui.audioIds = new Set(ids); }).catch(console.error);

  // Prosi brskalnik, naj podatkov ne briše samodejno
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persisted().then((p) => { if (!p) navigator.storage.persist(); }).catch(() => {});
  }

  // Service worker za delovanje brez interneta
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW ni registriran', err));
    });
  }
})();
