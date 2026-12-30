/* ==========================================================
   Repertoar – ocena tonalitete in tempa posnetka
   Teče v ozadju (Web Worker), da se aplikacija med računanjem ne ustavi.
   Vhod: mono posnetek s frekvenco 22050 Hz.
   ========================================================== */
(function (root) {
  'use strict';

  const SR = 22050;
  const MAX_SECONDS = 240;

  // Slovenska imena: B = Bb, H = B
  const MAJOR = ['C', 'Des', 'D', 'Es', 'E', 'F', 'Ges', 'G', 'As', 'A', 'B', 'H'];
  const MINOR = ['c', 'cis', 'd', 'es', 'e', 'f', 'fis', 'g', 'gis', 'a', 'b', 'h'];

  // Temperleyjeva profila: teža posamezne stopnje v duru oz. molu. Od znanih profilov
  // ta najbolje loči toniko od dominante, ki je v polkah in valčkih zelo pogosta.
  const PROFILE_MAJOR = [5, 2, 3.5, 2, 4.5, 4, 2, 4.5, 2, 3.5, 1.5, 4];
  const PROFILE_MINOR = [5, 2, 3.5, 4.5, 2, 4, 2, 4.5, 3.5, 2, 1.5, 4];

  /** Pripravi FFT dane velikosti; vrne funkcijo, ki v `mag` zapiše amplitude okvira. */
  function createSpectrum(size) {
    const half = size / 2;
    const cos = new Float64Array(half), sin = new Float64Array(half);
    const window = new Float64Array(size), rev = new Uint32Array(size);
    const re = new Float64Array(size), im = new Float64Array(size);
    const bits = Math.log2(size);
    for (let i = 0; i < half; i++) {
      cos[i] = Math.cos((2 * Math.PI * i) / size);
      sin[i] = -Math.sin((2 * Math.PI * i) / size);
    }
    for (let i = 0; i < size; i++) {
      window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
      rev[i] = (rev[i >> 1] >> 1) | ((i & 1) << (bits - 1));
    }
    return (y, start, mag) => {
      for (let i = 0; i < size; i++) {
        re[rev[i]] = y[start + i] * window[i];
        im[i] = 0;
      }
      for (let len = 2; len <= size; len *= 2) {
        const h = len / 2, step = size / len;
        for (let i = 0; i < size; i += len) {
          for (let j = 0; j < h; j++) {
            const a = i + j, b = a + h, c = cos[j * step], s = sin[j * step];
            const tr = re[b] * c - im[b] * s, ti = re[b] * s + im[b] * c;
            re[b] = re[a] - tr; im[b] = im[a] - ti;
            re[a] += tr; im[a] += ti;
          }
        }
      }
      for (let i = 0; i <= half; i++) mag[i] = Math.hypot(re[i], im[i]);
    };
  }

  function correlation(a, b) {
    const n = a.length;
    const ma = a.reduce((x, y) => x + y) / n, mb = b.reduce((x, y) => x + y) / n;
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < n; i++) {
      const p = a[i] - ma, q = b[i] - mb;
      ab += p * q; aa += p * p; bb += q * q;
    }
    return ab / Math.sqrt(aa * bb);
  }

  function detectKey(y) {
    const size = 8192, hop = 4096;
    const spectrum = createSpectrum(size);
    const mag = new Float64Array(size / 2 + 1);
    const weights = new Float64Array(mag.length);
    const lo = Math.ceil((100 * size) / SR), hi = Math.floor((2000 * size) / SR);

    for (let start = 0; start + size <= y.length; start += hop) {
      spectrum(y, start, mag);
      // Samo spektralni vrhovi: to so dejanski toni, ne šum med njimi
      const peaks = [];
      let max = 0;
      for (let i = lo; i <= hi; i++) {
        if (mag[i] > mag[i - 1] && mag[i] > mag[i + 1]) {
          peaks.push(i);
          max = Math.max(max, mag[i]);
        }
      }
      // Vsak trenutek šteje enako, ne glede na glasnost
      for (const i of peaks) weights[i] += Math.sqrt(mag[i] / (max + 1e-9));
    }

    const midi = (i) => 69 + 12 * Math.log2((i * SR) / size / 440);
    // Posnetek ni nujno uglašen na 440 Hz (npr. harmonika na 442), zato odmik izračunamo
    let x = 0, z = 0;
    for (let i = lo; i <= hi; i++) {
      x += weights[i] * Math.cos(2 * Math.PI * midi(i));
      z += weights[i] * Math.sin(2 * Math.PI * midi(i));
    }
    const offset = Math.atan2(z, x) / (2 * Math.PI);

    // Vrh je lahko tudi alikvotni ton nižjega tona. Brez tega bi 3. alikvot (kvinta)
    // pogosto prevesil oceno na dominanto, npr. F-dur namesto B-dur.
    const chroma = new Array(12).fill(0);
    for (let harmonic = 1; harmonic <= 5; harmonic++) {
      for (let i = lo; i <= hi; i++) {
        const pitch = Math.round(midi(i) - offset - 12 * Math.log2(harmonic));
        chroma[((pitch % 12) + 12) % 12] += weights[i] * 0.7 ** (harmonic - 1);
      }
    }

    let best = { score: -Infinity, name: '' };
    for (let tonic = 0; tonic < 12; tonic++) {
      const rotated = chroma.map((_, i) => chroma[(i + tonic) % 12]);
      const major = correlation(rotated, PROFILE_MAJOR), minor = correlation(rotated, PROFILE_MINOR);
      if (major > best.score) best = { score: major, name: `${MAJOR[tonic]}-dur` };
      if (minor > best.score) best = { score: minor, name: `${MINOR[tonic]}-mol` };
    }
    return best.name;
  }

  function detectTempo(y) {
    const size = 1024, hop = 256;
    const spectrum = createSpectrum(size);
    let mag = new Float64Array(size / 2 + 1), prev = new Float64Array(mag.length);

    // Moč nastopov tonov: koliko se spekter okrepi glede na prejšnji okvir
    const onset = [];
    for (let start = 0; start + size <= y.length; start += hop) {
      spectrum(y, start, mag);
      let sum = 0;
      for (let i = 0; i < mag.length; i++) {
        mag[i] = Math.log1p(100 * mag[i]);
        sum += Math.max(0, mag[i] - prev[i]);
      }
      if (start) onset.push(sum);
      [mag, prev] = [prev, mag];
    }
    const mean = onset.reduce((a, b) => a + b) / onset.length;
    const signal = Float64Array.from(onset, (v) => v - mean);

    // Avtokorelacija: pri zamiku, ki ustreza dobi, se nastopi ujemajo sami s seboj
    const framesPerMinute = (60 * SR) / hop;
    const corr = new Float64Array(Math.ceil((framesPerMinute / 60) * 4) + 2);
    for (let lag = 0; lag < corr.length; lag++) {
      let sum = 0;
      for (let i = lag; i < signal.length; i++) sum += signal[i] * signal[i - lag];
      corr[lag] = sum / (signal.length - lag);
    }
    const at = (lag) => {
      const i = Math.floor(lag);
      return corr[i] + (corr[i + 1] - corr[i]) * (lag - i);
    };

    let best = { score: -Infinity, bpm: 0 };
    for (let bpm = 60; bpm <= 220; bpm += 0.5) {
      const lag = framesPerMinute / bpm;
      // Dobo potrdijo tudi njeni večkratniki; rahlo dajemo prednost tempu okoli 135
      const match = Math.max(0, at(lag) + at(lag * 2) + at(lag * 3) + at(lag * 4));
      const score = match * Math.exp(-0.5 * (Math.log2(bpm / 135) / 0.8) ** 2);
      if (score > best.score) best = { score, bpm };
    }
    return Math.round(best.bpm);
  }

  function analyze(samples) {
    const y = samples.subarray(0, MAX_SECONDS * SR);
    if (y.length < 10 * SR || !y.some((v) => Math.abs(v) > 1e-4)) {
      throw new Error('Posnetek je prekratek ali prazen.');
    }
    return { key: detectKey(y), tempo: detectTempo(y) };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { analyze, SR };
  } else {
    root.onmessage = (e) => {
      try { root.postMessage({ result: analyze(e.data) }); } catch (err) { root.postMessage({ error: err.message }); }
    };
  }
})(typeof self !== 'undefined' ? self : this);
