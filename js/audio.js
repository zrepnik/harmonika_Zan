/* ==========================================================
   Repertoar – posnetki (MP3) na napravi
   Shranjevanje v IndexedDB, analiza in predvajanje s
   spremenjeno tonaliteto in tempom.
   ========================================================== */
(function () {
  'use strict';

  /* ---------------- Shramba: id pesmi -> datoteka ---------------- */
  const STORE = 'posnetki';
  let dbPromise;
  function openDb() {
    dbPromise ??= new Promise((resolve, reject) => {
      const req = indexedDB.open('repertoar', 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }
  async function run(mode, action) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }
  const storage = {
    ids: () => run('readonly', (s) => s.getAllKeys()),
    get: (id) => run('readonly', (s) => s.get(id)),
    put: (id, file) => run('readwrite', (s) => s.put(file, id)),
    remove: (id) => run('readwrite', (s) => s.delete(id)),
    clear: () => run('readwrite', (s) => s.clear()),
  };

  /* ---------------- Analiza ---------------- */
  async function decode(context, blob) {
    const data = await blob.arrayBuffer();
    try {
      return await context.decodeAudioData(data);
    } catch {
      throw new Error('Te datoteke ni mogoče prebrati kot posnetek.');
    }
  }

  /** Vrne { key, tempo } – oceno iz posnetka. */
  async function analyze(blob) {
    // Dekoder posnetek hkrati pretvori na 22050 Hz, kar prihrani veliko pomnilnika
    const buffer = await decode(new OfflineAudioContext(1, 1, 22050), blob);
    const mono = buffer.getChannelData(0).slice();
    for (let c = 1; c < buffer.numberOfChannels; c++) {
      const channel = buffer.getChannelData(c);
      for (let i = 0; i < mono.length; i++) mono[i] += channel[i];
    }
    const worker = new Worker('js/analiza.js');
    try {
      return await new Promise((resolve, reject) => {
        worker.onmessage = (e) => (e.data.error ? reject(new Error(e.data.error)) : resolve(e.data.result));
        worker.onerror = () => reject(new Error('Analiza posnetka ni uspela.'));
        worker.postMessage(mono, [mono.buffer]);
      });
    } finally {
      worker.terminate();
    }
  }

  /* ---------------- Predvajalnik ---------------- */
  let context;

  /** onUpdate({ time, duration, playing }) se kliče med predvajanjem. */
  function createPlayer(getBlob, { semitones, rate, onUpdate }) {
    let node = null, loading = null, closed = false;
    let playing = false, time = 0, duration = 0;
    const notify = () => { if (!closed) onUpdate({ time, duration, playing }); };

    async function load() {
      const buffer = await decode(context, await getBlob());
      const created = await SignalsmithStretch(context);
      if (closed) return;
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c).slice());
      await created.addBuffers(channels, channels.map((c) => c.buffer)); // prenos namesto kopije
      if (closed) return;
      duration = buffer.duration;
      created.connect(context.destination);
      created.setUpdateInterval(0.2, (t) => {
        if (!playing) return;
        time = Math.min(t, duration);
        if (t >= duration) {
          playing = false;
          time = 0;
          node.schedule({ active: false });
        }
        notify();
      });
      node = created;
    }

    return {
      async toggle() {
        // iPhone zvok dovoli samo, če se zažene neposredno ob dotiku
        if (navigator.audioSession) navigator.audioSession.type = 'playback';
        context ??= new AudioContext();
        context.resume();
        if (playing) {
          playing = false;
          node.schedule({ active: false });
          return notify();
        }
        loading ??= load().catch((err) => { loading = null; throw err; });
        await loading;
        if (closed || playing) return;
        playing = true;
        node.schedule({ active: true, input: time, rate, semitones });
        notify();
      },
      seek(t) {
        time = Math.min(Math.max(0, t), duration);
        if (playing) node.schedule({ input: time });
        notify();
      },
      set(next) {
        ({ semitones, rate } = next);
        if (playing) node.schedule({ rate, semitones });
      },
      close() {
        closed = true;
        playing = false;
        if (node) {
          node.schedule({ active: false });
          node.dropBuffers();
          node.disconnect();
        }
      },
    };
  }

  window.RepertoarAudio = { storage, analyze, createPlayer };
})();
