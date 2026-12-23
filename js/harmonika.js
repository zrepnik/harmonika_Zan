/* ==========================================================
   Harmonika – trivrstna diatonična harmonika in test tipk
   1. RAZPORED   kateri gumb da kateri ton (tu popravljaš tone)
   2. ZVOK       Web Audio, vsak ton so trije rahlo razglašeni jezički
   3. IGRANJE    tipkovnica, dotik, miška in meh
   4. TEST TIPK  koliko tipk hkrati zazna naprava
   ========================================================== */
(() => {
  'use strict';

  /* ==========================================================
     1. RAZPORED
     Številke so poltoni od osnovnega tona vrste, od nizkih k visokim.
     Isti stolpec v stisk in razteg = isti gumb.
     ========================================================== */
  const STISK = [-5, 0, 4, 7, 12, 16, 19, 24, 28, 31];
  const RAZTEG = {
    // zunanja vrsta nima istega tona na stisk in razteg
    zunanja: [-1, 2, 5, 9, 11, 14, 17, 21, 23, 26],
    // 4. gumb je enak na stisk in razteg (Gleichton)
    ostali: [-1, 2, 5, 7, 9, 11, 14, 17, 21, 23],
  };

  // tonic = MIDI številka (60 = c'); zapisano za B-Es-As
  const ROWS = [
    { id: 'z', name: 'Zunanja', tonic: 58, push: STISK, pull: RAZTEG.zunanja, same: -1,
      keys: ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash'] },
    { id: 's', name: 'Srednja', tonic: 63, push: STISK, pull: RAZTEG.ostali, same: 3,
      keys: ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'] },
    { id: 'n', name: 'Notranja', tonic: 68, push: STISK, pull: RAZTEG.ostali, same: 3,
      keys: ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP'] },
  ];
  const BASS_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6'];

  // Premik v poltonih glede na B-Es-As
  const TUNINGS = [
    ['B-Es-As', 0], ['H-E-A', 1], ['C-F-B', 2], ['Cis-Fis-H', 3],
    ['G-C-F', -3], ['Gis-Cis-Fis', -2], ['A-D-G', -1],
  ];

  const SHARPS = ['c', 'cis', 'd', 'dis', 'e', 'f', 'fis', 'g', 'gis', 'a', 'ais', 'h'];
  const FLATS = ['c', 'des', 'd', 'es', 'e', 'f', 'ges', 'g', 'as', 'a', 'b', 'h'];
  const mod12 = (n) => ((n % 12) + 12) % 12;
  // Tonalitete z nižaji: F, B, Es, As
  const namesFor = (tonic) => ([5, 10, 3, 8].includes(mod12(tonic)) ? FLATS : SHARPS);
  const upper = (s) => s[0].toUpperCase() + s.slice(1);

  function noteName(midi, names) {
    const octave = Math.floor(midi / 12) - 4; // 1 = enočrtana
    const n = names[mod12(midi)];
    if (octave > 0) return n + '’'.repeat(octave);
    return octave === 0 ? n : upper(n);
  }

  /** Vsi gumbi za izbrano uglasitev: Map id -> gumb. */
  function buildButtons(shift) {
    const map = new Map();
    const names3 = TUNINGS.find((t) => t[1] === shift)[0].split('-');
    ROWS.forEach((row, r) => {
      const tonic = row.tonic + shift;
      const names = names3[r].endsWith('is') ? SHARPS : namesFor(tonic);
      row.keys.forEach((code, i) => {
        const push = tonic + row.push[i];
        const pull = tonic + row.pull[i];
        map.set(row.id + i, {
          id: row.id + i, row: row.id, code, kind: 'melody', same: i === row.same,
          push: { notes: [push], label: noteName(push, names) },
          pull: { notes: [pull], label: noteName(pull, names) },
        });
      });
      // Basi: stisk = tonika vrste, razteg = dominanta
      const bass = (root) => 36 + mod12(root);
      const chord = (root) => [0, 4, 7].map((x) => 53 + mod12(root + x - 53));
      const label = (root) => upper(names[mod12(root)]);
      const pair = (kind, make, i, suffix) => map.set('b' + i, {
        id: 'b' + i, row: 'b', code: BASS_KEYS[i], kind, same: false,
        push: { notes: [].concat(make(tonic)), label: label(tonic) + suffix },
        pull: { notes: [].concat(make(tonic + 7)), label: label(tonic + 7) + suffix },
      });
      pair('bass', bass, r * 2, ' bas');
      pair('chord', chord, r * 2 + 1, ' dur');
    });
    return map;
  }

  /* ---------------- Nastavitve ---------------- */
  const PREFS_KEY = 'repertoar.harmonika.v1';
  const prefs = { shift: 0, bellows: 'hold', volume: 70 };
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY)) || {};
    if (TUNINGS.some((t) => t[1] === saved.shift)) prefs.shift = saved.shift;
    if (['hold', 'toggle'].includes(saved.bellows)) prefs.bellows = saved.bellows;
    if (saved.volume >= 0 && saved.volume <= 100) prefs.volume = Number(saved.volume);
  } catch { /* pokvarjene nastavitve: ostanejo privzete */ }
  const savePrefs = () => {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* shramba ni na voljo */ }
  };

  /* ==========================================================
     2. ZVOK
     ========================================================== */
  const audio = { ctx: null, master: null, wave: null };

  function initAudio() {
    if (!audio.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      const ctx = new Ctx({ latencyHint: 'interactive' });
      // Jeziček ima veliko višjih harmonikov, zato zveni ostro
      const amps = [0, 1, 0.72, 0.62, 0.4, 0.34, 0.24, 0.2, 0.14, 0.12, 0.09, 0.07, 0.05, 0.04, 0.03, 0.02];
      const wave = ctx.createPeriodicWave(new Float32Array(amps.length), new Float32Array(amps));
      const master = ctx.createGain();
      const body = ctx.createBiquadFilter(); // odmev lesenega ohišja
      body.type = 'peaking'; body.frequency.value = 1100; body.Q.value = 0.8; body.gain.value = 4;
      const top = ctx.createBiquadFilter();
      top.type = 'lowpass'; top.frequency.value = 6500;
      const limiter = ctx.createDynamicsCompressor(); // da več tonov hkrati ne popači
      limiter.threshold.value = -14; limiter.ratio.value = 8; limiter.attack.value = 0.004;
      master.connect(body).connect(top).connect(limiter).connect(ctx.destination);
      Object.assign(audio, { ctx, wave, master });
      setVolume();
    }
    if (audio.ctx.state !== 'running') audio.ctx.resume().catch(() => {});
    return true;
  }

  function setVolume() {
    if (audio.master) audio.master.gain.setTargetAtTime((prefs.volume / 100) ** 2, audio.ctx.currentTime, 0.02);
  }

  function startVoice(kind, notes) {
    const { ctx } = audio;
    const now = ctx.currentTime;
    const env = ctx.createGain();
    const level = { melody: 0.16, bass: 0.2, chord: 0.06 }[kind];
    const attack = kind === 'bass' ? 0.03 : 0.015;
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(level, now + attack);
    env.connect(audio.master);

    const oscs = [];
    const reed = (freq, gain) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.setPeriodicWave(audio.wave);
      osc.frequency.value = freq;
      g.gain.value = gain;
      osc.connect(g).connect(env);
      osc.start(now);
      oscs.push(osc);
    };
    notes.forEach((midi) => {
      const f = 440 * 2 ** ((midi - 69) / 12);
      if (kind === 'melody') {
        const beat = 1.6 + f / 220; // utripanje v Hz, višje je hitrejše
        reed(f, 1); reed(f + beat, 0.75); reed(f - beat, 0.75);
      } else if (kind === 'bass') {
        reed(f, 1); reed(f * 2, 0.7); reed(f * 4 + 0.6, 0.25);
      } else {
        reed(f, 1); reed(f * 2 + 1.2, 0.5);
      }
    });
    return { env, oscs, level, attack, start: now };
  }

  function stopVoice(v) {
    const now = audio.ctx.currentTime;
    const g = v.env.gain;
    // Trenutno glasnost izračunamo sami, ker cancelAndHoldAtTime ni povsod podprt
    const level = v.level * Math.min(1, (now - v.start) / v.attack);
    g.cancelScheduledValues(now);
    g.setValueAtTime(level, now);
    g.linearRampToValueAtTime(0, now + 0.035);
    v.oscs.forEach((o) => o.stop(now + 0.05));
    v.oscs[0].onended = () => v.env.disconnect();
  }

  /* ==========================================================
     3. IGRANJE
     ========================================================== */
  const $ = (sel) => document.querySelector(sel);
  const view = $('#view-harmonika');
  const stage = $('#hm-stage');
  const bellowsBtn = $('#hm-bellows');

  let buttons = buildButtons(prefs.shift);
  let codeToId = new Map();
  let mode = 'play';
  let pulling = false;
  const holders = new Map();       // vir (tipka ali prst) -> id gumba
  const bellowsHolders = new Set(); // viri, ki držijo meh
  const voices = new Map();        // id gumba -> glas

  const isActive = () => view.classList.contains('is-active');

  /* Oznake tipk: kjer brskalnik pove razpored, ga uporabimo, sicer slovenski */
  const labels = {
    KeyY: 'Z', KeyZ: 'Y', Semicolon: 'Č', Slash: '-', Comma: ',', Period: '.', Space: 'Preslednica',
  };
  const keyLabel = (code) => labels[code] || code.replace(/^(Key|Digit)/, '');

  function render() {
    codeToId = new Map([...buttons.values()].map((b) => [b.code, b.id]));
    const names = TUNINGS.find((t) => t[1] === prefs.shift)[0].split('-');
    const btn = (b) => `<div class="hm-btn hm-btn--${b.kind}${b.same ? ' hm-btn--same' : ''}" data-btn="${b.id}">
      <b></b><small>${keyLabel(b.code)}</small></div>`;
    const list = [...buttons.values()];
    const row = (id, title) => `<div class="hm-row hm-row--${id}"><span class="hm-row__name">${title}</span>
      ${list.filter((b) => b.row === id).map(btn).join('')}</div>`;
    stage.innerHTML = `<div class="hm-treble">${row('z', names[0])}${row('s', names[1])}${row('n', names[2])}</div>
      <div class="hm-bass">${row('b', 'Basi')}</div>`;
    paintDirection();
  }

  function paintDirection() {
    const dir = pulling ? 'pull' : 'push';
    view.classList.toggle('is-pull', pulling);
    stage.querySelectorAll('.hm-btn').forEach((el) => {
      el.firstElementChild.textContent = buttons.get(el.dataset.btn)[dir].label;
    });
    bellowsBtn.querySelector('strong').textContent = pulling ? '◀ Razteg ▶' : '▶ Stisk ◀';
  }

  /** Uskladi zvok s tem, kar je trenutno pritisnjeno. */
  function sync() {
    const wanted = new Set(holders.values());
    voices.forEach((v, id) => {
      if (!wanted.has(id)) { stopVoice(v); voices.delete(id); }
    });
    wanted.forEach((id) => {
      if (voices.has(id) || !initAudio()) return;
      const b = buttons.get(id);
      voices.set(id, startVoice(b.kind, b[pulling ? 'pull' : 'push'].notes));
    });
    stage.querySelectorAll('.hm-btn').forEach((el) => el.classList.toggle('is-down', wanted.has(el.dataset.btn)));
  }

  function setPulling(next) {
    if (next === pulling) return;
    pulling = next;
    // Meh se obrne: vsi držani gumbi takoj zazvenijo v drugi smeri
    voices.forEach(stopVoice);
    voices.clear();
    paintDirection();
    sync();
  }

  function bellowsDown(src) {
    if (bellowsHolders.has(src)) return;
    bellowsHolders.add(src);
    if (prefs.bellows === 'toggle') setPulling(!pulling);
    else setPulling(true);
  }
  function bellowsUp(src) {
    if (!bellowsHolders.delete(src)) return;
    if (prefs.bellows === 'hold' && !bellowsHolders.size) setPulling(false);
  }

  function releaseAll() {
    holders.clear();
    bellowsHolders.clear();
    if (prefs.bellows === 'hold') setPulling(false);
    sync();
    test.down.clear();
    test.touches.clear();
    renderTest();
  }

  /* ---------------- Tipkovnica ---------------- */
  const isField = (el) => el instanceof Element && el.matches('input, select, textarea');

  document.addEventListener('keydown', (e) => {
    if (!isActive() || isField(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (mode === 'test') {
      if (['Tab', 'Enter', 'Escape'].includes(e.code)) return;
      e.preventDefault();
      if (!e.repeat) testKeyDown(e.code);
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) bellowsDown('key');
      return;
    }
    const id = codeToId.get(e.code);
    if (!id) return;
    e.preventDefault();
    if (e.repeat) return;
    holders.set(e.code, id);
    sync();
  });

  document.addEventListener('keyup', (e) => {
    if (!isActive()) return;
    // Preslednica bi sicer kliknila gumb, ki ima fokus
    if (e.code === 'Space' && !isField(e.target)) e.preventDefault();
    if (e.code === 'Space') bellowsUp('key');
    if (holders.delete(e.code)) sync();
    if (test.down.delete(e.code)) renderTest();
  });

  /* ---------------- Dotik in miška ---------------- */
  const btnAt = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const b = el && el.closest('.hm-btn');
    return b ? b.dataset.btn : null;
  };
  stage.addEventListener('pointerdown', (e) => {
    const id = btnAt(e);
    if (!id || e.button > 0) return;
    e.preventDefault();
    stage.setPointerCapture(e.pointerId);
    holders.set(e.pointerId, id);
    sync();
  });
  stage.addEventListener('pointermove', (e) => {
    // Prst lahko zdrsne z gumba na gumb
    if (!holders.has(e.pointerId)) return;
    const id = btnAt(e);
    if (id && id !== holders.get(e.pointerId)) { holders.set(e.pointerId, id); sync(); }
  });
  ['pointerup', 'pointercancel'].forEach((ev) => stage.addEventListener(ev, (e) => {
    // iOS zvok dovoli šele ob spustu prsta
    if (audio.ctx && ev === 'pointerup') initAudio();
    if (holders.delete(e.pointerId)) sync();
  }));
  bellowsBtn.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    e.preventDefault();
    bellowsBtn.setPointerCapture(e.pointerId);
    bellowsDown(e.pointerId);
  });
  ['pointerup', 'pointercancel'].forEach((ev) => bellowsBtn.addEventListener(ev, (e) => bellowsUp(e.pointerId)));
  view.addEventListener('contextmenu', (e) => {
    if (e.target.closest('#hm-stage, #hm-bellows, #hm-touch')) e.preventDefault();
  });

  // Ob izgubi fokusa keyup ne pride, zato bi ton obvisel
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
  document.addEventListener('viewchange', releaseAll);

  /* ==========================================================
     4. TEST TIPK
     ========================================================== */
  const COMBOS = [
    { name: '3 toni', codes: ['KeyD', 'KeyF', 'KeyG'] },
    { name: '3 toni + bas in akord', codes: ['KeyG', 'KeyH', 'KeyJ', 'Digit3', 'Digit4'] },
    { name: '3 toni + bas, akord in meh', codes: ['KeyG', 'KeyH', 'KeyJ', 'Digit3', 'Digit4', 'Space'] },
    { name: 'Notranja vrsta + bas, akord in meh', codes: ['KeyT', 'KeyY', 'KeyU', 'Digit5', 'Digit6', 'Space'] },
    { name: 'Zunanja vrsta + bas, akord in meh', codes: ['KeyB', 'KeyN', 'KeyM', 'Digit1', 'Digit2', 'Space'] },
    { name: '5 tonov čez dve vrsti', codes: ['KeyF', 'KeyG', 'KeyH', 'KeyT', 'KeyY'] },
  ];
  const test = { down: new Set(), touches: new Set(), max: 0, maxTouch: 0, step: 0, best: COMBOS.map(() => []) };

  function testKeyDown(code) {
    test.down.add(code);
    test.max = Math.max(test.max, test.down.size);
    const combo = COMBOS[test.step];
    const hit = combo.codes.filter((c) => test.down.has(c));
    if (hit.length > test.best[test.step].length) test.best[test.step] = hit;
    renderTest();
  }

  function renderTest() {
    if (mode !== 'test') return;
    const combo = COMBOS[test.step];
    $('#hm-test-now').textContent = test.down.size;
    $('#hm-test-max').textContent = test.max;
    $('#hm-test-title').textContent = `${test.step + 1}/${COMBOS.length}: ${combo.name}`;
    $('#hm-test-keys').innerHTML = combo.codes
      .map((c) => `<span class="hm-key${test.down.has(c) ? ' is-down' : ''}">${keyLabel(c)}</span>`).join('');
    $('#hm-test-results').innerHTML = COMBOS.map((c, i) => {
      const best = test.best[i];
      const ok = best.length === c.codes.length;
      const missing = c.codes.filter((x) => !best.includes(x)).map(keyLabel).join(', ');
      const text = ok ? '✓ zazna vse' : best.length ? `${best.length}/${c.codes.length}, manjka ${missing}` : 'še ni preverjeno';
      return `<button class="hm-result${i === test.step ? ' is-active' : ''}${ok ? ' is-ok' : ''}" data-step="${i}">
        <span>${c.name}</span><small>${text}</small></button>`;
    }).join('');
    $('#hm-touch').innerHTML = `<strong>${test.touches.size}</strong><span>prstov hkrati, največ ${test.maxTouch}</span>`;
  }

  $('#hm-test-results').addEventListener('click', (e) => {
    const b = e.target.closest('[data-step]');
    if (!b) return;
    test.step = Number(b.dataset.step);
    renderTest();
  });
  $('#hm-test-next').addEventListener('click', () => { test.step = (test.step + 1) % COMBOS.length; renderTest(); });
  const pad = $('#hm-touch');
  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    pad.setPointerCapture(e.pointerId);
    test.touches.add(e.pointerId);
    test.maxTouch = Math.max(test.maxTouch, test.touches.size);
    renderTest();
  });
  ['pointerup', 'pointercancel'].forEach((ev) => pad.addEventListener(ev, (e) => {
    test.touches.delete(e.pointerId);
    renderTest();
  }));

  /* ---------------- Nastavitve in zagon ---------------- */
  $('#hm-mode').addEventListener('click', (e) => {
    const c = e.target.closest('[data-mode]');
    if (!c) return;
    releaseAll();
    mode = c.dataset.mode;
    document.querySelectorAll('#hm-mode .chip').forEach((x) => x.classList.toggle('is-active', x === c));
    $('#hm-play').hidden = mode !== 'play';
    $('#hm-test').hidden = mode !== 'test';
    renderTest();
  });

  const tuningEl = $('#hm-tuning');
  tuningEl.innerHTML = TUNINGS.map(([n, s]) => `<option value="${s}">${n}</option>`).join('');
  tuningEl.value = prefs.shift;
  tuningEl.addEventListener('change', () => {
    releaseAll();
    prefs.shift = Number(tuningEl.value);
    buttons = buildButtons(prefs.shift);
    savePrefs(); render();
    tuningEl.blur(); // da tipke spet igrajo
  });
  const bellowsEl = $('#hm-bellows-mode');
  bellowsEl.value = prefs.bellows;
  bellowsEl.addEventListener('change', () => {
    releaseAll();
    prefs.bellows = bellowsEl.value;
    setPulling(false);
    savePrefs(); paintHint();
    bellowsEl.blur();
  });
  const volumeEl = $('#hm-volume');
  volumeEl.value = prefs.volume;
  volumeEl.addEventListener('input', () => { prefs.volume = Number(volumeEl.value); setVolume(); savePrefs(); });
  volumeEl.addEventListener('change', () => volumeEl.blur());

  function paintHint() {
    bellowsBtn.querySelector('small').textContent = prefs.bellows === 'hold'
      ? 'Drži za razteg (preslednica)' : 'Pritisni za menjavo smeri (preslednica)';
  }

  render();
  paintHint();
  if (navigator.keyboard && navigator.keyboard.getLayoutMap) {
    navigator.keyboard.getLayoutMap().then((map) => {
      map.forEach((ch, code) => { if (code !== 'Space') labels[code] = ch.toUpperCase(); });
      render(); renderTest();
    }).catch(() => {});
  }
})();
