/* ==========================================================
   Repertoar – branje podatkov iz YouTube linka
   Naslov in izvajalca dobimo iz javnega opisa videa (oEmbed).
   ========================================================== */
(function (root) {
  'use strict';

  function normKey(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  // Dodatki v naslovih videov, ki niso del imena pesmi
  const JUNK = '(?:official|uradni|music|lyrics?|besedilo|video ?spot|video|audio|visualizer|spot|hd|hq|4k|full|cover|live|v živo)';
  const JUNK_IN_BRACKETS = new RegExp(`\\s*[([][^)\\]]*(?<!\\p{L})${JUNK}(?!\\p{L})[^)\\]]*[)\\]]`, 'giu');
  const JUNK_AT_END = /[\s,-]+(?:official|uradni)(?:\s+(?:music|lyrics?|video|audio|spot|videospot|hd|4k))*\s*$/i;
  const BAND_WORD = /^(?:ansambel|ans\.?|trio|kvintet|kvartet|skupina|narodnozabavni)\s/i;

  const CATEGORY_WORDS = [
    ['polka', /polk[aeio]/],
    ['valček', /valc(?:ek|ka|ki|kov)|waltz|walzer/],
    ['koračnica', /koracnic|marsch|\bmarch\b/],
    ['instrumental', /instrumental/],
    ['ljudska', /ljudsk/],
  ];

  function guessCategories(text) {
    const t = normKey(text);
    return CATEGORY_WORDS.filter(([, re]) => re.test(t)).map(([name]) => name);
  }

  const cleanChannel = (s) => String(s || '').replace(/\s+-\s+Topic$/i, '').replace(/\s*VEVO$/, '').replace(/\s+Official$/i, '').trim();
  const cleanPart = (s) => s.replace(/^["'»«„“”\s]+|["'»«„“”\s]+$/g, '');

  /**
   * Iz naslova videa in imena kanala ugotovi naslov pesmi in izvajalca.
   * Običajno je »Izvajalec - Naslov«; vrstni red obrnemo, če je izvajalec očitno na drugem mestu.
   */
  function parseVideoTitle(rawTitle, rawChannel, knownArtists = []) {
    const channel = cleanChannel(rawChannel);
    const raw = String(rawTitle || '');
    const text = raw.replace(JUNK_IN_BRACKETS, '').replace(JUNK_AT_END, '').trim() || raw.trim();
    const categories = guessCategories(raw);

    let parts = text.split(/\s+[-–—]\s+/);
    if (parts.length > 1) parts = parts.map((p) => p.split(/\s*\|\s*/)[0]);
    else parts = text.split(/\s*\|\s*/);
    parts = parts.map(cleanPart).filter(Boolean);

    if (parts.length < 2) return { title: parts[0] || text, artist: channel, categories };

    const [a, ...others] = parts;
    const b = others.join(' – ');
    const names = [channel, ...knownArtists].map(normKey).filter((n) => n.length > 3);
    const isArtist = (s) => {
      const k = normKey(s);
      return BAND_WORD.test(s) || (k.length > 3 && names.some((n) => n.includes(k) || k.includes(n)));
    };
    return isArtist(b) && !isArtist(a)
      ? { title: a, artist: b, categories }
      : { title: b, artist: a, categories };
  }

  async function getJSON(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error || `Napaka ${res.status}`);
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Vrne { title, author_name } za video; poskusi več virov po vrsti. */
  async function fetchVideoInfo(id) {
    const watch = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
    const sources = [
      () => getJSON(`https://www.youtube.com/oembed?format=json&url=${watch}`),
      () => getJSON(`https://noembed.com/embed?url=${watch}`),
    ];
    let last;
    for (const load of sources) {
      try {
        const d = await load();
        if (d.title) return d;
      } catch (err) { last = err; }
    }
    throw last || new Error('Podatkov o videu ni bilo mogoče prebrati.');
  }

  const api = { normKey, parseVideoTitle, fetchVideoInfo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RepertoarYT = api;
})(typeof self !== 'undefined' ? self : this);
